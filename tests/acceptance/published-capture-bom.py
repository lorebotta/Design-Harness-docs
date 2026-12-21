#!/usr/bin/env python3
"""Offline inventory regression over exact local gallery bytes, not a rebuilt release.

Run with an H4 frozen material receipt, e.g.
python3 -IB tests/acceptance/published-capture-bom.py /absolute/H4-platform-root /absolute/node26
Only the named base material directories are copied into a disposable fixture.
"""
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest

SOURCE = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(SOURCE / "packaging"), str(Path(__file__).resolve().parent)]
from check_shipped_archive import check_materials
from shipped_materials import FONTS, PUBLISHED, PUBLISHED_MANIFEST, STUDIES, WASM, attach_to_sbom, inventory

H4 = Path(sys.argv.pop(1)).resolve()
NODE = Path(sys.argv.pop(1)).resolve()
WASM_HASHES = {
    "playwright-core": {
        "lib/webp_codec.wasm": "164cd9583a3e4d081f767d3b41ff0a730443dc7535fcc5caff83561463384b79",
        "lib/webp_codec.LICENSE": "995c7ee35aceb7666829b7a501ca89c0864e12b493c1174b155774ab1e03d831",
    },
    "harfbuzzjs": {
        "dist/harfbuzz.wasm": "6eeed8e1bc9ad7773038e48ff8f9e07e0ad228572c594b45e5357e9c2f7a0b2e",
        "dist/harfbuzz-subset.wasm": "62415fe6bad92ef16f3e5d2dbed6c66a4adec7f5a59c6d27084811c92cce1ba5",
        "LICENSE": "5d09767b2cc476f08028b56d9384dc45061c5a3e90f9ad966e44addc8d26c8b1",
    },
}


class PublishedCaptures(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name).resolve()
        for rel in (FONTS, STUDIES):
            shutil.copytree(H4 / rel, self.root / rel)
        for owner, (prefix, _) in WASM.items():
            for rel in WASM_HASHES[owner]:
                target = self.root / prefix / rel
                target.parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(H4 / prefix / rel, target)
        shutil.copytree(SOURCE / PUBLISHED.removeprefix("resources/"), self.root / PUBLISHED)
        self.file = self.root / PUBLISHED_MANIFEST
        self.file.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(SOURCE / PUBLISHED_MANIFEST.removeprefix("resources/"), self.file)
        self.manifest = json.loads(self.file.read_bytes())

    def test_exact_capture_graph_and_archive_members(self):
        fixture = json.loads((H4 / "resources/SBOM.cdx.json").read_bytes())
        app = fixture["metadata"]["component"]["bom-ref"]
        refs = {c["name"]: c["bom-ref"] for c in fixture["components"]}
        edges = {c["ref"]: c["dependsOn"] for c in fixture["dependencies"]}
        notices = []
        attach_to_sbom(self.root, WASM_HASHES, app, refs, fixture["components"], edges, notices)
        files = [c for c in fixture["components"] if c.get("name","").startswith(PUBLISHED)]
        expected = self.manifest["captures"]
        self.assertEqual(len(files), len(expected))
        self.assertTrue(all(c["bom-ref"] in edges[app] for c in files))
        self.assertTrue(all(any(c["name"] in notice for notice in notices) for c in files))
        actual = {"package/" + p.relative_to(self.root).as_posix():p for p in self.root.rglob("*") if p.is_file()}
        # Simulates the extractfile map only. Historical H4 archive is a different kit.
        read = lambda k: actual[k].read_bytes()
        check_materials(set(actual), read, fixture["components"])
        with self.assertRaises((AssertionError, KeyError)):
            check_materials(set(actual), read, [c for c in fixture["components"] if c is not files[0]])
        with self.assertRaises((AssertionError, KeyError)):
            check_materials(set(actual) | {"package/"+PUBLISHED+"unexpected.png"}, read, fixture["components"])

    def test_reviewed_fields_match_locally_loaded_catalog(self):
        # Only the exact checked-in local ES module is read, in Node permission mode.
        # This launches no worker, provider, browser or external website.
        root = SOURCE / "apps/desktop"
        catalog = SOURCE / PUBLISHED.removeprefix("resources/") / "catalog.js"
        js = "import {captures} from " + json.dumps(catalog.as_uri()) + "; console.log(JSON.stringify(captures));"
        p = subprocess.run([str(NODE),"--permission","--allow-fs-read="+str(root),"--input-type=module","-e",js],
                           env={"HOME":str(self.root),"LANG":"C.UTF-8"},check=True,capture_output=True,text=True,timeout=12)
        records=json.loads(p.stdout)
        keys = set(self.manifest["captures"][0]) | {"treatment"}
        self.assertEqual(self.manifest["captures"], [{k:v[k] for k in keys if k in v} for v in records])

    def test_fail_closed_on_changed_png_or_missing_control(self):
        first=self.manifest["captures"][0]["file"]
        cases=[
            ("additional", "unlisted.png", b"unreviewed"),
            ("tampered", first, b"wrong"),
            ("missing", first, None),
            ("notice", "NOTICE.md", b"wrong"),
            ("catalog", "catalog.js", b"wrong"),
            ("required-control", "published.css", None),
        ]
        for label,file,changed in cases:
            with self.subTest(label=label):
                p=self.root/PUBLISHED/file
                old=p.read_bytes() if p.exists() else None
                if changed is None:p.unlink()
                else:p.write_bytes(changed)
                try:
                    with self.assertRaises((ValueError, FileNotFoundError)):inventory(self.root,WASM_HASHES)
                finally:
                    if old is None:p.unlink()
                    else:p.write_bytes(old)
        self.assertEqual(len([c for _,c,_ in inventory(self.root,WASM_HASHES) if c["name"].startswith(PUBLISHED)]),len(self.manifest["captures"]))

    def test_fail_closed_on_unreviewed_manifest_changes(self):
        before=self.file.read_bytes()
        originals=self.manifest["captures"]
        variants=[
            originals+[originals[0]],
            originals+[dict(originals[0],file="duplicate-under-new-id.png", id="duplicate-under-new-id")],
            [dict(originals[0],file="../take.png"),*originals[1:]],
            [dict(originals[0],license=" "),*originals[1:]],
            [dict(originals[0],license="CC BY 4.0"),*originals[1:]],
            [dict(originals[0],width=53),*originals[1:]],
            [dict(originals[0],policy="file:///not-public"),*originals[1:]],
            [dict(originals[0],credit=""),*originals[1:]],
        ]
        for first in originals:
            if "treatment" in first:
                variants.append([dict(c,treatment="") if c["id"]==first["id"] else c for c in originals])
                variants.append([{k:v for k,v in c.items() if k != "treatment"} if c["id"]==first["id"] else c for c in originals])
        for i,bad in enumerate(variants):
            with self.subTest(case=i):
                self.file.write_text(json.dumps({**self.manifest,"captures":bad}))
                with self.assertRaises(ValueError):inventory(self.root,WASM_HASHES)
        self.file.unlink()
        with self.assertRaises((ValueError, FileNotFoundError)):inventory(self.root,WASM_HASHES)
        self.file.write_bytes(before)


if __name__ == "__main__":
    unittest.main()
