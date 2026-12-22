#!/usr/bin/env python3
"""Check the material inventory of a freshly built platform archive, offline.

Usage: python3 -B tests/acceptance/shipped-materials.py PLATFORM.tgz
Negative cases alter only a disposable extraction.
"""
import hashlib
import json
from pathlib import Path
import sys
import tarfile
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "packaging"))
sys.path.insert(0, str(Path(__file__).resolve().parent))
from check_shipped_archive import check_materials
from shipped_materials import FONTS, LIBRARY, STUDIES, WASM, inventory

ARCHIVE = Path(sys.argv.pop(1)).resolve()


class ShippedMaterials(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        cls.addClassCleanup(cls.tmp.cleanup)
        with tarfile.open(ARCHIVE, "r:gz") as archive:
            archive.extractall(cls.tmp.name, filter="data")
        cls.root = Path(cls.tmp.name).resolve() / "package"
        # sbom.py already compares these with the locked upstream archive.
        cls.npm = {
            owner: {f: hashlib.sha256((cls.root / prefix / f).read_bytes()).hexdigest()
                    for wasm, notice, _ in known for f in (wasm, notice)}
            for owner, (prefix, known) in WASM.items()
        }

    def test_the_shipped_sbom_lists_every_material(self):
        components = json.loads((self.root / "resources/SBOM.cdx.json").read_text("utf-8"))["components"]
        with tarfile.open(ARCHIVE, "r:gz") as archive:
            names = set(archive.getnames())
            read = lambda name: archive.extractfile(name).read()
            check_materials(names, read, components)
            some = next(c for c in components if c["bom-ref"].startswith("shipped-file:"))
            with self.assertRaises(AssertionError):
                check_materials(names, read, [c for c in components if c is not some])

    def test_reject_broken_materials(self):
        root = self.root
        good = len(inventory(root, self.npm))
        catalog = json.loads((root / STUDIES / "catalog.json").read_bytes())
        families = json.loads((root / LIBRARY / "families.json").read_bytes())
        codec = WASM["playwright-core"][0] + "lib/webp_codec"
        cases = [
            (FONTS + "Lora-OFL.txt", None),
            (FONTS + "Lora_400Regular.ttf", b"Altered font"),
            (FONTS + "undeclared.woff2", b"extra"),
            (LIBRARY + families[0]["licence"], b"Altered notice"),
            (LIBRARY + families[0]["faces"][0]["file"], b"Altered font"),
            (LIBRARY + "undeclared.ttf", b"extra"),
            (STUDIES + "unlisted.png", b"extra"),
            (STUDIES + catalog[0]["id"] + ".png", b"Altered study"),
            (STUDIES + "catalog.json", json.dumps([dict(catalog[0], id="../escape"), *catalog[1:]]).encode()),
            (codec + ".LICENSE", None),
            (codec + ".wasm", b"\x00asm\x01\x00\x00\x00unmatched"),
        ]
        for name, new in cases:
            with self.subTest(path=name):
                p = root / name
                original = p.read_bytes() if p.exists() else None
                p.unlink() if new is None else p.write_bytes(new)
                try:
                    with self.assertRaises((ValueError, FileNotFoundError)):
                        inventory(root, self.npm)
                finally:
                    p.unlink() if original is None else p.write_bytes(original)
        self.assertEqual(len(inventory(root, self.npm)), good)


if __name__ == "__main__":
    unittest.main()
