//! Convert or crop one authorized picture in the installed worker, outside the project.
use super::{R, bounded, doctor, fail, private, resources};
use serde_json::Value;
use std::{
    collections::{BTreeMap, BTreeSet},
    fs,
    io::Write,
    process::{Command, Stdio},
    time::{Duration, Instant},
};

const MIB: usize = 1024 * 1024;

fn valid_material(name: &str, size: usize) -> bool {
    let Some((stem, ext)) = name.split_once('.') else {
        return false;
    };
    let limit = match ext {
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
    if json.len() > 4096 {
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
        .stderr(Stdio::null());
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
            Ok(Some(_)) => return fail("BOARD_RENDER_REJECTED"),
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
    fn rejects_nonlocal_names_and_ambiguous_materials_before_rendering() {
        for name in [
            "../a.png",
            "a\\b.jpg",
            "a.jpg:stream",
            "CON.png",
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
}
