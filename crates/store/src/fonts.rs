//! Project-scoped local fonts, immutable by logical name and by content.
use super::*;
use read_fonts::{FontRef, TableProvider};

fn valid_name(name: &str) -> bool {
    let Some((stem, ext)) = name.split_once('.') else {
        return false;
    };
    let stem = stem.to_ascii_lowercase();
    name.len() <= 128
        && !stem.is_empty()
        && matches!(ext, "ttf" | "otf")
        && stem
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'-' | b'_'))
        && !matches!(stem.as_str(), "con" | "aux" | "nul" | "prn")
        && !matches!(
            stem.as_bytes(),
            [b'c', b'o', b'm', b'0'..=b'9'] | [b'l', b'p', b't', b'0'..=b'9']
        )
}

fn valid_face(bytes: &[u8]) -> bool {
    if bytes.len() > 8 * 1024 * 1024 {
        return false;
    }
    let Ok(face) = FontRef::new(bytes) else {
        return false;
    };
    let Ok(head) = face.head() else { return false };
    let Ok(maxp) = face.maxp() else { return false };
    let Ok(cmap) = face.cmap() else { return false };
    let glyphs = usize::from(maxp.num_glyphs());
    if head.magic_number() != 0x5f0f3cf5
        || !(16..=16384).contains(&head.units_per_em())
        || glyphs < 2
        || cmap.best_subtable().is_none()
        || face.hmtx().is_err()
        || face
            .table_directory()
            .table_records()
            .iter()
            .any(|r| r.offset() as u64 + r.length() as u64 > bytes.len() as u64)
    {
        return false;
    }
    match bytes.get(..4) {
        Some(b"\x00\x01\x00\x00") => {
            let Ok(glyf) = face.glyf() else { return false };
            face.loca(None).is_ok_and(|loca| {
                loca.len() == glyphs
                    && loca.all_offsets_are_ascending()
                    && loca
                        .get_raw(glyphs)
                        .is_some_and(|end| end > 0 && end as usize <= glyf.offset_data().len())
            })
        }
        Some(b"OTTO") => face.cff().is_ok() || face.cff2().is_ok(),
        _ => false,
    }
}

fn label(value: &str) -> bool {
    if value.len() > 1024 || value.chars().any(char::is_control) {
        return false;
    }
    let value = value.trim();
    !value.is_empty()
        && value.as_bytes().get(1) != Some(&b':')
        && !value.contains('\\')
        && !value.starts_with('/')
        && !value.to_ascii_lowercase().starts_with("file:")
}

impl Store {
    pub fn import_font(
        &mut self,
        name: &str,
        bytes: &[u8],
        origin: &str,
        license: &str,
        compose: bool,
        site: bool,
    ) -> Result<Value> {
        guard(valid_name(name), "INVALID_FONT_NAME")?;
        guard(label(origin) && label(license), "INVALID_FONT_PROVENANCE")?;
        guard(compose || site, "FONT_NOT_AUTHORIZED")?;
        guard(valid_face(bytes), "INVALID_FONT")?;
        let hash = core::digest(bytes);
        let exists: bool = self.conn.query_row(
            "SELECT EXISTS(SELECT 1 FROM studio_fonts WHERE name=?1 OR digest=?2)",
            params![name, hash],
            |r| r.get(0),
        )?;
        guard(!exists, "DUPLICATE_FONT")?;
        self.write_blob(bytes)?;
        self.conn.execute(
            "INSERT INTO studio_fonts(name,digest,origin,license,compose,site) VALUES(?1,?2,?3,?4,?5,?6)",
            params![name,hash,origin,license,compose,site])?;
        Ok(
            json!({"name":name,"sha256":hash,"origin":origin,"license":license,"compose":compose,"site":site,"bundled":false}),
        )
    }

    pub fn studio_fonts(&self) -> Result<Vec<Value>> {
        let mut stmt = self.conn.prepare(
            "SELECT name,digest,origin,license,compose,site FROM studio_fonts ORDER BY name",
        )?;
        let mut rows = stmt.query([])?;
        let mut records = Vec::new();
        while let Some(row) = rows.next()? {
            let name: String = row.get(0)?;
            let digest: String = row.get(1)?;
            let origin: String = row.get(2)?;
            let license: String = row.get(3)?;
            let compose: bool = row.get(4)?;
            let site: bool = row.get(5)?;
            guard(
                valid_name(&name) && label(&origin) && label(&license) && (compose || site),
                "INVALID_FONT_RECORD",
            )?;
            checked_hash(&digest)?;
            records.push(json!({"name":name,"sha256":digest,"origin":origin,"license":license,"compose":compose,"site":site,"bundled":false}));
        }
        Ok(records)
    }

    pub fn studio_font(&self, name: &str, for_site: bool) -> Result<Vec<u8>> {
        guard(valid_name(name), "INVALID_FONT_NAME")?;
        let record = self
            .conn
            .query_row(
                "SELECT digest,compose,site FROM studio_fonts WHERE name=?1 COLLATE BINARY",
                [name],
                |r| {
                    Ok((
                        r.get::<_, String>(0)?,
                        r.get::<_, bool>(1)?,
                        r.get::<_, bool>(2)?,
                    ))
                },
            )
            .optional()?;
        let (hash, compose, site) = record.ok_or(Error::Guard("UNKNOWN_FONT"))?;
        guard(if for_site { site } else { compose }, "FONT_NOT_AUTHORIZED")?;
        let bytes = self.read_blob(&hash)?;
        guard(valid_face(&bytes), "INVALID_FONT")?;
        Ok(bytes)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    const FONT: &[u8] = include_bytes!("../../../apps/desktop/public/fonts/Lora_400Regular.ttf");

    #[test]
    fn imports_once_checks_permissions_and_detects_a_changed_blob() {
        let project = tempfile::tempdir().unwrap();
        let data = tempfile::tempdir().unwrap();
        let mut store = Store::open(data.path(), project.path()).unwrap();
        let import = |store: &mut Store, name, bytes| {
            store.import_font(name, bytes, "Lora", "OFL-1.1", true, false)
        };
        assert!(import(&mut store, "fake.ttf", b"\0\x01\0\0not a font").is_err());
        assert!(import(&mut store, "short.ttf", &FONT[..FONT.len() / 2]).is_err());
        for name in [
            "../bad.ttf",
            "con.ttf",
            "dir/bad.ttf",
            "oops.ttf:stream",
            "a.js",
            "upper.TTF",
        ] {
            assert!(import(&mut store, name, FONT).is_err());
        }
        assert!(
            store
                .import_font(
                    "origin.ttf",
                    FONT,
                    "C:/private/font.ttf",
                    "OFL",
                    true,
                    false
                )
                .is_err()
        );
        assert!(
            store
                .import_font("license.ttf", FONT, "project", "  ", true, false)
                .is_err()
        );
        assert!(
            store
                .import_font("denied.ttf", FONT, "project", "OFL", false, false)
                .is_err()
        );
        let mut no_outlines = FONT.to_vec();
        let face = FontRef::new(FONT).unwrap();
        let rec = face
            .table_directory()
            .table_records()
            .iter()
            .find(|r| r.tag() == read_fonts::types::Tag::new(b"loca"))
            .unwrap();
        no_outlines[rec.offset() as usize..(rec.offset() + rec.length()) as usize].fill(0);
        assert!(import(&mut store, "empty.ttf", &no_outlines).is_err());
        let font = import(&mut store, "title.ttf", FONT).unwrap();
        assert_eq!(font["sha256"], core::digest(FONT));
        assert!(import(&mut store, "alias.ttf", FONT).is_err());
        assert_eq!(store.studio_fonts().unwrap(), [font]);
        assert!(store.studio_font("TITLE.ttf", false).is_err());
        assert!(store.studio_font("title.ttf", true).is_err());
        assert_eq!(store.studio_font("title.ttf", false).unwrap(), FONT);
        std::fs::write(
            store.vault.join("blobs").join(core::digest(FONT)),
            b"changed",
        )
        .unwrap();
        assert!(store.studio_font("title.ttf", false).is_err());
    }
}
