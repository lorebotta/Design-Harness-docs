#!/usr/bin/env python3
"""Verify an offline kit without unpacking it. External schemas are optional local files."""
import argparse, hashlib, json, re, sys, tarfile
from pathlib import Path, PurePosixPath
sys.path.insert(0, str(Path(__file__).resolve().parent))
from check_shipped_archive import check_materials

p=argparse.ArgumentParser()
p.add_argument("dist",type=Path);p.add_argument("--cdx",type=Path);p.add_argument("--spdx",type=Path);p.add_argument("--binary",type=Path)
a=p.parse_args();d=a.dist
entries={}
for line in (d/"SHA256SUMS").read_text().splitlines():
    m=re.fullmatch(r"([a-f0-9]{64})  ([a-zA-Z0-9._-]+)",line);assert m
    expected,f=m.groups();assert f not in entries and hashlib.sha256((d/f).read_bytes()).hexdigest()==expected;entries[f]=expected
assert set(entries)=={p.name for p in d.iterdir() if p.name!="SHA256SUMS"}
sb=json.loads((d/"SBOM.cdx.json").read_bytes());root=sb["metadata"]["component"]
ids=[root["bom-ref"]]+[v["bom-ref"] for v in sb["components"]];assert len(ids)==len(set(ids))
refs=set(x for r in sb["dependencies"] for x in [r["ref"],*r["dependsOn"]]);assert refs==set(ids)
assert {v["name"] for v in sb["components"]} >= {"playwright","playwright-core","axe-core","parse5","entities","@napi-rs/canvas","harfbuzzjs","zod","Chromium Headless Shell","DeepSeek Harness · adapted clipboard helper only","Rust standard library","SQLite amalgamation"}
if a.cdx or a.spdx:
    assert a.cdx and a.spdx
    import jsonschema,referencing
    schemas=[json.loads(path.read_bytes()) for path in [a.cdx,a.spdx]]
    reg=referencing.Registry().with_resources([(s["$id"],referencing.Resource.from_contents(s)) for s in schemas])
    jsonschema.Draft7Validator(schemas[0],registry=reg).validate(sb)
def inspect(t):
    with tarfile.open(t,"r:gz") as tf:
        names=set()
        for m in tf:
            path=PurePosixPath(m.name)
            assert m.name not in names and not path.is_absolute() and ".." not in path.parts and path.parts[0]=="package"
            assert m.isfile() or m.isdir()
            assert not ({".git",".env",".npmrc"} & set(path.parts))
            names.add(m.name)
        native_bins=names & {"package/bin/design-harness","package/bin/design-harness.exe"}
        assert len(native_bins)<=1
        if native_bins:
            def read(f):return tf.extractfile(f).read()
            assert read("package/resources/SBOM.cdx.json")== (d/"SBOM.cdx.json").read_bytes()
            assert read("package/resources/THIRD-PARTY-NOTICES.txt")== (d/"THIRD-PARTY-NOTICES.txt").read_bytes()
            check_materials(names, read, sb["components"])
            sha=next(v["value"] for v in root["properties"] if v["name"]=="design-harness:native-binary-SHA256")
            assert hashlib.sha256(read(next(iter(native_bins)))).hexdigest()==sha
            if a.binary:
                with a.binary.open("rb") as f: assert hashlib.file_digest(f,"sha256").hexdigest()==sha
            if root["bom-ref"]=="design-harness-linux-x64":
                glibc=next(v["value"] for v in root["properties"] if v["name"]=="design-harness:native-highest-glibc-symbol-version")
                assert re.fullmatch(r"GLIBC_\d+(?:\.\d+)+",glibc)
            for f in ["legal/rust-standard-library/COPYRIGHT-library.html","legal/DeepSeek-Harness-MIT.md","legal/bundled-sqlite/NOTICE.txt",
                      "apps/desktop/THIRD_PARTY_NOTICES.md","workers/browser/dist/worker.js","workers/browser/dist/flow-contract.json","knowledge/PROVENIENZA.md"]:
                assert "package/resources/"+f in names
            boards="package/resources/workers/boards/"
            for asset in ["dist/render.js","dist/files.js","package-lock.json","node_modules/@napi-rs/canvas/index.js","node_modules/harfbuzzjs/dist/harfbuzz.wasm","node_modules/zod/package.json"]:
                assert boards+asset in names
            assert boards+"src/render.ts" not in names
            native=[n for n in names if n.startswith(boards+"node_modules/@napi-rs/") and n.endswith(".node")]
            assert len(native)==1, "Exactly one platform-native canvas binding is required"
            assert any(n.startswith("package/resources/legal/npm/@napi-rs/canvas-") and n.endswith("/sbom.cdx.json") for n in names)
            assert "package/resources/workers/local/infer.py" in names
            assert "package/resources/tools/study.mjs" in names and not any(n.endswith("test-sol.ps1") for n in names)
            assert any(n.startswith("package/resources/legal/rust/") and n.endswith(".crate") for n in names)
            assert not any(n.split("/")[-1] in {"chrome-headless-shell","chrome.exe","chrome","chromium","ollama"} for n in names)
        return bool(native_bins)
archives=sorted(d.glob("*.tgz")); assert len(archives)==2
assert sum(map(inspect,archives))==1,"Exactly one native executable-bearing archive is required"
print(f"Verified {len(entries)} bundle hashes, {len(ids)-1} component entries and all relationships, legal materials and exact native binary.")
