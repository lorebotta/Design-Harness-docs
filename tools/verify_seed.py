"""Offline maintainer checks. Run from a trusted checkout. No browser or model calls."""
import hashlib
import json
from pathlib import Path
import re
import sqlite3
import struct
import xml.etree.ElementTree as ET

from jsonschema import Draft202012Validator

ROOT = Path(__file__).resolve().parents[1]
if not __debug__:
    raise SystemExit("Run Python without -O so validation assertions are enabled.")


def local(path):
    p = (ROOT / path).resolve()
    assert p.is_relative_to(ROOT) and p.is_file(), path
    return p


def read(path):
    return local(path).read_text(encoding="utf-8")


def rows(path):
    return [json.loads(line) for line in read(path).splitlines()]


def verified(path, digest):
    data = local(path).read_bytes()
    assert hashlib.sha256(data).hexdigest() == digest, path
    return data


def queries(folder):
    sql = {}
    docs = sorted((ROOT / folder).glob("[0-9][0-9]-*.md"))
    assert [int(p.name[:2]) for p in docs] == list(range(41))
    for p in docs:
        for block in re.findall(r"```xml\n(.*?)\n```", read(p), re.S):
            for el in ET.fromstring("<root>" + block + "</root>"):
                if el.tag in {"sql_schema", "sql_query"}:
                    sql[el.get("name", p.name[:2])] = el.text
                if (el.text or "").lstrip().startswith("{"):
                    json.loads(el.text)
    return sql


def check_files(record, variant):
    s = record["structure"]
    assert s["html_path"] == variant["html"] and record["digest"] == variant["html_sha256"]
    verified(s["html_path"], record["digest"])
    assert s["captures"] == variant["captures"] and not variant["errors"]
    assert s["functional_checks"] == variant["functional"]
    assert {c["viewport"][0] for c in s["captures"]} == {320, 390, 768, 1440}
    for c in s["captures"]:
        if record["role"] != "negative":
            assert c["overflow_x"] == 0, record["id"]
        if c["viewport"][0] in {320, 768}:
            continue
        png = verified(c["screenshot"], c["sha256"])
        assert png[:8] == b"\x89PNG\r\n\x1a\n" and list(struct.unpack(">II", png[16:24])) == c["screenshot_size"]
        graph = json.loads(verified(c["graph"], c["graph_sha256"]))
        ids = {n["id"] for n in graph["nodes"]}
        assert graph["viewport"] == c["viewport"] and graph["document"] == c["document"]
        assert len(ids) == len(graph["nodes"]) == c["node_count"]
        assert all({e["from"], e["to"]} <= ids for e in graph["edges"])


def check_pair(pair, records):
    bad, good = (records[pair[key]] for key in ("before_id", "after_id"))
    assert bad["role"] == "negative" and good["role"] == "direct"
    case = json.loads(read(good["structure"]["case_path"]))
    assert case["task"] == pair["task"] == good["task"] == bad["task"]
    assert case["family"] == pair["family"]
    assert set(case["related_reference_ids"]) <= records.keys()
    capture = case["capture"]
    for row, other, key in [(bad, good, "bad"), (good, bad, "good")]:
        assert row["structure"]["paired_id"] == other["id"]
        assert row["structure"]["case_path"] == good["structure"]["case_path"]
        check_files(row, capture["variants"][key])
    assert pair["evidence"]["measurements"] == capture["measurements"]
    for m in capture["measurements"]:
        def value(key):
            cs = capture["variants"][key]["captures"]
            c = next(c for c in cs if c["viewport"][0] == m["viewport"])
            if m["metric"] == "overflow":
                return c["overflow_x"]
            return c["target_box"][{"width": 2, "y": 1}[m["metric"]]]
        a, b = value("bad"), value("good")
        assert (a, b) == (m["bad"], m["good"]), (case["key"], m)
        better = {"higher": b > a, "lower": b < a, "fix": a > 0 and b == 0}[m["direction"]]
        assert m["improves"] == better and (better or a == b)
        assert m["outcome"] == ("improved" if better else "equal")
    return capture["measurements"]


def check_search(records, examples):
    sql = queries("docs")
    assert sql == queries("docs/en")
    db = sqlite3.connect(":memory:")
    for key in ("06", "07"):
        db.executescript(sql[key])
    for _ in range(2):
        with db:
            for r in records.values():
                s = dict(r["structure"], reference_id=r["id"])
                summary = r["summary"] + "\n" + " ".join(s["tags"])
                db.execute(sql["seed_import"], dict(r, indexed_summary=summary, structure=json.dumps(s)))
        for table in ("refs", "ref_fts"):
            assert db.execute(f"SELECT count(*) FROM {table}").fetchone()[0] == len(records)
    assert db.execute("PRAGMA integrity_check").fetchone() == ("ok",)
    assert not db.execute("PRAGMA foreign_key_check").fetchall()
    ids = {i: json.loads(s)["reference_id"] for i, s in db.execute("SELECT id,structure FROM refs")}
    for term in examples:
        for key in ("search", "counterexamples"):
            hits = db.execute(sql[key], dict(terms='"' + term.replace('"', '""') + '"', n=6)).fetchall()
            assert hits and all((hit[2] == "negative") == (key == "counterexamples") for hit in hits), term
            assert set(examples[term][key]) == {ids[hit[0]] for hit in hits}, (key, term, hits)
    db.close()


def main():
    manifest = json.loads(read("knowledge/manifest.json"))
    validation = json.loads(read("knowledge/VALIDATION.json"))
    stats = manifest["stats"]
    assert stats == validation["stats"]
    schema = json.loads(read(manifest["schema"]))
    Draft202012Validator.check_schema(schema)
    validator = Draft202012Validator(schema, format_checker=Draft202012Validator.FORMAT_CHECKER)
    records, pairs = {}, []
    for family in manifest["families"]:
        entries = rows(family["catalog"])
        assert sum(r["id"].startswith("ext-") for r in entries) == family["external"]
        assert len(entries) == family["external"] + family["local"]
        for r in entries:
            validator.validate(r)
            s = r["structure"]
            assert s["family"] == family["id"] and r["id"] not in records
            records[r["id"]] = r
            if r["id"].startswith("ext-"):
                assert r["rights"] == "metadata" and s["visual_status"] == "external_not_captured"
                assert s["observed_graph"] is None and s["visual_features"] is None
            else:
                assert s["kind"] == "fixture" and s["visual_status"] == "captured_local"
        pairs.extend(rows(family["critiques"]))
    assert len(records) == stats["reference_records"] == stats["external_cards"] + stats["fixture_variants"]
    covered = {p[k] for p in pairs for k in ("before_id", "after_id")}
    assert covered == {i for i in records if i.startswith("local-")}
    assert len(covered) == stats["fixture_variants"] == 2 * len(pairs) == 2 * stats["critique_pairs"]
    assert 2 * len(covered) == stats["screenshots"] == stats["graphs"]
    metrics = [m for pair in pairs for m in check_pair(pair, records)]
    assert len(metrics) == stats["comparison_measurements"]
    assert sum(m["improves"] for m in metrics) == stats["comparison_improved"]
    assert sum(m["bad"] == m["good"] for m in metrics) == stats["comparison_equal"]
    check_search(records, validation["fts_query_examples"])
    print(f"OK · {len(records)} records, {len(pairs)} pairs, {len(metrics)} measurements, SQL and import ×2")


if __name__ == "__main__":
    main()
