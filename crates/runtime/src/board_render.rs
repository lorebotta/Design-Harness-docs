//! Run the installed board compositor once, outside the project, on authorized copies only.
use super::{R, bounded, doctor, fail, private, resources};
use serde_json::Value;
use std::{
    collections::{BTreeMap, BTreeSet},
    fs,
    io::{Read, Write},
    process::{Command, Stdio},
    time::{Duration, Instant},
};

const MIB: usize = 1024 * 1024;

// Never relay arbitrary child output. Rebuild only a single canonical, bounded code.
fn diagnostic(stderr: impl Read, board: &Value) -> Option<String> {
    let mut raw = String::new();
    stderr.take(97).read_to_string(&mut raw).ok()?;
    let code = raw.strip_suffix('\n')?;
    if code == "BOARD_STRUCTURE" {
        return Some("BOARD_STRUCTURE".into());
    }
    let (kind, rest) = code.strip_prefix("BOARD_")?.split_once("_LAYER_")?;
    let (number, needs) = rest
        .split_once("_NEEDS_")
        .map_or((rest, None), |(n, v)| (n, Some(v)));
    let index = number.parse::<usize>().ok()?;
    if !(1..=512).contains(&index) {
        return None;
    }
    let layer = board["layers"].as_array()?.get(index - 1)?;
    let expected = match (kind, layer["type"].as_str(), needs) {
        ("STRUCTURE", _, None) => format!("BOARD_STRUCTURE_LAYER_{index}"),
        ("PATH", Some("path"), None) => format!("BOARD_PATH_LAYER_{index}"),
        ("GLYPH" | "TEXT_BOUNDS", Some("text"), None) => format!("BOARD_{kind}_LAYER_{index}"),
        ("TEXT_WIDTH" | "TEXT_HEIGHT" | "TEXT_LINE_HEIGHT", Some("text"), Some(value)) => {
            let pixels = value.parse::<std::num::NonZeroU32>().ok()?;
            format!("BOARD_{kind}_LAYER_{index}_NEEDS_{pixels}")
        }
        _ => return None,
    };
    (code == expected).then_some(expected)
}

fn valid_material(name: &str, size: usize) -> bool {
    let Some((stem, ext)) = name.split_once('.') else {
        return false;
    };
    let limit = match ext {
        "ttf" | "otf" => 8 * MIB,
        "png" | "jpg" | "jpeg" | "webp" => 16 * MIB,
        _ => return false,
    };
    (1..=limit).contains(&size)
        && !stem.is_empty()
        && stem
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'_' | b'-'))
        && !matches!(stem, "con" | "prn" | "aux" | "nul")
        && !matches!(
            stem.as_bytes(),
            [b'c', b'o', b'm', b'0'..=b'9'] | [b'l', b'p', b't', b'0'..=b'9']
        )
}

pub(super) fn render(board: &Value, materials: &BTreeMap<String, Vec<u8>>) -> R<Vec<u8>> {
    let mut names = BTreeSet::new();
    let mut bytes = 0;
    for (name, data) in materials {
        if name.len() > 128 || names.len() >= 80 {
            return fail("INVALID_BOARD_MATERIAL");
        }
        let lower = name.to_ascii_lowercase();
        if !valid_material(&lower, data.len()) || !names.insert(lower) {
            return fail("INVALID_BOARD_MATERIAL");
        }
        bytes += data.len();
        if bytes > 64 * MIB {
            return fail("BOARD_MATERIAL_LIMIT");
        }
    }

    let json = serde_json::to_vec(board)?;
    if json.len() > 512 * 1024 {
        return fail("BOARD_TOO_LARGE");
    }
    let worker = resources()?.join("workers/boards");
    // Installed npm resources cannot execute type-stripped TS. Both entries
    // are built from the same source and use the same permission-scoped root.
    let entry = if worker.join("src/render.ts").is_file() {
        "src/render.ts"
    } else {
        "dist/render.js"
    };
    if !worker.join(entry).is_file() || !worker.join("node_modules/@napi-rs/canvas").is_dir() {
        return fail("BOARD_WORKER_MISSING");
    }
    let node =
        doctor::executable(std::env::var_os("PATH").as_deref(), "node").ok_or("NODE_MISSING")?;
    let staging = tempfile::Builder::new().prefix("board-").tempdir()?;
    private(staging.path())?;
    let input = staging.path().join("input");
    let output = staging.path().join("board.png");
    private(&input)?;
    fs::File::create_new(input.join("board.json"))?.write_all(&json)?;
    for (name, data) in materials {
        fs::File::create_new(input.join(name))?.write_all(data)?;
    }

    let mut cmd = Command::new(node);
    cmd.current_dir(worker)
        .env_clear()
        .args([
            "--permission",
            "--allow-addons",
            "--allow-fs-read=.",
            "--disable-warning=PERM0001",
        ])
        .arg(format!("--allow-fs-read={}", staging.path().display()))
        .arg(format!("--allow-fs-write={}", staging.path().display()))
        .arg(entry)
        .arg(input)
        .arg(&output)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::piped());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x08000000); // CREATE_NO_WINDOW
        cmd.env(
            "SystemRoot",
            std::env::var_os("SystemRoot").ok_or("SYSTEM_ROOT_MISSING")?,
        );
    }

    let mut child = cmd.spawn()?;
    let until = Instant::now() + Duration::from_secs(20);
    loop {
        match child.try_wait() {
            Ok(Some(status)) if status.success() => return bounded(&output, 64 * MIB),
            Ok(Some(status)) => {
                if status.code() == Some(1)
                    && let Some(code) = child.stderr.take().and_then(|pipe| diagnostic(pipe, board))
                {
                    return fail(&code);
                }
                return fail("BOARD_RENDER_REJECTED");
            }
            Ok(None) if Instant::now() < until => std::thread::sleep(Duration::from_millis(20)),
            _ => {
                let _ = child.kill();
                let _ = child.wait();
                return fail("BOARD_RENDER_TIMEOUT");
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn never_forwards_free_text_malformed_or_mismatched_errors() {
        let board = json!({"layers":[{"type":"text"}]});
        for raw in [
            "Private /path\n",
            "BOARD_PRIVATE_LAYER_1\n",
            "BOARD_PATH_LAYER_1\n",
            "BOARD_GLYPH_LAYER_0\n",
            "BOARD_GLYPH_LAYER_01\n",
            "BOARD_GLYPH_LAYER_2\n",
            "BOARD_GLYPH_LAYER_1\nPrivate\n",
            "Private\nBOARD_STRUCTURE\n",
            "BOARD_TEXT_WIDTH_LAYER_1_NEEDS_0\n",
            "BOARD_TEXT_WIDTH_LAYER_1_NEEDS_+7\n",
            "BOARD_TEXT_WIDTH_LAYER_1_NEEDS_1234567890123456789\n",
            "BOARD_STRUCTURE",
        ] {
            assert_eq!(diagnostic(raw.as_bytes(), &board), None);
        }
        assert_eq!(diagnostic([0xff; 128].as_slice(), &board), None);
    }

    #[test]
    fn rejects_nonlocal_names_and_ambiguous_materials_before_rendering() {
        for name in [
            "../a.png",
            "a\\b.jpg",
            "a.jpg:stream",
            "CON.ttf",
            "Lpt3.jpg",
            "aux.png",
            "x.y.jpeg",
            "a.svg",
            "board.json",
            "custom.js",
            "https://a.png",
            ".png",
        ] {
            let materials = BTreeMap::from([(name.to_owned(), vec![1])]);
            assert_eq!(
                render(&json!({}), &materials).unwrap_err().to_string(),
                "INVALID_BOARD_MATERIAL",
                "{name}"
            );
        }
        let aliases = BTreeMap::from([("A.png".into(), vec![1]), ("a.png".into(), vec![1])]);
        assert_eq!(
            render(&json!({}), &aliases).unwrap_err().to_string(),
            "INVALID_BOARD_MATERIAL"
        );
    }

    #[test]
    #[ignore = "requires Node 26 and npm ci in workers/boards"]
    fn reports_only_the_failing_layer_and_required_size() {
        let bytes = include_bytes!("../../../apps/desktop/public/fonts/IBMPlexSans_400Regular.ttf");
        let materials = BTreeMap::from([("private.ttf".into(), bytes.to_vec())]);
        let mut board = json!({"width":240,"height":120,"layers":[
            {"type":"rect","x":0,"y":0,"width":200,"height":100,"fill":"#ffeecc"},
            {"type":"text","x":0,"y":0,"width":240,"height":10,"font":"private.ttf","text":"Private\nCaffè","size":32,"fill":"#112233"}
        ]});
        let reason = |b: &Value| render(b, &materials).unwrap_err().to_string();
        assert_eq!(reason(&board), "BOARD_TEXT_HEIGHT_LAYER_2_NEEDS_78");
        board["layers"][1]["height"] = json!(100);
        board["layers"][1]["width"] = json!(1);
        let code = reason(&board);
        let pixels = code
            .strip_prefix("BOARD_TEXT_WIDTH_LAYER_2_NEEDS_")
            .unwrap()
            .parse::<u32>()
            .unwrap();
        assert!((2..=240).contains(&pixels));
        board["layers"][1]["width"] = json!(pixels);
        assert!(render(&board, &materials).is_ok());
        board["layers"][1]["text"] = json!("\u{10ffff}");
        assert_eq!(reason(&board), "BOARD_GLYPH_LAYER_2");
        board["layers"][1] = json!({"type":"path","d":"Private","fill":"#112233"});
        assert_eq!(reason(&board), "BOARD_PATH_LAYER_2");
        board["layers"][1] = json!({"private":"Private"});
        assert_eq!(reason(&board), "BOARD_STRUCTURE_LAYER_2");
    }

    #[test]
    #[ignore = "requires Node 26 and npm ci in workers/boards"]
    fn renders_a_staged_image_and_fails_closed_on_missing_font() {
        let board = json!({"width":24,"height":18,"layers":[
            {"type":"rect","x":0,"y":0,"width":24,"height":18,"fill":"#ffeecc"}
        ]});
        let png = render(&board, &BTreeMap::new()).unwrap();
        assert!(png.starts_with(b"\x89PNG\r\n\x1a\n"));
        let materials = BTreeMap::from([("sample.png".into(), png)]);
        let image = json!({"width":8,"height":8,"layers":[
            {"type":"image","x":0,"y":0,"width":8,"height":8,"file":"sample.png"}
        ]});
        let crop = render(&image, &materials).unwrap();
        assert_eq!(&crop[16..24], &[0, 0, 0, 8, 0, 0, 0, 8]);
        let text = json!({"width":100,"height":64,"layers":[
            {"type":"text","x":0,"y":0,"width":100,"height":64,"font":"missing.ttf","text":"È","size":12,"fill":"#fff000"}
        ]});
        assert_eq!(
            render(&text, &materials).unwrap_err().to_string(),
            "BOARD_RENDER_REJECTED"
        );
    }
}
