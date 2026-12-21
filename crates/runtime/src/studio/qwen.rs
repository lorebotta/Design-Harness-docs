//! Optional, one-shot Qwen3-VL on Windows. The approved model and runtime are
//! pre-provisioned separately. No server, remote model name or user arguments.
use super::*;
use base64::{Engine as _, engine::general_purpose::STANDARD};
use sha2::{Digest, Sha256};
use std::process::{Command, Stdio};
use std::time::Instant;

pub(super) const MODEL: &str = "Qwen3-VL-4B-Instruct-Q4_K_M";
pub(super) const CONTEXT: u64 = 8192;
const MANIFEST: &str = include_str!("../../../../workers/local/qwen3-vl.json");
const MISSING: &str = "QWEN_UNAVAILABLE";

#[derive(Deserialize)]
struct Manifest {
    runtime: BTreeMap<String, String>,
    revision: String,
    model: String,
    weights_sha256: String,
    projector: String,
    projector_sha256: String,
}

pub(super) fn weights() -> R<String> {
    Ok(serde_json::from_str::<Manifest>(MANIFEST)?.weights_sha256)
}

// A grammar literal containing a JSON string. Neither a brief nor any other
// free-form prose can set a rule, a file name, or a command-line option.
fn quoted(s: &str) -> String {
    json!(json!(s).to_string()).to_string()
}
fn choices<'a>(values: impl Iterator<Item = &'a str>) -> String {
    values.map(quoted).collect::<Vec<_>>().join(" | ")
}

pub(super) fn direction(packet: &Value) -> R<String> {
    let ids = packet["references"].as_array().ok_or("INVALID_INDEX")?;
    let fonts = packet["fonts"].as_array().ok_or("INVALID_INDEX")?;
    let max = packet["max_studies"].as_u64().ok_or("STUDY_BUDGET")?;
    require((1..=8).contains(&max), "STUDY_BUDGET")?;
    let mut rule = include_str!("../../../../workers/local/direction.gbnf")
        .replace("@more@", &(max - 1).to_string());
    if ids.is_empty() {
        rule.push_str("sources ::= \"\"\n");
    } else {
        rule.push_str(&format!(
            "sources ::= (ref (\",\" ref){{0,3}})?\nref ::= {}\n",
            choices(ids.iter().filter_map(|x| x["id"].as_str()))
        ));
    }
    rule.push_str(&format!(
        "font ::= {}\n",
        choices(fonts.iter().filter_map(Value::as_str))
    ));
    Ok(rule)
}

pub(super) fn require_board_font(st: &Study) -> R<()> {
    require(!st.font_names.is_empty(), "FONT_OUTSIDE_STUDY")
}

pub(super) fn board(st: &Study, frame: Option<&str>) -> R<String> {
    use design_harness_design::sources::Role;
    require_board_font(st)?;
    let obs = st
        .sources
        .iter()
        .map(|s| {
            format!(
                r#""{{\"id\":" {} ",\"detail\":" line ",\"decision\":" line "}}""#,
                quoted(&s.id)
            )
        })
        .collect::<Vec<_>>()
        .join(" \",\" ");
    let files = choices(
        st.sources
            .iter()
            .filter(|s| s.role == Role::Asset && !st.text_only)
            .map(|s| s.image_id.as_str()),
    );
    let grammar = include_str!("../../../../workers/local/board.gbnf");
    let mobile = frame == Some("mobile");
    let mut rule = if frame.is_some() {
        let (_, rules) = grammar.split_once('\n').ok_or("LOCAL_PROTOCOL")?;
        format!("root ::= layout\n{rules}")
    } else {
        grammar.to_owned()
    }
    .replace("@width@", if mobile { "390" } else { "1440" })
    .replace("@height@", if mobile { "844" } else { "900" })
    .replace("@observations@", &obs)
    .replace("@image@", if files.is_empty() { "" } else { "| image" });
    rule.push_str(&format!(
        "font ::= {}\n",
        choices(st.font_names.iter().map(String::as_str))
    ));
    if !files.is_empty() {
        rule.push_str("image ::= \"{\\\"type\\\":\\\"image\\\",\\\"file\\\":\" asset box \",\\\"fit\\\":\\\"contain\\\"}\"\n");
        rule.push_str(&format!("asset ::= {files}\n"));
    }
    Ok(rule)
}

fn ordinary(path: &Path, directory: bool) -> R<()> {
    let meta = fs::symlink_metadata(path).map_err(|_| MISSING)?;
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        require(meta.file_attributes() & 0x400 == 0, MISSING)?;
    }
    require(
        if directory {
            meta.is_dir()
        } else {
            meta.is_file()
        },
        MISSING,
    )
}

fn verify(path: &Path, hash: &str, deadline: Instant, cancel: &Path) -> R<fs::File> {
    ordinary(path, false)?;
    let mut opts = fs::OpenOptions::new();
    opts.read(true);
    #[cfg(windows)]
    {
        use std::os::windows::fs::OpenOptionsExt;
        opts.share_mode(1); // FILE_SHARE_READ
    }
    let mut file = opts.open(path).map_err(|_| MISSING)?;
    let mut sha = Sha256::new();
    let mut buffer = vec![0; 1024 * 1024];
    loop {
        cpu::active(deadline, cancel)?;
        let n = file.read(&mut buffer)?;
        if n == 0 {
            break;
        }
        sha.update(&buffer[..n]);
    }
    require(format!("{:x}", sha.finalize()) == hash, "QWEN_INTEGRITY")?;
    Ok(file)
}

// Parse counters from the pinned build only. Discard paths, timings and text.
fn counters(log: &str) -> R<(u64, u64)> {
    fn number(log: &str, marker: &str) -> R<u64> {
        log.lines()
            .rev()
            .find_map(|line| {
                let (_, rest) = line.split_once(marker)?;
                let (_, n) = rest.split_once(" ms /")?;
                n.split_whitespace().next()?.parse().ok()
            })
            .ok_or_else(|| "LOCAL_PROTOCOL".into())
    }
    Ok((
        number(log, "prompt eval time =")?,
        number(log, "    eval time =")?,
    ))
}

pub(super) fn infer(input: &Value, deadline: Instant, cancel: &Path) -> R<Value> {
    let data: Manifest = serde_json::from_str(MANIFEST)?;
    let base =
        PathBuf::from(std::env::var_os("LOCALAPPDATA").ok_or(MISSING)?).join("DesignHarness");
    require(cfg!(windows) && base.is_absolute(), MISSING)?;
    let tools = base.join("tools/llama-b13368/cpu");
    let models = base
        .join("models/Qwen3-VL-4B-Instruct-GGUF")
        .join(&data.revision);
    let model = models.join(&data.model);
    let projector = models.join(&data.projector);
    let images = input["images"].as_array().ok_or("INVALID_REQUEST")?;
    let vision = !images.is_empty();
    let n = input["max_new_tokens"].as_u64().ok_or("TOKEN_LIMIT")?;
    let prompt = text(input, "prompt")?;
    let grammar = input["grammar"].as_str().ok_or("INVALID_REQUEST")?;
    require(
        input["model"] == MODEL
            && images.len() <= 5
            && (1..=2048).contains(&n)
            && grammar.len() <= 65536
            && !prompt.contains("<__media__>")
            && !prompt.contains("<|"),
        "INVALID_REQUEST",
    )?;
    for path in [&tools, &models] {
        for folder in path.ancestors().take_while(|d| d.starts_with(&base)) {
            ordinary(folder, true)?;
        }
    }
    require(
        fs::read_dir(&tools)?.count() == data.runtime.len(),
        "QWEN_INTEGRITY",
    )?;
    let mut held = Vec::new();
    for (name, hash) in &data.runtime {
        held.push(verify(&tools.join(name), hash, deadline, cancel)?);
    }
    held.push(verify(&model, &data.weights_sha256, deadline, cancel)?);
    let work = tempfile::tempdir()?;
    private(work.path())?;
    fs::write(work.path().join("prompt.txt"), prompt)?;
    fs::write(work.path().join("format.gbnf"), grammar)?;
    let mut cmd = Command::new(tools.join(if vision {
        "llama-mtmd-cli.exe"
    } else {
        "llama-completion.exe"
    }));
    cmd.env_clear()
        .env("SystemRoot", std::env::var_os("SystemRoot").ok_or(MISSING)?)
        .stdin(Stdio::null())
        .arg("-m")
        .arg(model)
        .args([
            "--offline",
            "--no-warmup",
            "--perf",
            "-lv",
            "4",
            "--no-escape",
            "-ngl",
            "0",
            "-t",
            "6",
            "--seed",
            "42",
            "--temp",
            "0",
            "--grammar-file",
            "format.gbnf",
            "-f",
            "prompt.txt",
        ])
        .arg("-n")
        .arg(n.to_string())
        .arg("-c")
        .arg(CONTEXT.to_string());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x08000000);
    }
    if vision {
        held.push(verify(
            &projector,
            &data.projector_sha256,
            deadline,
            cancel,
        )?);
        cmd.arg("--mmproj").arg(projector).args([
            "--image-max-tokens",
            "256",
            "--no-mmproj-offload",
        ]);
        for (i, s) in images.iter().enumerate() {
            let bytes = STANDARD
                .decode(s.as_str().ok_or("INVALID_IMAGE")?)
                .map_err(|_| "INVALID_IMAGE")?;
            Store::check_studio_png(&bytes)?;
            let name = format!("input-{i}.png");
            fs::write(work.path().join(&name), bytes)?;
            cmd.arg("--image").arg(name);
        }
    } else {
        cmd.args([
            "--no-display-prompt",
            "--conversation",
            "--single-turn",
            "--no-context-shift",
        ]);
    }
    let (status, out, err) = cpu::capture(cmd, work.path(), deadline, cancel, 256 * 1024)?;
    require(status.success(), "INFERENCE_FAILED")?;
    let (input_tokens, output_tokens) = counters(&String::from_utf8_lossy(&err))?;
    let text = String::from_utf8(out).map_err(|_| "LOCAL_PROTOCOL")?;
    // llama-completion appends this outside the grammar on EOS. The image
    // worker has no such suffix. Discard only the known transport delimiter.
    let text = if vision {
        text.trim()
    } else {
        text.trim()
            .strip_suffix(" [end of text]")
            .unwrap_or(text.trim())
    };
    Ok(json!({"text":text,"model":MODEL,"images":images.len(),
        "weights_sha256":data.weights_sha256,"input_tokens":input_tokens,"output_tokens":output_tokens}))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    #[ignore = "explicit two-call CPU probe, synthetic pixels only"]
    fn locate_unlabelled_detail() {
        let dir = tempfile::tempdir().unwrap();
        let cancel = dir.path().join("cancel");
        let mut answers = vec![];
        for (x, y) in [(56, 360), (360, 56)] {
            let png = board_render::render(
                &json!({"width":512,"height":512,"layers":[
                    {"type":"rect","x":0,"y":0,"width":512,"height":512,"fill":"#fcfcfc"},
                    {"type":"rect","x":x,"y":y,"width":96,"height":96,"fill":"#0062cd"}
                ]}),
                &BTreeMap::new(),
            )
            .unwrap();
            let request = json!({"model":MODEL,"images":[STANDARD.encode(&png)],"max_new_tokens":16,
                "grammar":"root ::= \"top left\" | \"top right\" | \"bottom left\" | \"bottom right\"\n",
                "prompt":"Where in the image is the only coloured square? Answer with its corner, in English."});
            let result = cpu::infer(
                &request,
                Instant::now() + std::time::Duration::from_secs(120),
                &cancel,
            )
            .unwrap();
            assert_eq!(result["images"], 1);
            assert_eq!(result["weights_sha256"], weights().unwrap());
            eprintln!("{} {}", digest(&png), result);
            answers.push(result["text"].clone());
        }
        assert_eq!(
            answers,
            json!(["bottom left", "top right"])
                .as_array()
                .unwrap()
                .clone()
        );
    }

    #[test]
    fn only_known_grammar_inputs() {
        let rule=direction(&json!({"max_studies":1,"references":[{"id":"local"}],"fonts":["abc.ttf"],"brief":"SECRET"})).unwrap();
        assert!(!rule.contains("SECRET"));
        assert!(rule.contains(r#"ref ::= "\"local\"""#));
        assert!(rule.contains(r#"font ::= "\"abc.ttf\"""#));
        assert_eq!(weights().unwrap().len(), 64);
    }
    #[test]
    fn counters_do_not_guess() {
        assert_eq!(
            counters(
                "prompt eval time =  123 ms /   104 tokens\ne:        eval time =  99 ms / 25 runs"
            )
            .unwrap(),
            (104, 25)
        );
        assert!(counters("prompt eval time =   8 ms / 104 tokens").is_err());
    }
    #[test]
    fn verify_rejects_replaced_bytes() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("model");
        let stop = dir.path().join("cancel");
        let deadline = Instant::now() + std::time::Duration::from_secs(5);
        fs::write(&path, b"first").unwrap();
        let hash = digest(b"first");
        drop(verify(&path, &hash, deadline, &stop).unwrap());
        fs::write(&path, b"second").unwrap();
        assert!(verify(&path, &hash, deadline, &stop).is_err());
    }
}
