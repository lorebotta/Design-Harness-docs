#!/usr/bin/env python3
"""Read an existing installed Linux H4 kit and test the material inventory, offline.

Usage: python3 -IB tests/acceptance/shipped-materials.py PLATFORM_ROOT PLATFORM_TGZ
This checked-in receipt tests the frozen H4 bytes, not a rebuilt or newly licensed kit.
Only a disposable copy of the specific asset files is changed by the negative cases.
"""
import json
from pathlib import Path
import shutil
import sys
import tarfile
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "packaging"))
sys.path.insert(0, str(Path(__file__).resolve().parent))
from check_shipped_archive import check_materials
from shipped_materials import FONTS, STUDIES, WASM, attach_to_sbom, inventory

ROOT = Path(sys.argv.pop(1)).resolve()
ARCHIVE = Path(sys.argv.pop(1)).resolve()
# Digests measured separately in the archive→installed H4 audit. sbom.py derives
# its own from the whole verified npm archive, not from these fixture constants.
H4_NPM = {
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


class ShippedMaterials(unittest.TestCase):
    def test_exact_installed_h4(self):
        rows = inventory(ROOT, H4_NPM)
        apps = [c for owner, c, _ in rows if owner is None]
        tags = [c["licenses"][0]["license"]["id"] for c in apps]
        self.assertCountEqual(tags, ["OFL-1.1"] * 3 + ["CC0-1.0"] * 6 + ["CC-BY-SA-4.0"] * 4)
        self.assertCountEqual([owner for owner, _, _ in rows if owner], ["harfbuzzjs"] * 2 + ["playwright-core"])
        self.assertTrue(all("licenses" not in c for owner, c, _ in rows if owner))
        self.assertTrue(all(c["type"] == "file" and c["hashes"][0]["alg"] == "SHA-256" for _, c, _ in rows))
        self.assertEqual(len({c["bom-ref"] for _, c, _ in rows}), 16)
        self.assertNotIn(str(ROOT), json.dumps(rows))

    def test_attach_to_existing_h4_graph(self):
        sb = json.loads((ROOT / "resources/SBOM.cdx.json").read_bytes())
        native = sb["metadata"]["component"]["bom-ref"]
        refs = {c["name"]: c["bom-ref"] for c in sb["components"]}
        edges = {d["ref"]: d["dependsOn"] for d in sb["dependencies"]}
        summaries = []
        attach_to_sbom(ROOT, H4_NPM, native, refs, sb["components"], edges, summaries)
        records = [c for c in sb["components"] if c["bom-ref"].startswith("shipped-file:")]
        all_refs = [native, *(c["bom-ref"] for c in sb["components"])]
        self.assertEqual(len(all_refs), len(set(all_refs)))
        self.assertEqual(set(all_refs), set(edges) | {v for vs in edges.values() for v in vs})
        self.assertEqual(len(summaries), len(records))
        for c in records:
            name = c["name"]
            owners = [r for r, children in edges.items() if c["bom-ref"] in children]
            wanted = next((refs[k] for k, (prefix, _) in WASM.items() if name.startswith(prefix)), native)
            self.assertEqual(owners, [wanted])
            self.assertTrue(any(line.startswith(name + " — SHA-256 " + c["hashes"][0]["content"]) for line in summaries))

    def test_in_memory_inventory_against_original_tgz(self):
        # The immutable historical TGZ has its old SBOM. Compare the candidate
        # records to those same archived bytes without changing the historical kit.
        entries = [c for _, c, _ in inventory(ROOT, H4_NPM)]
        with tarfile.open(ARCHIVE, "r:gz") as archive:
            names = set(archive.getnames())
            def read(name):
                return archive.extractfile(name).read()
            check_materials(names, read, entries)
            with self.assertRaises(AssertionError):
                check_materials(names, read, entries[:-1])

    def test_reject_broken_materials(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp).resolve()
            for rel in (FONTS, STUDIES):
                shutil.copytree(ROOT / rel, root / rel)
            for owner, (prefix, _) in WASM.items():
                for rel in H4_NPM[owner]:
                    p = root / prefix / rel
                    p.parent.mkdir(parents=True, exist_ok=True)
                    shutil.copyfile(ROOT / prefix / rel, p)
            catalog = json.loads((root / STUDIES / "catalog.json").read_bytes())
            cases = [
                (FONTS + "Lora-OFL.txt", None),
                (FONTS + "IBM-Plex-OFL.txt", b"Altered notice"),
                (FONTS + "Lora_400Regular.ttf", b"Altered font"),
                (FONTS + "undeclared.woff2", b"extra"),
                (STUDIES + "unlisted.png", b"extra"),
                (STUDIES + catalog[0]["id"] + ".png", b"Altered study"),
                (STUDIES + "catalog.json", json.dumps(catalog + [catalog[0]]).encode()),
                (STUDIES + "catalog.json", json.dumps([dict(catalog[0], id="../escape"), *catalog[1:]]).encode()),
                (STUDIES + "catalog.json", json.dumps([dict(catalog[0], license_url="file:///not-public"), *catalog[1:]]).encode()),
                (WASM["playwright-core"][0] + "lib/webp_codec.LICENSE", None),
                (WASM["playwright-core"][0] + "lib/webp_codec.LICENSE", b"Wrong notice"),
                (WASM["harfbuzzjs"][0] + "dist/harfbuzz-subset.wasm", b"\x00asm\x01\x00\x00\x00unmatched"),
                (WASM["harfbuzzjs"][0] + "dist/unlisted.wasm", b"extra"),
            ]
            for name, new in cases:
                with self.subTest(path=name):
                    p = root / name
                    original = p.read_bytes() if p.exists() else None
                    if new is None:
                        p.unlink()
                    else:
                        p.write_bytes(new)
                    try:
                        with self.assertRaises((ValueError, FileNotFoundError)):
                            inventory(root, H4_NPM)
                    finally:
                        if original is None:
                            p.unlink()
                        else:
                            p.write_bytes(original)
            self.assertEqual(len(inventory(root, H4_NPM)), 16)


if __name__ == "__main__":
    unittest.main()
