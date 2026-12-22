"""Read back the exact portable ZIP in a fresh directory, independent of its producer."""
import argparse, hashlib, json, os, re, shutil, struct, tempfile, zipfile
from pathlib import Path, PurePosixPath

def need(ok, what):
    if not ok:
        raise ValueError(what)

def digest(path):
    with path.open('rb') as f:
        return hashlib.file_digest(f,'sha256').hexdigest()

def validate(path, expected=None, source=None, commit=None):
    outer=digest(path)
    if expected is not None: need(outer==expected,'unexpected outer SHA256')
    with tempfile.TemporaryDirectory(prefix='dh-readback-') as name, zipfile.ZipFile(path) as z:
        dest=Path(name); seen=set()
        for item in z.infolist():
            parts=item.filename.split('/')
            need(parts[0]=='DesignHarness' and len(parts)>1 and
                 all(p not in ('','.','..') and not re.search(r'[\\/:*?"<>|\x00-\x1f]|[. ]$',p) for p in parts) and
                 (item.external_attr>>16 & 0o170000) in (0,0o100000),'unexpected member: '+item.filename)
            key=item.filename.casefold(); need(key not in seen,'duplicate Windows name'); seen.add(key)
            target=dest.joinpath(*parts);target.parent.mkdir(parents=True,exist_ok=True)
            with z.open(item) as src, target.open('xb') as f: shutil.copyfileobj(src,f)
        base=dest/'DesignHarness'
        inventory={}
        for row in (base/'SHA256SUMS.txt').read_text('utf-8').splitlines():
            sha,rel=row.split('  ',1)
            need(re.fullmatch('[a-f0-9]{64}',sha) and rel not in inventory,'invalid manifest')
            inventory[rel]=sha
        actual={p.relative_to(base).as_posix():digest(p) for p in base.rglob('*') if p.is_file() and p!=base/'SHA256SUMS.txt'}
        need(inventory==actual,'checksum inventory differs from extracted contents')
        def pe(rel):
            with (base/rel).open('rb') as f:
                head=f.read(64);need(head[:2]==b'MZ','MZ expected');f.seek(struct.unpack_from('<I',head,60)[0]);h=f.read(100)
            need(h[:4]==b'PE\x00\x00' and struct.unpack_from('<H',h,4)[0]==0x8664 and
                 struct.unpack_from('<H',h,24)[0]==0x20b and struct.unpack_from('<H',h,22)[0]&0x2002==2,rel+': not native AMD64')
            return struct.unpack_from('<H',h,24+68)[0]
        top='node_modules/@design-harness-local/win32-x64/'
        for n,ss in [('Design Harness.exe',2),(top+'bin/design-harness.exe',3),(top+'bin/node.exe',3)]:
            need(pe(n)==ss,n+': unexpected Windows subsystem')
        for n in ('LICENZE/Node-LICENSE.txt','LEGGIMI-WINDOWS.md','README-WINDOWS.md','design-harness.ico','Avvia - Start.cmd','design-harness.cmd',
                  'Verifica - Check.cmd','Browser di verifica - Checking browser.cmd',
                  'node_modules/@design-harness-local/launcher/launcher.mjs',top+'resources/apps/desktop/launcher.mjs'):
            need(n in actual,'missing '+n)
        sb=json.loads((base/'SBOM.cdx.json').read_text('utf-8'))
        props={p['name']:p['value'] for p in sb['metadata']['component']['properties']}
        need(props.get('design-harness:host-target')=='x86_64-pc-windows-gnu' and
             props.get('design-harness:native-binary-SHA256')==actual[top+'bin/design-harness.exe'],'wrong native target/provenance')
        need(actual['SBOM.cdx.json']==actual[top+'resources/SBOM.cdx.json'],'SBOMs disagree')
        node=next(c for c in sb['components'] if c['bom-ref']=='node-win-x64')
        need(node['hashes'][0]['content']==actual[top+'bin/node.exe'],'wrong embedded node')
        need(props.get('design-harness:gui-launcher-SHA256')==actual['Design Harness.exe'] and
             props.get('design-harness:multi-size-icon-SHA256')==actual['design-harness.ico'],'wrong GUI launcher/icon binding')
        if commit: need(props.get('design-harness:source-commit')==commit,'source pin differs')
        if source:
            notice=(base/'LICENZE/COMPONENTI.txt').read_text('utf-8')
            for n in ('IBM-Plex-OFL.txt','Lora-OFL.txt'): need(n in notice,'font missing from notice index '+n)
            for n in ('mark.svg','index.html','app.js','style.css','parts.js',
                      'fonts/Lora_400Regular.ttf','fonts/IBMPlexSans_400Regular.ttf','fonts/IBMPlexSans_700Bold.ttf',
                      'fonts/IBM-Plex-OFL.txt','fonts/Lora-OFL.txt'):
                need(digest(source/'apps/desktop/public'/n)==actual[top+'resources/apps/desktop/public/'+n],'wrong shell asset '+n)
        return {'outer_sha256':outer,'extracted_members':len(seen),'manifest_entries':len(inventory),
                'unlisted_files_except_manifest':0,'max_path_from_extraction':max(len(k) for k in seen),
                'verified_pe_amd64':3,'compared_to_shell_source':bool(source),'native_windows_evidence':False}

if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('zip',type=Path);p.add_argument('--sha256')
    p.add_argument('--shell-source',type=Path,help='Exact V2 source tree for icon, fonts and main shell bytes.')
    p.add_argument('--source-commit');a=p.parse_args();print(json.dumps(validate(a.zip,a.sha256,a.shell_source,a.source_commit),indent=2))
