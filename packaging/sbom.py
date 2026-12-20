#!/usr/bin/env python3
"""Generate a local CycloneDX inventory and third-party notices. Build-time only, no network."""
from __future__ import annotations
import argparse, base64, hashlib, json, os, re, shutil, subprocess, sys, tarfile, tomllib
from pathlib import Path, PurePosixPath
from urllib.parse import quote

ROOT = Path(__file__).resolve().parents[1]
def cmd(*args):
    return subprocess.check_output(args, cwd=ROOT, text=True).strip()
def digest(path):
    with path.open("rb") as f: return hashlib.file_digest(f, "sha256").hexdigest()
def prop(k,v): return {"name":"design-harness:"+k,"value":str(v)}
def component(ref,name,version,kind="library",lic=None,url=None,scope="required",properties=None):
    c={"type":kind,"bom-ref":ref,"name":name,"version":str(version),"scope":scope}
    if lic: c["licenses"]=[{"license":{"name":lic}}]
    if url:c["externalReferences"]=[{"type":"distribution","url":url}]
    if properties:c["properties"]=[prop(k,v) for k,v in sorted(properties.items())]
    return c
def collect(source,dest):
    paths=[]
    for f in sorted(source.rglob("*")):
        if not f.is_file() or f.is_symlink() or f.stat().st_size>4*1024*1024:continue
        n=f.name.lower()
        if re.search(r"licen[sc]e|thirdparty.?notices|third.party.?(notices|licenses)|^notice([.\-_]|$)|^copying([.\-_]|$)|^copyright([.\-_]|$)",n) and f.suffix not in {".rs",".c",".h",".js",".ts",".mjs"}:
            p=dest/f.relative_to(source);p.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(f,p);paths.append(str(f.relative_to(source)))
    return paths

ap=argparse.ArgumentParser()
ap.add_argument("--platform-root",required=True,type=Path);ap.add_argument("--binary",required=True,type=Path)
ap.add_argument("--host",required=True);ap.add_argument("--target-triple",choices=["x86_64-pc-windows-gnu"])
a=ap.parse_args();root=a.platform_root.resolve();res=root/"resources"; legal=res/"legal"
legal.mkdir(exist_ok=False)
rust=cmd("rustc","-vV"); host=next(line.split(":",1)[1].strip() for line in rust.splitlines() if line.startswith("host:"))
build_host=host
if a.target_triple:
    if a.host!="win32-x64":raise RuntimeError("Cross target incompatible with archive")
    host=a.target_triple
meta=json.loads(cmd("cargo","metadata","--format-version","1","--filter-platform",host,"--locked","--offline"))
lock=tomllib.loads((ROOT/"Cargo.lock").read_text())
locked={(p["name"],p["version"]):p for p in lock["package"]}
nodes={n["id"]:n for n in meta["resolve"]["nodes"]}; packages={p["id"]:p for p in meta["packages"]}
cli=next(i for i,p in packages.items() if not p["source"] and p["name"]=="design-harness-cli")
seen=set();links={};build=set()
def walk(i):
    if i in seen:return
    seen.add(i);links[i]=set()
    for d in nodes[i]["deps"]:
        roles={k["kind"] for k in d["dep_kinds"]}
        if not roles.intersection({None,"build"}):continue
        links[i].add(d["pkg"])
        if "build" in roles:build.add(d["pkg"])
        walk(d["pkg"])
walk(cli)
def rid(p):
    base="pkg:cargo/" if p["source"] else "local-crate:"
    return base+p["name"]+"@"+p["version"]
components=[];edges={};summaries=[];checked=0;native="design-harness-"+a.host
cache=Path(os.environ.get("CARGO_HOME",Path.home()/".cargo"))/"registry/cache"
for i in sorted(seen,key=lambda k:rid(packages[k])):
    p=packages[i]; name=p["name"];v=p["version"];r=rid(p);d=Path(p["manifest_path"]).parent
    sd={"packaging":"compiled dependency or build helper" if p["source"] else "workspace", "declaration-source":"Cargo manifest"}
    if i in build:sd["has-build-edge"]="true"
    if any("proc-macro" in t["kind"] for t in p["targets"]):sd["proc-macro"]="build-time"
    lic=p["license"]
    if not p["source"] and not lic:sd["license-status"]="No grant asserted; see LICENSE-CODE"
    if p["source"]:
        if not p["source"].startswith("registry+") or not lic:raise RuntimeError("Review source/license: "+name)
        key=locked[(name,v)]["checksum"];archives=list(cache.glob("*/"+name+"-"+v+".crate"))
        match=next((x for x in archives if digest(x)==key),None)
        if not match:raise RuntimeError("Missing or altered locked upstream source archive: "+name)
        checked+=1;dest=legal/"rust"/(name+"-"+v);found=collect(d,dest)
        # MPL source and packages without a separately named standalone license are
        # shipped unchanged; the upstream source includes their own copyright headers.
        if "MPL-" in lic or not found:
            dest.mkdir(parents=True,exist_ok=True);shutil.copyfile(match,dest/match.name)
        url=f"https://static.crates.io/crates/{name}/{name}-{v}.crate"
        c=component(r,name,v,lic=lic,url=url,properties=sd)
        c["purl"]=r;c["hashes"]=[{"alg":"SHA-256","content":key}]
        summaries.append(f"{name} {v} — {lic} — {url}")
    else:
        c=component(r,name,v,lic=lic,properties=sd)
    edges[r]=sorted(rid(packages[x]) for x in links[i]);components.append(c)

nativehash=digest(a.binary); rustver=rust.splitlines()[0].split()[1]
libdocs=Path(cmd("rustc","--print","sysroot"))/"share/doc/rust"
if not (libdocs/"COPYRIGHT-library.html").is_file():raise RuntimeError("Rust standard library notices missing")
stdlib=legal/"rust-standard-library";stdlib.mkdir();shutil.copyfile(libdocs/"COPYRIGHT-library.html",stdlib/"COPYRIGHT-library.html")
shutil.copytree(libdocs/"licenses",stdlib/"licenses")
std=component("rust-standard-library","Rust standard library",rustver,lic="MIT OR Apache-2.0; additional attributions in COPYRIGHT-library.html",url=f"https://github.com/rust-lang/rust/tree/{rustver}/library")
components.append(std)
sp=next(p for i,p in packages.items() if i in seen and p["name"]=="libsqlite3-sys")
sqlite=(Path(sp["manifest_path"]).parent/"sqlite3/sqlite3.h").read_text(errors="replace")
sv=re.search(r'#define SQLITE_VERSION\s+"([^"]+)"',sqlite).group(1);sd=legal/"bundled-sqlite";sd.mkdir()
(sd/"NOTICE.txt").write_text(sqlite.split("*/",1)[0]+"*/\n")
components.append(component("upstream-sqlite","SQLite amalgamation",sv,lic="Public domain dedication (upstream source header)",url="https://www.sqlite.org/copyright.html"))
edges[rid(sp)].append("upstream-sqlite")
locksets=[json.loads((ROOT/dir/"package-lock.json").read_text())["packages"] for dir in ["workers/browser","apps/desktop"]]
npms=[];nref={}
npmcache=Path(cmd("npm","config","get","cache"))/"_cacache/content-v2/sha512"
for mod in sorted((root/"node_modules").iterdir()):
    mp=mod/"package.json"
    if not mp.is_file():continue
    p=json.loads(mp.read_text()); n=p["name"];v=p["version"];r="pkg:npm/"+quote(n,safe="/")+"@"+v
    entry=next(l["node_modules/"+n] for l in locksets if "node_modules/"+n in l)
    if entry["version"]!=v:raise RuntimeError("npm lock/version mismatch: "+n)
    assert entry["integrity"].startswith("sha512-")
    h=base64.b64decode(entry["integrity"].split("-",1)[1]).hex()
    # Address only the already-installed package's own digest. No cache enumeration,
    # npm credentials, network or cache modification.
    archive=npmcache/h[:2]/h[2:4]/h[4:]
    with archive.open("rb") as f:
        if hashlib.file_digest(f,"sha512").hexdigest()!=h:raise RuntimeError("npm tarball checksum mismatch: "+n)
    with tarfile.open(archive,mode="r:gz") as t:
        baseline={}
        for m in t:
            parts=PurePosixPath(m.name).parts
            if not parts or parts[0]!="package" or ".." in parts or not(m.isdir() or m.isfile()):raise RuntimeError("Unexpected npm archive member: "+n)
            if not m.isfile():continue
            f="/".join(parts[1:])
            if f in baseline:raise RuntimeError("Duplicate npm archive member: "+n)
            baseline[f]=hashlib.sha256(t.extractfile(m).read()).hexdigest()
    actual={f.relative_to(mod).as_posix():digest(f) for f in mod.rglob("*") if f.is_file()}
    if baseline!=actual:raise RuntimeError("Shipped npm bytes do not match the reviewed archive: "+n)
    c=component(r,n,v,lic=p["license"],url=entry["resolved"],properties={"packaging":"bundled npm; each unpacked file verified against locked, hashed registry tarball","verified-files":len(actual)})
    c["purl"]=r;c["hashes"]=[{"alg":"SHA-512","content":h}];components.append(c)
    found=collect(mod,legal/"npm"/(n+"-"+v))
    if not found:raise RuntimeError("Missing original notice: "+n)
    if n=="axe-core":c["externalReferences"].append({"type":"vcs","url":"https://github.com/dequelabs/axe-core/tree/v"+v})
    npms.append((r,p));nref[n]=r;summaries.append(f"{n} {v} — {p['license']} — {entry['resolved']}")
for r,p in npms:edges[r]=sorted(nref[n] for n in p.get("dependencies",{}) if n in nref)
dsrev="9e7a0955611d0ce6ad198b8b750cbb90ee1d120b"
ds="https://github.com/deepseek-ai/deepseek-harness/blob/"+dsrev+"/packages/client/ui-primitives/src/client/clipboard.ts"
shutil.copyfile(ROOT/"apps/desktop/THIRD_PARTY_NOTICES.md",legal/"DeepSeek-Harness-MIT.md")
components.append(component("deepseek-clipboard","DeepSeek Harness · adapted clipboard helper only",dsrev,lic="MIT",url=ds))
browser=json.loads((root/"node_modules/playwright-core/browsers.json").read_text())
b=next(x for x in browser["browsers"] if x["name"]=="chromium-headless-shell")
components.append(component("browser-external","Chromium Headless Shell",b["browserVersion"],"application",lic="BSD-3-Clause and Chromium third-party terms",url="https://playwright.dev/docs/browsers",properties={"distribution":"external, not in this kit","pinned-revision":b["revision"]}))
components.append(component("node-external","Node.js","24.x or 26.x; recommend 26 LTS","application",lic="MIT and Node.js third-party terms",url="https://nodejs.org/en/download",properties={"distribution":"external user-supplied runtime, not in this kit"}))
components.append(component("npm-installer-external","npm CLI","provided by the local Node installation","application",lic="Artistic-2.0 and upstream third-party terms",url="https://github.com/npm/cli",properties={"distribution":"external installer/build tool, not bundled"}))
components.append(component("desktop-browser-external","Chromium-family desktop browser","user-installed; verified compatible GUI required","application",properties={"distribution":"external; Chrome, Chromium or Edge, distinct from the pinned test shell"}))
for ref,name,url in [("provider-codex","Codex CLI","https://github.com/openai/codex"),("provider-claude","Claude Code","https://code.claude.com/"),("provider-ollama","Ollama","https://ollama.com/")]:
    components.append(component(ref,name,"user-installed; live capabilities probed at runtime","application",url=url,scope="optional",properties={"distribution":"not distributed; provider credentials, subscriptions and models excluded"}))
app=component(native,"Design Harness Linux x64" if a.host=="linux-x64" else "Design Harness "+a.host,"0.1.0-beta.1","application",properties={"license-status":"No grant asserted; see LICENSE-CODE","host-target":host,"compiler-host":build_host,"native-binary-SHA256":nativehash,"separate-knowledge-rights":"see knowledge/PROVENIENZA.md; API terms and linked third-party sites excluded"})
edges[native]=[rid(packages[cli]),"rust-standard-library","deepseek-clipboard","browser-external","node-external",*sorted(nref.values())]
edges[native].extend(["npm-installer-external","desktop-browser-external","provider-codex","provider-claude","provider-ollama"])
if a.host=="linux-x64":
    # Inspect the reviewed ELF without executing it; system link targets are not inside this archive.
    needed=sorted(set(re.findall(r"\(NEEDED\).*?\[([^]]+)\]",cmd("readelf","-d",str(a.binary)))))
    versions=set(re.findall(r"\bName: (GLIBC_\d+(?:\.\d+)+)\b",cmd("readelf","--version-info",str(a.binary))))
    assert versions,"Linux release did not declare the expected glibc ABI"
    newest=max(versions,key=lambda v:tuple(map(int,v.removeprefix("GLIBC_").split("."))))
    app["properties"].append(prop("native-highest-glibc-symbol-version",newest))
    for soname in needed:
        ref="system:"+soname
        props={"distribution":"provided by OS, not bundled","ELF-DT-NEEDED":soname}
        if soname.startswith(("libc.","libm.","ld-linux")):props["tested-glibc"]=os.confstr("CS_GNU_LIBC_VERSION")
        components.append(component(ref,soname,"OS-provided","library",properties=props));edges[native].append(ref)
document={"bomFormat":"CycloneDX","specVersion":"1.5","version":1,"metadata":{"component":app},"components":components,"dependencies":[{"ref":r,"dependsOn":sorted(set(vals))} for r,vals in sorted(edges.items())]}
(res/"SBOM.cdx.json").write_text(json.dumps(document,indent=2,ensure_ascii=False)+"\n")
(res/"THIRD-PARTY-NOTICES.txt").write_text("Design Harness local kit "+a.host+"\nNative executable SHA-256: "+nativehash+"\nCompiler/target: "+rustver+" "+host+"\n"+
    f"{checked} locked crate source hashes verified; normal and build graph included; no dev-only or other-target inventory.\n"+
    "Licenses below describe upstream packages; see legal/ for their original texts, selectors/MPL sources and Rust library notices.\n"+
    "npm hashes identify official source tarballs, also pinned in package-lock.json. No hosted CLI, desktop browser, model, Node runtime or Chromium binary is distributed.\n"+
    "DeepSeek clipboard MIT source/notice only: "+ds+"\nChromium external: "+b["browserVersion"]+" rev "+b["revision"]+"; SQLite amalgamation: "+sv+".\n"+
    "\n".join(sorted(summaries))+"\n")
print(f"Verified {checked} Cargo archives; {len(npms)} shipped npm packages; SBOM components {len(components)}")
