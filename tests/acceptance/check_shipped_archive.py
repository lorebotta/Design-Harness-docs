"""Independent verification of file-level records against an archived platform kit."""
import hashlib
import json


def check_materials(names, read, components):
    # A package-level license must not hide an unlisted shipped face, study or
    # Wasm. Compare the inventory to the actual archived files, not a count.
    records = [c for c in components if c.get("type") == "file" and c["bom-ref"].startswith("shipped-file:")]
    material = {c["name"]: c for c in records}
    assert len(records) == len(material), "Duplicate shipped file record"
    gallery = "package/resources/apps/desktop/public/published/"
    manifest = "package/resources/packaging/published-captures.json"
    archived_gallery = {name for name in names if name.startswith(gallery) and name.rstrip("/") != gallery.rstrip("/")}
    if archived_gallery or manifest in names:
        check_published(archived_gallery, gallery, manifest, read, material)
    expected = {name.removeprefix("package/") for name in names if (
        name.startswith("package/resources/apps/desktop/public/fonts/") and name.endswith(".ttf")
        or name.startswith("package/resources/knowledge/studies/") and name.endswith(".png")
        or name.startswith(gallery) and name.endswith(".png")
        or name.endswith(".wasm"))}
    assert set(material) == expected
    for rel, item in material.items():
        assert item["bom-ref"] == "shipped-file:" + rel
        assert {"alg": "SHA-256", "content": hashlib.sha256(read("package/" + rel)).hexdigest()} in item["hashes"]
        props = {k["name"]: k["value"] for k in item["properties"]}
        if "design-harness:notice" in props:
            original_notice = read("package/" + props["design-harness:notice"])
            assert hashlib.sha256(original_notice).hexdigest() == props["design-harness:notice-sha256"]
        if rel.endswith(".wasm"):
            assert not item.get("licenses") and props["design-harness:notice-scope"]

def check_published(archived, gallery, manifest, read, material):
    assert archived, "Missing published-capture directory contents"
    reviewed = json.loads(read(manifest))
    assert reviewed["schema"] == 1
    assert hashlib.sha256(read(gallery + "catalog.js")).hexdigest() == reviewed["catalog_sha256"]
    assert hashlib.sha256(read(gallery + "NOTICE.md")).hexdigest() == reviewed["notice_sha256"]
    captures = reviewed["captures"]
    assert captures and len({c["file"] for c in captures}) == len(captures)
    controls = {"NOTICE.md", "catalog.js", "published.css", "view.js", "query.js"}
    assert archived == {gallery + f for f in controls | {c["file"] for c in captures}}
    for c in captures:
        name = gallery + c["file"]
        data = read(name)
        assert len(data) == c["bytes"] and hashlib.sha256(data).hexdigest() == c["sha256"]
        record = material[name.removeprefix("package/")]
        assert record["author"] == c["author"]
        props = {k["name"]: k["value"] for k in record["properties"]}
        assert props["design-harness:credit"] == c["credit"]
        assert props["design-harness:licence-url"] == c["licenseUrl"]
        assert props["design-harness:notice"] == (gallery + "NOTICE.md").removeprefix("package/")
        assert props["design-harness:notice-sha256"] == reviewed["notice_sha256"]
        assert props["design-harness:capture-size"] == str(c["bytes"])
        assert props["design-harness:capture-dimensions"] == f"{c['width']}x{c['height']}"
        assert props.get("design-harness:capture-treatment") == c.get("treatment")
        assert {k["url"] for k in record["externalReferences"]} == {c["source"], c["published"], c["policy"]}
        variants = {
            "CC0 1.0": "CC0-1.0",
            "CC BY 3.0": "CC-BY-3.0",
            "CC BY-SA 3.0 Unported": "CC-BY-SA-3.0",
            "CC BY 4.0": "CC-BY-4.0",
            "CC BY-SA 4.0": "CC-BY-SA-4.0",
        }
        assert record["licenses"] == [{"license": {"id": variants[c["license"]]}}]
