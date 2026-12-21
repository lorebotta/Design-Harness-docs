"""Build-only inventory of fonts, visual studies, published captures and Wasm in the offline kit.

This says which bytes and declarations ship, not that every upstream right is cleared.
"""
from __future__ import annotations

import hashlib
import json
import re
from pathlib import Path
from urllib.parse import urlsplit

FONTS = "resources/apps/desktop/public/fonts/"
STUDIES = "resources/knowledge/studies/"
PUBLISHED = "resources/apps/desktop/public/published/"
PUBLISHED_MANIFEST = "resources/packaging/published-captures.json"
PUBLISHED_CONTROLS = {"NOTICE.md", "catalog.js", "published.css", "view.js", "query.js"}
# Only explicit schemes in the reviewed local declarations, not inheritance
# from the application, the surrounding website, or a reference library.
PUBLISHED_LICENSES = {
    "CC0 1.0": ("CC0-1.0", "https://creativecommons.org/publicdomain/zero/1.0/"),
    "CC BY 3.0": ("CC-BY-3.0", "https://creativecommons.org/licenses/by/3.0/"),
    "CC BY-SA 3.0 Unported": ("CC-BY-SA-3.0", "https://creativecommons.org/licenses/by-sa/3.0/"),
    "CC BY 4.0": ("CC-BY-4.0", "https://creativecommons.org/licenses/by/4.0/"),
    "CC BY-SA 4.0": ("CC-BY-SA-4.0", "https://creativecommons.org/licenses/by-sa/4.0/"),
}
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
    "harfbuzzjs": ("resources/workers/boards/node_modules/harfbuzzjs/", [
        ("dist/harfbuzz.wasm", "LICENSE", "Wrapper notice only; exact compiled upstream source and notices unqualified"),
        ("dist/harfbuzz-subset.wasm", "LICENSE", "Wrapper notice only; exact compiled upstream source and notices unqualified"),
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


def published_captures(root: Path):
    # Old H4 receipts contain neither path; current assembly copies both.
    # A half-present editorial namespace never passes silently.
    gallery, manifest = root / PUBLISHED, root / PUBLISHED_MANIFEST
    if not any(p.exists() or p.is_symlink() for p in (gallery, manifest)):
        return []
    raw = json.loads(read_shipped(root, PUBLISHED_MANIFEST), object_pairs_hook=checked_json_object)
    if not isinstance(raw, dict) or set(raw) != {"schema", "catalog_sha256", "notice_sha256", "captures"} or type(raw["schema"]) is not int or raw["schema"] != 1:
        raise ValueError("Invalid reviewed published-capture manifest")
    notice = read_shipped(root, PUBLISHED + "NOTICE.md")
    if not notice.strip() or sha(notice) != raw["notice_sha256"] or sha(read_shipped(root, PUBLISHED + "catalog.js")) != raw["catalog_sha256"]:
        raise ValueError("Published capture catalog or notice changed; recheck the manifest")
    entries = raw["captures"]
    if not isinstance(entries, list) or not entries:
        raise ValueError("Missing published captures")
    expected = set(PUBLISHED_CONTROLS)
    ids = set()
    digests = set()
    checked = []
    fields = {"file", "id", "title", "author", "credit", "state", "source", "published", "policy", "license", "licenseUrl", "width", "height", "bytes", "sha256"}
    for e in entries:
        if not isinstance(e, dict) or not fields <= set(e) <= fields | {"treatment"}:
            raise ValueError("Incomplete published capture metadata")
        name, ident = e["file"], e["id"]
        if (not isinstance(name, str) or not re.fullmatch(r"[a-z][a-z0-9-]{0,64}[.]png", name)
                or name in expected or not isinstance(ident, str) or not re.fullmatch(r"[a-z][a-z0-9-]{0,64}", ident)
                or ident in ids):
            raise ValueError("Unsafe or duplicate published capture name/ID")
        expected.add(name)
        ids.add(ident)
        texts = ("title", "author", "credit", "state", "source", "published", "policy", "license", "licenseUrl")
        if not all(isinstance(e[k], str) and e[k].strip() and not any(ord(c) < 32 for c in e[k]) for k in texts):
            raise ValueError(f"Missing capture attribution or scope: {name}")
        declared = PUBLISHED_LICENSES.get(e["license"])
        if (not declared or declared[1] != e["licenseUrl"] or e["source"] == e["published"]
                or not all(public_url(e[k]) for k in ("source", "published", "policy", "licenseUrl"))):
            raise ValueError(f"Missing or unrecognized declared capture terms: {name}")
        treatment = e.get("treatment")
        # A BY-family capture records the operation on the raster (including
        # explicitly unmodified) independently of the visible historic state.
        if ("treatment" in e or declared[0].startswith("CC-BY-")) and (
                not isinstance(treatment, str) or not treatment.strip() or any(ord(c) < 32 for c in treatment)):
            raise ValueError(f"Missing explicit capture transformation scope: {name}")
        dimensions = (e["width"], e["height"])
        if (not all(type(n) is int and 0 < n <= 8192 for n in dimensions)
                or type(e["bytes"]) is not int or not 24 <= e["bytes"] <= 2_000_000
                or not isinstance(e["sha256"], str) or not re.fullmatch(r"[0-9a-f]{64}", e["sha256"])):
            raise ValueError(f"Invalid capture digest, size or viewport: {name}")
        if e["sha256"] in digests:
            raise ValueError(f"Duplicate published capture bytes: {name}")
        digests.add(e["sha256"])
        data = read_shipped(root, PUBLISHED + name)
        if (len(data) != e["bytes"] or sha(data) != e["sha256"] or data[:16] != b"\x89PNG\r\n\x1a\n\x00\x00\x00\x0dIHDR"
                or tuple(int.from_bytes(data[i:i+4], "big") for i in (16,20)) != dimensions):
            raise ValueError(f"Published capture bytes or dimensions changed: {name}")
        checked.append((name, e, declared[0], data, raw["notice_sha256"]))
    members = list(gallery.iterdir())
    if {member.name for member in members} != expected or any(member.is_symlink() or not member.is_file() for member in members):
        raise ValueError("Unexpected or missing material in published capture directory")
    return checked


def checked_json_object(items):
    result = {}
    for key, value in items:
        if key in result:
            raise ValueError(f"Duplicate published manifest field: {key}")
        result[key] = value
    return result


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
    require_set(root / STUDIES, {name + ".png" for name in names} | {"catalog.json", "README.md"}, "*")

    for name, e, identifier, data, notice_digest in published_captures(root):
        add(None, PUBLISHED + name, data,
            (f"{e['title']} / {e['credit']} — declared {identifier}; {e['source']} — {e['licenseUrl']}; see {PUBLISHED}NOTICE.md"
             + (f" — {e['treatment']}" if "treatment" in e else "")),
            license_id=identifier, author=e["author"],
            refs=[("website", e["published"]), ("distribution", e["source"]), ("documentation", e["policy"])],
            properties=[("scope", "Published work screenshot: source declaration, not a software licence or independent rights clearance"),
                        ("credit", e["credit"]), ("captured-state", e["state"]), ("licence-url", e["licenseUrl"]),
                        ("notice", PUBLISHED + "NOTICE.md"), ("notice-sha256", notice_digest),
                        ("capture-size", str(e["bytes"])), ("capture-dimensions", f"{e['width']}x{e['height']}"),
                        *([("capture-treatment", e["treatment"])] if "treatment" in e else [])])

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
