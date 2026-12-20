"""Desktop RPC/SQLite regression. Only prior proposal bytes are seeded, never model/browser output claims.
Run: DESIGN_HARNESS_BIN=/path/to/native python3 tests/acceptance/direction-ops.py
No external model/client runs; the Ollama model is deliberately unset throughout.
"""
from contextlib import closing
import hashlib
import json
import os
from pathlib import Path
import sqlite3
import subprocess
import tempfile
import time

BINARY = Path(os.environ["DESIGN_HARNESS_BIN"]).resolve(strict=True)
with tempfile.TemporaryDirectory(prefix="dh direction ops ") as working:
    root = Path(working)
    home, project = root / "state", root / "Progetto è"
    project.mkdir()
    env = {"HOME": str(root), "PATH": os.defpath, "DESIGN_HARNESS_HOME": str(home)}
    for k in ("SystemRoot", "USERPROFILE", "TEMP", "TMP"):
        if k in os.environ:
            env[k] = os.environ[k]

    def rpc(op, fields, expect=None):
        data = {"v": 1, "id": "direction-ops", "op": op, "input": fields}
        proc = subprocess.run([BINARY, "ui"], cwd=project, env=env, input=json.dumps(data),
                              capture_output=True, text=True, timeout=15, check=False)
        reply = json.loads(proc.stdout)
        if expect:
            assert not reply["ok"] and reply["error"]["code"] == expect, (op,reply)
            return
        assert reply["ok"], (op,reply)
        return reply["output"]

    pid = rpc("project.create", {"name":"Fixture","path":str(project)})["project_id"]
    ctx = {"project_id":pid,"session_id":rpc("session.create", {"project_id":pid,"title":"Test"})["session_id"]}
    db_file, = home.rglob("project.sqlite")

    def get_run(run_id):
        with closing(sqlite3.connect(db_file)) as db, db:
            row = db.execute("SELECT state,cfg,spent FROM runs WHERE id=?", (run_id,)).fetchone()
            return row[0],json.loads(row[1]),row[2]

    def wait_done(run_id):
        for _ in range(120):
            state, cfg, spent = get_run(run_id)
            if state not in ("pending","running"):
                assert spent == 0, "Test must not reach a provider"
                return cfg
            time.sleep(.1)
        raise AssertionError("Fixture timed out")

    def chat(text):
        rid = rpc("pr1.message", dict(ctx,text=text))["run_id"]
        wait_done(rid)
        return rid

    def seed_proposal(rid, cid, prior_permissions=False):
        # Represent a past run on fictional input, with explicit fixture provenance.
        # All new operations and store reads go through the checked-in native executable.
        raw = ("<title>Fixture "+cid+"</title>").encode()
        digest = hashlib.sha256(raw).hexdigest()
        (db_file.parent/"blobs"/digest).write_bytes(raw)
        with closing(sqlite3.connect(db_file)) as db, db:
            db.execute("INSERT INTO artifacts(run_id,id,digest,media,bytes) VALUES(?,?,?,?,?)",
                       (rid,cid,digest,"text/html",len(raw)))
            if prior_permissions:
                # Model empty and provider local: no service or account required even on v1.
                db.execute("UPDATE runs SET cfg=json_set(cfg,'$.allow_remote',json('true'),'$.offline',json('false'),'$.no_network',json('true'),'$.limits.calls',7) WHERE id=?", (rid,))
            db.execute("UPDATE runs SET state='completed',verdict='OPEN' WHERE id=?", (rid,))
        progress=home/"ui"/pid/"jobs"/rid/"progress.json"
        progress.write_text(json.dumps({"running":False,"selected":cid,"candidates":[{"id":cid,"digest":digest,"title":"Fixture"}]}))

    rpc("settings.update", {"project_id":pid,"provider":"ollama","profile":"fast","model":"","offline":True,"allow_remote":False})
    first = chat("Prima richiesta fittizia.")
    assert rpc("workspace.get",ctx)["run"]["can_reject"] is False
    rpc("candidate.reject_all",dict(ctx,reason="Ancora nessuna proposta"),expect="NO_DIRECTIONS_TO_REJECT")
    seed_proposal(first,"prima",prior_permissions=True)
    assert rpc("workspace.get",ctx)["run"]["can_reject"] is True
    rpc("settings.update", {"project_id":pid,"profile":"studio","offline":True,"allow_remote":False})
    new=rpc("candidate.reject_all",dict(ctx,reason="La gerarchia deve cambiare."))["run_id"]
    cfg=wait_done(new)
    assert new!=first and cfg["profile"]=="studio" and cfg["allow_remote"] is False and cfg["offline"] is True
    assert cfg["no_network"] is True and cfg["limits"]["calls"]==7
    assert "conversation_basis" not in cfg and cfg["rejected_run"] == first
    assert not list(project.iterdir())
    print("PASS: empty candidates refused; real archived candidate can be rejected; new run uses current profile/permissions, retains limits; no call or write.")

    seed_proposal(new,"recente")
    pending=chat("Prosegui senza scegliere una proposta non approvata.")
    assert "conversation_basis" not in get_run(pending)[1]
    rpc("history.restore",dict(ctx,revision_id="prima"))
    assert rpc("workspace.get",ctx)["preview_id"]=="prima"
    continuation=chat("Usa la direzione che ho ripristinato dalla cronologia.")
    basis=get_run(continuation)[1]["conversation_basis"]
    assert basis=={"run":first,"candidate":"prima","sha256":hashlib.sha256(b"<title>Fixture prima</title>").hexdigest()}
    assert not list(project.iterdir())
    print("PASS: provisional OPEN is never a chosen conversation base; selecting older history wins over a newer preview.")

    # A verified choice in a later run supersedes a historical one, even if a
    # later unsuccessful request has no preview of its own.
    seed_proposal(continuation,"finale")
    with closing(sqlite3.connect(db_file)) as db, db:
        db.execute("INSERT INTO candidates(run_id,id,snapshot,is_best) VALUES(?,?,?,1)",(continuation,"finale","finale"))
        db.execute("UPDATE runs SET verdict='PASS' WHERE id=?",(continuation,))
    inherited = chat("Continua dalla più recente direzione verificata.")
    assert get_run(inherited)[1]["conversation_basis"]["candidate"] == "finale"
    assert rpc("workspace.get",ctx).get("preview_id") != "prima"
    seed_proposal(inherited,"ultima")
    rpc("candidate.select",dict(ctx,candidate_id="ultima"))
    rejected=rpc("candidate.reject_all",dict(ctx,reason="Nuovo tentativo vuoto."))["run_id"]
    wait_done(rejected)
    assert rpc("workspace.get",ctx).get("preview_id") != "ultima"
    blank=chat("Non rimettere in gioco le direzioni rifiutate.")
    assert "conversation_basis" not in get_run(blank)[1]

    # Purge the explicit selection, not the user project: no phantom preview,
    # unrecoverable selection, or implicit fallback to a rejected direction.
    rpc("history.restore",dict(ctx,revision_id="prima"))
    assert rpc("workspace.get",ctx)["preview_id"] == "prima"
    receipt=rpc("evidence.purge",dict(ctx,run_id=first,confirm=True))
    assert receipt["status"] == "finished"
    assert rpc("workspace.get",ctx).get("preview_id") != "prima"
    assert "conversation_basis" not in get_run(chat("Continua dopo la cancellazione delle prove."))[1]
    assert not list(project.iterdir())
    print("PASS: verified later best, no stale preview after rejection/purge, subsequent chat remains usable.")
    rpc("history.restore",dict(ctx,revision_id="recente"))
    assert rpc("workspace.get",ctx)["preview_id"]=="recente"
    studio = rpc("message.send",dict(ctx,text="Esplora altre strade senza scegliere il vecchio risultato."))
    assert studio["state"]=="research"
    reopened=rpc("workspace.get",ctx)
    assert reopened["studio"]["state"]=="research" and reopened["preview_id"] is None
    print("PASS: an archived PR selection does not supersede a fresh gallery.")
