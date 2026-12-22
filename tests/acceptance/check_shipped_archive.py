"""Independent verification of file-level records against an archived platform kit."""
import hashlib


def check_materials(names, read, components):
    # A package-level license must not hide an unlisted shipped face, study or
    # Wasm. Compare the inventory to the actual archived files, not a count.
    records = [c for c in components if c.get("type") == "file" and c["bom-ref"].startswith("shipped-file:")]
    material = {c["name"]: c for c in records}
    assert len(records) == len(material), "Duplicate shipped file record"
    expected = {name.removeprefix("package/") for name in names if (
        name.startswith("package/resources/apps/desktop/public/fonts/") and name.endswith(".ttf")
        or name.startswith("package/resources/knowledge/studies/") and name.endswith(".png")
        or name.startswith("package/resources/knowledge/fonts/") and name.endswith(".ttf")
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
