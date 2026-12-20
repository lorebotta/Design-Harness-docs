"""Optional independent JSON-Schema/physical artifact conformance on pinned Chromium."""
import hashlib
import json
import os
from pathlib import Path
import subprocess
import tempfile

from jsonschema import Draft202012Validator

ROOT = Path(__file__).resolve().parents[2]
def validator(kind):
    schema = json.loads((ROOT / "schemas/v1" / f"browser-worker-{kind}.schema.json").read_text())
    Draft202012Validator.check_schema(schema)
    return Draft202012Validator(schema)

request, response = validator("request"), validator("response")
worker = Path(os.environ.get("DESIGN_HARNESS_WIRE_WORKER", ROOT / "workers/browser/dist/worker.js"))
assert worker.is_absolute() and worker.is_file(), "Use the absolute path of a reviewed build"
with tempfile.TemporaryDirectory(prefix="dh-schema-") as tmp:
    wire = subprocess.Popen([os.environ.get("NODE", "node"), str(worker),
                             "--root", str(ROOT / "tests/acceptance/facts"), "--artifacts", tmp],
                            stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True)
    try:
        common = dict(candidate="blind-a", route="/photo.html", origin_id="preview1", state="ready",
                      viewport=dict(width=390, height=844, dpr=1), locale="it-IT")
        for i, (op, body) in enumerate([("hello", {}), ("inspect", common), ("capture", common),
                ("audit", common), ("exercise", {**common, "steps":[dict(action="expectVisible", role="link", name="Domani")]}),
                ("inspect", {**common, "route":"/not-present.html"}),
                ("exercise", {**common, "steps":[dict(action="notAnAction")]}),
                ("exercise", {**common, "steps":[]}), ("close", {})]):
            req = dict(v=1,id=f"s{i}",run="qa",op=op,timeout_ms=30000,input=body)
            if i in (6, 7):
                assert not request.is_valid(req), "Invalid flow must not become a valid request"
            else:
                request.validate(req)
            wire.stdin.write(json.dumps(req)+"\n")
            wire.stdin.flush()
            got = json.loads(wire.stdout.readline())
            response.validate(got)
            assert got["id"] == req["id"] and got["run"] == req["run"]
            if i == 5:
                assert got["ok"] is False and got["error"]["code"] == "PREVIEW_NOT_FOUND"
                assert "flow" not in got["error"]
            elif i in (6, 7):
                assert got["ok"] is False and got["error"]["code"] == "INVALID_REQUEST"
                assert got["error"]["flow"] == (
                    dict(step=1, field="action", category="UNSUPPORTED_ACTION") if i == 6
                    else dict(field="steps", category="INVALID_LENGTH")
                )
            else:
                assert got["ok"]
                for artifact in got["output"].get("artifacts", []):
                    data = (Path(tmp) / artifact["id"]).read_bytes()
                    assert len(data) == artifact["size"]
                    assert hashlib.sha256(data).hexdigest() == artifact["sha256"]
        wire.stdin.close()
        assert wire.wait(timeout=10) == 0
        print("9 request/response pairs check public schemas; evidence hashes and structured errors verified")
    finally:
        if wire.poll() is None:
            wire.terminate()
            wire.wait(timeout=10)
