#!/usr/bin/env python3
"""Assemble a private offline Windows x64 ZIP from reviewed Windows npm archives and official Node.
No system installation, registry, postinstall scripts, internet, or publishing. Linux-hosted
generation is not a Windows runtime test. Refuses unknown native DLL dependencies.
"""
import argparse, base64, hashlib, io, json, os, re, struct, subprocess, tarfile, zipfile
from pathlib import Path, PurePosixPath
from tempfile import TemporaryDirectory

NODE='26.15.1'
NODE_ZIP_SHA='d2547f11d5f9b9d227c73ae32ce7c47ea9acfdf1fe77421268909c5e0c37de1e'
ROOT=Path(__file__).resolve().parents[1]
APP='node_modules/@design-harness-local/'
PLAT=APP+'win32-x64/'
BIN=PLAT+'bin/'
SYSTEM_DLLS=set('advapi32 bcrypt bcryptprimitives cfgmgr32 combase comctl32 crypt32 dbghelp dnsapi dwmapi gdi32 iphlpapi kernel32 msvcrt netapi32 ntdll ole32 oleaut32 powrprof propsys psapi rpcrt4 secur32 shell32 shlwapi user32 userenv version winmm ws2_32 wsock32 wtsapi32'.split())
def sha(b):return hashlib.sha256(b).hexdigest()
def fail(s):raise ValueError(s)
def need(x,e):
    if not x:fail(e)
def pe(blob):
    need(len(blob)>=64 and blob[:2]==b'MZ','not an MZ executable')
    off=struct.unpack_from('<I',blob,60)[0]
    need(64<=off<=len(blob)-26 and blob[off:off+4]==b'PE\x00\x00','invalid PE signature')
    (arch,n)=struct.unpack_from('<HH',blob,off+4)
    size,flags,magic=struct.unpack_from('<HHH',blob,off+20)
    need(arch==0x8664 and magic==0x20b and flags&0x2002==2 and n>=1 and size>=112 and off+24+size+40*n<=len(blob),'not a PE32+ AMD64 executable')
def windows_member(p):
    parts=p.split('/')
    return all(s not in ('','.','..') and not re.search(r'[\x00-\x1f<>:"\\|?*]|[. ]$',s) and not re.fullmatch(r'(?i:(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³]))(?:\..*)?',s) for s in parts)
def script(flags,ask=False):
    # No user arguments interpolated into cmd. No autorun, elevated processes or changes to the host PATH.
    lines=['@echo off','setlocal DisableDelayedExpansion','cd /d "%~dp0" || exit /b 2',
           'set "BIN=%~dp0'+BIN.replace('/','\\')+'"','set "PATH=%BIN%;%PATH%"']
    if ask:lines+=['echo Scaricare Chromium per le verifiche di Design Harness nella cache utente?','choice /C SN /N /M "S = Si, N = Annulla: "','if not "%errorlevel%"=="1" exit /b 0']
    lines+=['"%BIN%node.exe" "%~dp0'+(APP+'launcher/launcher.mjs').replace('/','\\')+'" '+flags,'set "DH_EXIT=%errorlevel%"']
    if flags=='desktop':lines+=['if not "%DH_EXIT%"=="0" pause']
    else:lines+=['pause']
    lines+=['exit /b %DH_EXIT%']
    return ('\r\n'.join(lines)+'\r\n').encode('ascii')
def main():
    a=argparse.ArgumentParser(description=__doc__);a.add_argument('--kit',type=Path,required=True);a.add_argument('--node-zip',type=Path,required=True);a.add_argument('--mingw-docs',type=Path,required=True);a.add_argument('--objdump',default='objdump');a.add_argument('--bootstrap',type=Path,required=True);a.add_argument('--out',type=Path,required=True);a.add_argument('--source-commit',help='full, independently pinned commit used for packaging');opts=a.parse_args()
    kit=opts.kit;out=opts.out
    need(not out.exists(),'refusing to overwrite an existing ZIP')
    files={};fold=set()
    def put(n,b):
        need(windows_member(n) and n.casefold() not in fold,'invalid/duplicate Windows path: '+n)
        fold.add(n.casefold());files[n]=b
    sums={}
    for l in (kit/'SHA256SUMS').read_text().splitlines():
        h,n=l.split('  ',1);need(re.fullmatch('[a-zA-Z0-9._-]+',n) and n not in sums and sha((kit/n).read_bytes())==h,'invalid kit checksum');sums[n]=h
    archives=[n for n in sums if n.endswith('.tgz')]
    need(len(archives)==2 and sum('win32-x64' in n for n in archives)==1,'expected Windows x64 and launcher TGZ')
    for arc in archives:
        is_native='win32-x64' in arc
        with tarfile.open(kit/arc) as t:
            for m in t:
                need(m.name.startswith('package/'),'foreign package prefix')
                name=m.name[len('package/'):];need(windows_member(name),'bad tar path')
                if m.isdir():continue
                need(m.isfile(),'tar links and special files not allowed')
                put((PLAT if is_native else APP+'launcher/')+name,t.extractfile(m).read())
    meta=json.loads(files[PLAT+'package.json'])
    need(meta['name']=='@design-harness-local/win32-x64' and meta['os']==['win32'] and meta['cpu']==['x64'],'wrong OS/cpu metadata')
    gui=(opts.bootstrap/'Design Harness.exe').read_bytes();pe(gui);put('Design Harness.exe',gui);put('design-harness.ico',(opts.bootstrap/'design-harness.ico').read_bytes())
    prog=files[BIN+'design-harness.exe'];pe(prog)
    with TemporaryDirectory() as td:
        path=Path(td,'design-harness.exe');path.write_bytes(prog)
        hdr=subprocess.check_output([opts.objdump,'-p',str(path)],text=True)
    deps=sorted(set(re.findall(r'DLL Name:\s+([^\s]+)',hdr)));need(deps,'no import directory')
    for dep in deps:
        n=dep.lower();need(n.endswith('.dll') and (n[:-4] in SYSTEM_DLLS or re.fullmatch(r'(?:api|ext)-ms-win-[a-z0-9-]+\.dll',n)),'unexpected DLL (review and provision before packaging): '+dep)
    with opts.node_zip.open('rb') as f:need(hashlib.file_digest(f,'sha256').hexdigest()==NODE_ZIP_SHA,'official Node ZIP hash mismatch')
    with zipfile.ZipFile(opts.node_zip) as nz:
        prefix='node-v'+NODE+'-win-x64/'
        binary=nz.read(prefix+'node.exe');pe(binary); put(BIN+'node.exe',binary);put('LICENZE/Node-LICENSE.txt',nz.read(prefix+'LICENSE'))
    for src,name in [('gcc-mingw-w64-base','MinGW-GCC.txt'),('mingw-w64-common','MinGW-runtime.txt')]:
        notice=(opts.mingw_docs/src/'copyright').read_bytes();need(len(notice)>1000,'missing compiler runtime notices');put('LICENZE/'+name,notice)
    put('Avvia Design Harness.cmd',script('desktop'));put('Verifica componenti.cmd',script('doctor --check-browser --json'));put('Prepara browser di verifica.cmd',script('setup browser --download',True))
    put('LEGGIMI-WINDOWS.md',(ROOT/'packaging/LEGGIMI-WINDOWS.md').read_bytes())
    sbom_name=PLAT+'resources/SBOM.cdx.json';sbom=json.loads(files[sbom_name]);c=sbom['metadata']['component'];prop=lambda k,v:{'name':'design-harness:'+k,'value':str(v)}
    need(next(z['value'] for z in c['properties'] if z['name']=='design-harness:native-binary-SHA256')==sha(prog),'binary does not match packaged SBOM')
    c['properties'] += [prop('native-imported-DLLs',', '.join(deps)),prop('PE-target','AMD64 PE32+'),prop('windows-qualification','Cross-build + static integrity; no native Windows desktop or account certification.')]
    if opts.source_commit:
        need(re.fullmatch(r'[0-9a-f]{40}',opts.source_commit),'expected exact 40-character source commit')
        c['properties'].append(prop('source-commit',opts.source_commit))
    c['properties'] += [prop('gui-launcher-SHA256',sha(gui)),prop('multi-size-icon-SHA256',sha(files['design-harness.ico']))]
    fontroot=PLAT+'resources/apps/desktop/public/fonts/'
    fontnote=b''
    if any(n.startswith(fontroot) for n in files):
        for f,license_name,readable in [('IBMPlexSans_400Regular.ttf','IBM-Plex-OFL.txt','IBM Plex Sans Regular'),
                ('IBMPlexSans_700Bold.ttf','IBM-Plex-OFL.txt','IBM Plex Sans Bold'),('Lora_400Regular.ttf','Lora-OFL.txt','Lora Regular')]:
            need(f'{fontroot}{f}' in files and b'SIL OPEN FONT LICENSE' in files[fontroot+license_name],'missing font or upstream OFL: '+f)
            c['properties'].append(prop('local-font-sha256:'+f,sha(files[fontroot+f])))
            fontnote+=f'{readable}: SIL Open Font License 1.1, original notice in resources/apps/desktop/public/fonts/{license_name}.\n'.encode()
    node=next(x for x in sbom['components'] if x['bom-ref']=='node-external');node.update({'bom-ref':'node-win-x64','version':NODE,'hashes':[{'alg':'SHA-256','content':sha(binary)}],'properties':[prop('distribution','bundled unmodified official node.exe, LICENSE in LICENZE/'),prop('upstream-zip-sha256',NODE_ZIP_SHA)],'externalReferences':[{'type':'distribution','url':'https://nodejs.org/dist/v'+NODE+'/node-v'+NODE+'-win-x64.zip'}]})
    for dep in sbom['dependencies']:
        if dep['ref']=='node-external':dep['ref']='node-win-x64'
        dep['dependsOn']=['node-win-x64' if x=='node-external' else x for x in dep['dependsOn']]
    npm=next(x for x in sbom['components'] if x['bom-ref']=='npm-installer-external');npm.update({'scope':'excluded','properties':[prop('distribution','package assembly tool only; not shipped or required to launch')]})
    files[sbom_name]=(json.dumps(sbom,ensure_ascii=False,indent=2)+'\n').encode();put('SBOM.cdx.json',files[sbom_name])
    notices=PLAT+'resources/THIRD-PARTY-NOTICES.txt';files[notices]=files[notices].replace(b'model, Node runtime or Chromium binary',b'model or Chromium binary')+b'\nOfficial Node.js Windows binary is bundled unchanged; see LICENZE/Node-LICENSE.txt. Compiler and MinGW runtime notices are also in LICENZE/.\n'+fontnote;put('LICENZE/COMPONENTI.txt',files[notices])
    # Full content inventory for separate verification; the inventory does not include its own digest.
    put('SHA256SUMS.txt',(''.join(sha(b)+'  '+n+'\n' for n,b in sorted(files.items()))).encode())
    with zipfile.ZipFile(out,'x') as z:
        for n,b in sorted(files.items()):
            i=zipfile.ZipInfo('DesignHarness/'+n,(2026,1,1,0,0,0));i.compress_type=zipfile.ZIP_DEFLATED;i.external_attr=0o100644<<16;z.writestr(i,b,compresslevel=5)
    with zipfile.ZipFile(out) as z:
        need(len(z.infolist())==len(files),'wrong number of members')
        for n,b in files.items():need(sha(z.read('DesignHarness/'+n))==sha(b),'ZIP readback mismatch '+n)
    print(json.dumps({'members':len(files),'bytes':out.stat().st_size,'sha256':hashlib.file_digest(out.open('rb'),'sha256').hexdigest(),'launcher_sha256':sha(gui),'pe_sha256':sha(prog),'node_sha256':sha(binary),'node_zip_sha256':NODE_ZIP_SHA,'sbom_sha256':sha(files[sbom_name]),'imports':deps,'max_relative_path':max(len('DesignHarness/'+n) for n in files),'source_commit':opts.source_commit,'runtime_validation':'unverified on native Windows'},indent=2))
if __name__=='__main__':main()
