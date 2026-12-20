"""Use real weights only when DESIGN_HARNESS_CPU_TEST=1 is set."""
import base64
import io
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

from PIL import Image


WORKER = Path(__file__).with_name("infer.py").resolve()
TEXT = "SmolLM2-360M-Instruct"
CODER = "Qwen2.5-Coder-0.5B-Instruct"
VISION = "SmolVLM-256M-Instruct"


def png(color):
    buffer = io.BytesIO()
    Image.new("RGB", (256, 256), color).save(buffer, "PNG")
    return base64.b64encode(buffer.getvalue()).decode("ascii")


def invoke(request, root, worker=WORKER):
    with tempfile.TemporaryDirectory() as work:
        return subprocess.run(
            [sys.executable, "-I", "-B", str(worker)],
            cwd=work, timeout=180, capture_output=True,
            input=json.dumps(request).encode(),
            env=dict(SystemRoot=os.environ["SystemRoot"], LOCALAPPDATA=root, TEMP=work, TMP=work),
        )


class Transport(unittest.TestCase):
    def test_missing_manifest_and_modified_model_are_not_loaded(self):
        request = dict(model=TEXT, prompt="Synthetic marker", max_new_tokens=8, images=[])
        with tempfile.TemporaryDirectory() as root:
            worker = Path(root) / "infer.py"
            worker.write_bytes(WORKER.read_bytes())
            spec = json.loads(WORKER.with_name("models.json").read_bytes())[TEXT]
            folder = Path(root) / "DesignHarness" / "models" / TEXT / spec["revision"]
            folder.mkdir(parents=True)
            for name in spec["files"]:
                (folder / name).write_bytes(b"synthetic")
            for program in (WORKER, worker):
                result = invoke(request, root, program)
                self.assertEqual(result.returncode, 2)
                self.assertEqual(result.stdout, b"")
                self.assertEqual(result.stderr.strip(), b"MODEL_UNAVAILABLE")

    def test_denies_invalid_requests_before_loading_weights(self):
        valid = dict(model=TEXT, prompt="Synthetic marker", max_new_tokens=8, images=[])
        truncated = base64.b64encode(base64.b64decode(png("blue"))[:-12]).decode("ascii")
        with tempfile.TemporaryDirectory() as root:
            for change, code in [
                ({"model": "../unknown"}, b"INVALID_REQUEST"),
                ({"model_path": "ignored"}, b"INVALID_REQUEST"),
                ({"max_new_tokens": True}, b"INVALID_REQUEST"),
                ({"max_new_tokens": 513}, b"INVALID_REQUEST"),
                ({"prompt": "x" * 8193}, b"INVALID_REQUEST"),
                ({"images": [png("red")]}, b"VISION_UNAVAILABLE"),
                ({"model": VISION, "images": ["!!!!"]}, b"INVALID_IMAGE"),
                ({"model": VISION, "images": ["Zm9v"]}, b"INVALID_IMAGE"),
                ({"model": VISION, "images": [truncated]}, b"INVALID_IMAGE"),
                ({}, b"MODEL_UNAVAILABLE"),
            ]:
                result = invoke(valid | change, root)
                self.assertEqual(result.returncode, 2)
                self.assertEqual(result.stdout, b"")
                self.assertEqual(result.stderr.strip(), code)

    @unittest.skipUnless(os.getenv("DESIGN_HARNESS_CPU_TEST") == "1", "opt-in real CPU models")
    def test_real_transport(self):
        models = json.loads(WORKER.with_name("models.json").read_bytes())
        color_prompt = "What color fills the image? Answer with a single word."
        text_prompt = "Name the capital of Italy. Answer with a single word."
        for model, prompt, color in [
            (VISION, color_prompt, "red"),
            (VISION, color_prompt, "blue"),
            (TEXT, text_prompt, None),
            (CODER, text_prompt, None),
        ]:
            images = [png(color)] if color else []
            result = invoke(dict(model=model, prompt=prompt, images=images, max_new_tokens=12),
                            os.environ["LOCALAPPDATA"])
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertEqual(result.stderr, b"")
            answer = json.loads(result.stdout)
            print(color, answer, flush=True)
            self.assertEqual(set(answer), {"text", "model", "input_tokens", "output_tokens",
                                           "images", "weights_sha256"})
            self.assertEqual(answer["model"], model)
            self.assertEqual(answer["weights_sha256"], models[model]["files"]["model.safetensors"])
            self.assertEqual(answer["images"], len(images))
            self.assertTrue(0 < answer["output_tokens"] <= 12)
            self.assertTrue(0 < answer["input_tokens"] <= 4096 - 12)
            self.assertIsInstance(answer["text"], str)


if __name__ == "__main__":
    unittest.main()
