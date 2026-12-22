"""Build-only inventory of fonts, visual studies and Wasm in the offline kit.

This says which bytes and declarations ship, not that every upstream right is cleared.
"""
from __future__ import annotations

import hashlib
import json
import re
from pathlib import Path
from urllib.parse import urlsplit

FONTS = "resources/apps/desktop/public/fonts/"
LIBRARY = "resources/knowledge/fonts/"
STUDIES = "resources/knowledge/studies/"
FACES = {
    "IBMPlexSans_400Regular.ttf": ("IBM-Plex-OFL.txt", "8685116dfbcfa639621631c4af0ad62e52ddeb9979acbec0007ccef2e4801a27"),
    "IBMPlexSans_700Bold.ttf": ("IBM-Plex-OFL.txt", "cf74841e461235ac7205369329b14fd13a126af4c93927f8b287cad9aa6ffaab"),
    "Lora_400Regular.ttf": ("Lora-OFL.txt", "7ed00e7c9cdf16ab7e2fd2361fe45d4f0b61263cd60aae398b27b7ee08108827"),
}
OFL = {
    "IBM-Plex-OFL.txt": "d741e57d5f865e294df801f96b7b5161a88b211df65887e4358d271c9fc5fb4f",
    "Lora-OFL.txt": "6d6bc7bbb828514925dabcaf89e4771398d12c60dd1cb2bbb90eea129535d0f4",
}
# The npm package containing each Wasm is checked file-for-file against its locked
# upstream archive in sbom.py. Its package-level SPDX declaration does not transfer.
WASM = {
    "playwright-core": ("node_modules/playwright-core/", [
        ("lib/webp_codec.wasm", "lib/webp_codec.LICENSE", "Upstream codec and glue notices"),
    ]),
}


def read_shipped(root: Path, rel: str) -> bytes:
    path = root / rel
    if not path.is_file() or path.resolve() != root.resolve() / rel:
        raise ValueError(f"Missing, linked or unexpected shipped file: {rel}")
    return path.read_bytes()


def sha(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def require_set(directory: Path, expected: set[str], pattern: str) -> None:
    actual = {p.relative_to(directory).as_posix() for p in directory.rglob(pattern) if not p.is_dir() or p.is_symlink()}
    if expected != actual:
        raise ValueError(f"Unreviewed or missing files in {directory.name}: {sorted(expected ^ actual)}")


def public_url(value: str) -> bool:
    url = urlsplit(value)
    return url.scheme == "https" and bool(url.hostname) and not url.username and not url.password and not any(c.isspace() for c in value)


def inventory(root: Path, npm_files: dict[str, dict[str, str]]):
    """Return (owner or None for app, CycloneDX component, human notice) triples."""
    result = []

    def add(owner, rel, data, explanation, *, license_id=None, author=None, refs=(), properties=()):
        digest = sha(data)
        item = {"type": "file", "bom-ref": "shipped-file:" + rel, "name": rel,
                "hashes": [{"alg": "SHA-256", "content": digest}],
                "properties": [{"name": "design-harness:" + k, "value": v} for k, v in properties]}
        if license_id:
            item["licenses"] = [{"license": {"id": license_id}}]
        if author:
            item["author"] = author
        if refs:
            item["externalReferences"] = [{"type": kind, "url": url} for kind, url in refs]
        result.append((owner, item, f"{rel} — SHA-256 {digest} — {explanation}"))

    require_set(root / FONTS, set(FACES) | set(OFL), "*")
    for face, (notice, expected) in FACES.items():
        data = read_shipped(root, FONTS + face)
        notice_digest = sha(read_shipped(root, FONTS + notice))
        if sha(data) != expected or notice_digest != OFL[notice]:
            raise ValueError(f"Font or OFL notice digest changed: {face}")
        add(None, FONTS + face, data, "OFL-1.1; " + FONTS + notice,
            license_id="OFL-1.1", properties=[("notice", FONTS + notice), ("notice-sha256", notice_digest)])

    # The typefaces a finished site may use; every one ships with its own OFL text.
    families = json.loads(read_shipped(root, LIBRARY + "families.json"))
    listed = {"families.json"}
    for family in families:
        notice = family["licence"]
        legal = read_shipped(root, LIBRARY + notice)
        if b"SIL OPEN FONT LICENSE" not in legal.upper() or not public_url(family["source"]):
            raise ValueError(f"Typeface without its licence or source: {family['family']}")
        listed.add(notice)
        for face in family["faces"]:
            data = read_shipped(root, LIBRARY + face["file"])
            if sha(data) != face["sha256"] or face["file"] in listed:
                raise ValueError(f"Typeface changed or listed twice: {face['file']}")
            listed.add(face["file"])
            add(None, LIBRARY + face["file"], data, "OFL-1.1; " + LIBRARY + notice,
                license_id="OFL-1.1", refs=[("website", family["source"])],
                properties=[("notice", LIBRARY + notice), ("notice-sha256", sha(legal))])
    require_set(root / LIBRARY, listed, "*")

    catalog = json.loads(read_shipped(root, STUDIES + "catalog.json"))
    read_shipped(root, STUDIES + "README.md")  # contextual attribution, original sources and documented conversions
    if not isinstance(catalog, list) or not catalog:
        raise ValueError("Missing visual studies inventory")
    names = set()
    for entry in catalog:
        ident = entry["id"]
        if not re.fullmatch(r"[a-z0-9]+(?:-[a-z0-9]+)*", ident) or ident in names:
            raise ValueError("Invalid or duplicate study ID")
        names.add(ident)
        rel = STUDIES + ident + ".png"
        data = read_shipped(root, rel)
        if sha(data) != entry["sha256"] or not re.fullmatch(r"[a-f0-9]{64}", entry["original_sha256"]):
            raise ValueError(f"Study digest missing or different: {ident}")
        license_id = entry["license"]
        if (license_id not in {"CC0-1.0", "CC-BY-SA-4.0"} or not entry["author"].strip()
                or not all(public_url(entry[k]) for k in ("origin", "original", "license_url"))):
            raise ValueError(f"Study attribution incomplete or not reviewed: {ident}")
        add(None, rel, data, f"{entry['title']} / {entry['author']} — {license_id} — {entry['origin']} — {entry['license_url']}; see {STUDIES}README.md",
            license_id=license_id, author=entry["author"], refs=[("website", entry["origin"]), ("distribution", entry["original"])],
            properties=[("license-url", entry["license_url"]), ("catalog-declared-original-sha256", entry["original_sha256"]),
                        ("attribution", STUDIES + "README.md")])
    require_set(root / STUDIES, {name + ".png" for name in names} | {"catalog.json", "README.md", "README.en.md"}, "*")

    for owner, (prefix, known) in WASM.items():
        require_set(root / prefix, {rel for rel, _, _ in known}, "*.wasm")
        for file, notice, status in known:
            data = read_shipped(root, prefix + file)
            legal = read_shipped(root, prefix + notice)
            if (sha(data) != npm_files[owner][file] or sha(legal) != npm_files[owner][notice]
                    or data[:8] != b"\x00asm\x01\x00\x00\x00" or not legal.strip()):
                raise ValueError(f"Invalid Wasm or empty notice: {prefix}{file}")
            add(owner, prefix + file, data, f"{status}: {prefix}{notice}",
                properties=[("notice-scope", status), ("notice", prefix + notice), ("notice-sha256", sha(legal))])
    return result


def attach_to_sbom(root, npm_files, native, npm_refs, components, edges, summaries):
    for owner, item, notice in inventory(root, npm_files):
        components.append(item)
        edges[native if owner is None else npm_refs[owner]].append(item["bom-ref"])
        summaries.append(notice)
