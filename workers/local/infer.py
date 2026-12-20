"""One offline CPU inference. The caller owns consent, timeouts and cancellation."""
import base64
import contextlib
import ctypes
import hashlib
import io
import json
import os
from pathlib import Path
import sys


VISION = "SmolVLM-256M-Instruct"
MAX_INPUT = 8 * 1024 * 1024
MANIFEST_SHA256 = "540e1d97a262e412c1fba98f6e2c88d623163c93c1fa512768f6f32d5e5f52bc"


def fail(code):
    print(code, file=sys.__stderr__)
    raise SystemExit(2)


def manifest():
    try:
        raw = Path(__file__).with_name("models.json").read_bytes().replace(b"\r\n", b"\n")
    except OSError:
        fail("MODEL_UNAVAILABLE")
    if hashlib.sha256(raw).hexdigest() != MANIFEST_SHA256:
        fail("MODEL_UNAVAILABLE")
    return json.loads(raw)


def deny_external(event, args):
    if event.startswith("socket.") or event in {"subprocess.Popen", "os.system"}:
        raise PermissionError("External operation disabled")


def request():
    def unique(pairs):
        if len(pairs) != len(dict(pairs)):
            fail("INVALID_REQUEST")
        return dict(pairs)

    raw = sys.stdin.buffer.read(MAX_INPUT + 1)
    if len(raw) > MAX_INPUT or len(sys.argv) != 1 or not sys.flags.isolated:
        fail("INVALID_REQUEST")
    try:
        data = json.loads(raw.decode("utf8"), object_pairs_hook=unique)
        if not isinstance(data, dict) or set(data) != {"prompt", "model", "images", "max_new_tokens"}:
            fail("INVALID_REQUEST")
        prompt, model = data["prompt"], data["model"]
        images, limit = data["images"], data["max_new_tokens"]
        if (not isinstance(prompt, str) or not prompt.strip() or len(prompt.encode()) > 8192
                or not isinstance(model, str) or model not in MODELS
                or not isinstance(images, list) or len(images) > 4
                or type(limit) is not int or not 1 <= limit <= 512):
            fail("INVALID_REQUEST")
    except (ValueError, RecursionError):
        fail("INVALID_REQUEST")
    if images and model != VISION:
        fail("VISION_UNAVAILABLE")
    return model, prompt, [decode_image(image) for image in images], limit


def decode_image(encoded):
    from PIL import Image

    try:
        image = base64.b64decode(encoded, validate=True)
        if len(image) > 5 * 1024 * 1024 or not image.endswith(bytes.fromhex("0000000049454e44ae426082")):
            fail("INVALID_IMAGE")
        with Image.open(io.BytesIO(image), formats=["PNG"]) as source:
            if source.width * source.height > 4_000_000 or source.n_frames != 1:
                fail("INVALID_IMAGE")
            source.verify()
        with Image.open(io.BytesIO(image), formats=["PNG"]) as source:
            return source.convert("RGB")
    except Exception:
        fail("INVALID_IMAGE")


def checked_folder(model):
    spec = MODELS[model]
    try:
        root = Path(os.environ["LOCALAPPDATA"])
        if not root.is_absolute() or len(root.drive) != 2:
            fail("MODEL_UNAVAILABLE")
        folder = root
        for component in ("DesignHarness", "models", model, spec["revision"]):
            folder = folder / component
            if folder.is_symlink() or folder.is_junction():
                fail("MODEL_UNAVAILABLE")
        if {p.name for p in folder.iterdir()} != set(spec["files"]):
            fail("MODEL_UNAVAILABLE")
        for name, digest in spec["files"].items():
            path = folder / name
            if path.is_symlink() or not path.is_file():
                fail("MODEL_UNAVAILABLE")
            with path.open("rb") as source:
                if hashlib.file_digest(source, "sha256").hexdigest() != digest:
                    fail("MODEL_UNAVAILABLE")
    except (OSError, KeyError):
        fail("MODEL_UNAVAILABLE")
    return folder


def limit_cpu():
    process = ctypes.c_void_p(-1)
    kernel = ctypes.windll.kernel32
    available, system = ctypes.c_size_t(), ctypes.c_size_t()
    if not kernel.GetProcessAffinityMask(process, ctypes.byref(available), ctypes.byref(system)):
        raise ctypes.WinError()
    cpus = [1 << i for i in range(64) if available.value & (1 << i)]
    if not kernel.SetProcessAffinityMask(process, ctypes.c_size_t(sum(cpus[:2]))):
        raise ctypes.WinError()


def infer(name, prompt, images, limit):
    folder = checked_folder(name)
    limit_cpu()
    os.environ.update(HF_HOME=os.environ["TEMP"], HF_HUB_OFFLINE="1",
                      HF_HUB_DISABLE_TELEMETRY="1", HF_HUB_DISABLE_IMPLICIT_TOKEN="1",
                      HF_HUB_DISABLE_PROGRESS_BARS="1", TOKENIZERS_PARALLELISM="false",
                      OPENBLAS_NUM_THREADS="2", OMP_NUM_THREADS="2", MKL_NUM_THREADS="2")
    import torch
    from transformers import AutoModelForCausalLM, AutoModelForImageTextToText, AutoProcessor, AutoTokenizer

    torch.set_num_threads(2)
    torch.set_num_interop_threads(1)
    visual = name == VISION
    local = dict(local_files_only=True, trust_remote_code=False, token=False)
    processor = (AutoProcessor if visual else AutoTokenizer).from_pretrained(folder, **local)
    content = prompt
    if visual:
        processor.image_processor.do_image_splitting = False
        processor.image_processor.size = {"longest_edge": 512}
        content = [{"type": "image"} for _ in images] + [{"type": "text", "text": prompt}]
    text = processor.apply_chat_template([{"role": "user", "content": content}],
                                         tokenize=False, add_generation_prompt=True)
    inputs = processor(text=text, return_tensors="pt", add_special_tokens=False,
                       **({"images": images} if images else {}))
    count = inputs.input_ids.shape[1]
    if count + limit > 4096:
        fail("TOKEN_LIMIT")
    if images:
        if tuple(inputs.pixel_values.shape[:3]) != (1, len(images), 3):
            fail("INVALID_IMAGE")
        inputs["pixel_values"] = inputs.pixel_values.to(torch.bfloat16)
    loader = AutoModelForImageTextToText if visual else AutoModelForCausalLM
    model = loader.from_pretrained(folder, **local, dtype=torch.bfloat16, use_safetensors=True).eval()
    with torch.inference_mode():
        answer = model.generate(**inputs, do_sample=False, max_new_tokens=limit)
    tokens = answer[0, count:]
    return dict(text=processor.decode(tokens, skip_special_tokens=True), model=name,
                input_tokens=count, output_tokens=len(tokens), images=len(images),
                weights_sha256=MODELS[name]["files"]["model.safetensors"])


if __name__ == "__main__":
    sys.addaudithook(deny_external)
    try:
        MODELS = manifest()
        with contextlib.redirect_stderr(None), contextlib.redirect_stdout(None):
            response = infer(*request())
        print(json.dumps(response))
    except Exception:
        fail("INFERENCE_FAILED")
