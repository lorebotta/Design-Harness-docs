import assert from 'node:assert/strict';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readdirSync, realpathSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
import { crc32, deflateSync } from 'node:zlib';

function setup(t) {
  const dir = realpathSync.native(mkdtempSync(join(tmpdir(), 'harness-studio-')));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const root = join(dir, 'cliente è');
  mkdirSync(root);
  const env = { ...process.env, DESIGN_HARNESS_LANG: undefined, DESIGN_HARNESS_HOME: join(dir, 'privato') };
  const exec = (args, input, status = 0) => {
    const p = spawnSync(process.env.DESIGN_HARNESS_BIN, args, { input, env, encoding:'utf8',
      timeout:60000, maxBuffer: 24 << 20 });
    assert.ifError(p.error);
    assert.equal(p.status, status, p.stderr + p.stdout);
    return JSON.parse(p.stdout);
  };
  const rpc = (op, input, reason) => {
    const res = exec(['ui'], JSON.stringify({v:1,id:'prova',op,input}));
    if (reason) { assert.equal(res.error?.code, reason, JSON.stringify(res)); return; }
    assert.equal(res.ok, true, JSON.stringify(res.error));
    return res.output;
  };
  const p = rpc('project.create', {path:root,name:'Laboratorio'});
  const ids = rpc('session.create',{...p,title:'Prima serie'});
  const studio = (command, err) => rpc('studio', {...ids,command}, err);
  return {dir,root,exec,rpc,ids,studio,env};
}

test('Una richiesta apre un lavoro persistente senza toccare i file e i vecchi comandi non partono', t=>{
  const {root,exec,rpc,ids,studio} = setup(t);
  const brief = 'Scegli una stampa per una mostra con i suoi margini originali.';
  const opened = rpc('message.send',{...ids,text:brief});
  assert.equal(opened.state, 'research');
  const current = studio({action:'get'});
  assert.equal(current.brief,brief);
  assert.equal(current.view,'gallery');
  assert.equal(current.mode,'create');
  assert.equal(current.revision,1);
  assert.equal(current.chosen,null);
  assert.deepEqual(current.boards,[]);
  assert.deepEqual(readdirSync(root),[]);
  rpc('message.send',{...ids,text:'Nuova richiesta'},'STUDIO_ALREADY_OPEN');
  studio({action:'explore',revision:1,engine:'qwen3_vl'},'unknown');
  assert.match(exec(['create','--text',brief,'--project',root,'--json'],undefined,2).error,/USE_SITE/);
  assert.deepEqual(studio({action:'get'}).explorations,[]);
  assert.deepEqual(readdirSync(root),[]);
});

function bitmap(color, w=360, h=480){
  const u32 = a=>{const b=Buffer.alloc(4); b.writeUInt32BE(a); return b};
  function chunk(name,...data){
    const block=Buffer.concat([Buffer.from(name),...data]);
    return Buffer.concat([u32(block.length-4),block,u32(crc32(block))]);
  }
  const row=Buffer.alloc(w*3+1,color);
  row[0]=0;
  row[5]=128;
  return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),
    chunk('IHDR',u32(w),u32(h),Buffer.from([8,2,0,0,0])),
    chunk('IDAT',deflateSync(Buffer.concat(Array(h).fill(row)))),chunk('IEND')]);
}
const sha=b=>createHash('sha256').update(b).digest('hex');
function source(dir, id, color, role='inspiration'){
  const file=join(dir,id+'.png');
  const bytes=bitmap(color);
  writeFileSync(file,bytes);
  return {action:'import',file,source:{id,image_id:id+'.png',role,origin:'Disegno in proprio',
    sha256:sha(bytes),permissions:{local:true,vision:true,index:true,external:false},
    task:'scegliere formato',relation:'bordo intero',criterion:'Conservare il rapporto con i margini',
    limits:'Non riutilizzare i colori'}};
}

test('Brief con sito, la verifica precede la regia senza consenso implicito', t=>{
  const {rpc,ids,studio}=setup(t);
  const input={...ids,text:'Redesign di prova',public_page:'https://127.0.0.1/',required_materials:['logo','photo']};
  rpc('message.send',{...ids,text:'Nessuna pagina',explore_site:true},'PUBLIC_PAGE_REQUIRED');
  rpc('message.send',{...input,explore_site:'true'},'PUBLIC_PAGE_REQUIRED');
  rpc('message.send',input,'RESEARCH_OFFLINE');
  rpc('settings.update',{project_id:ids.project_id,offline:false,online_research:true});
  rpc('message.send',input,'PUBLIC_PAGE_REQUIRED');
  studio({action:'get'},'STUDIO_NOT_OPEN');
  rpc('message.send',{...ids,text:'Solo riferimento https://127.0.0.1/'});
  assert.deepEqual(studio({action:'get'}).surveys,[]);
  rpc('message.send',input,'STUDIO_ALREADY_OPEN');
  const request={revision:1,report:'1'.repeat(64),page:'https://example.org/',url:'https://example.org/p.png',confirm:true};
  studio({action:'inspect_material',...request},'UNKNOWN_MATERIAL');
  studio({action:'accept_material',...request,sha256:'2'.repeat(64),material:{id:'prova',kind:'photo',
    identification:'Spazio reale',license:'Concessione',modify:false}},'UNKNOWN_MATERIAL');
});

test('Dall’anteprima alla biblioteca, solo i byte approvati e lo stesso rapporto', t=>{
  const {dir,rpc,ids,studio,env}=setup(t);
  const page='https://studio.example.org/',url=page+'identita.png',report=sha('pagina');
  const root=join(dir,'fixture');
  mkdirSync(join(root,'knowledge'),{recursive:true});
  writeFileSync(join(root,'knowledge','manifest.json'),'{}');
  const worker=join(root,'apps','desktop');
  mkdirSync(join(worker,'node_modules','parse5'),{recursive:true});
  const bytes=bitmap(11);
  const replaceImage=data=>writeFileSync(join(worker,'research.mjs'),`
    let input='';
    for await(const part of process.stdin)input+=part;
    const req=JSON.parse(input);
    if(Object.keys(req).sort().join()!=='image,url'||req.url!==(req.image?'${url}':'${page}')) process.exit(1);
    process.stdout.write(req.image?Buffer.from('${data.toString('base64')}','base64'):
      JSON.stringify({page:'${page}',sha256:'${report}',items:[{kind:'logo',url:'${url}',via:'img'}]}));
  `);
  replaceImage(bytes);
  env.DESIGN_HARNESS_RESOURCES=root;
  rpc('settings.update',{project_id:ids.project_id,offline:false,online_research:true});
  const doc=rpc('message.send',{...ids,text:'PRIVATE-MARKER',public_page:page,required_materials:['logo']});
  const q={revision:doc.revision,page,report,url,confirm:true};
  studio({action:'inspect_material',...q,url:page+'altro.png'},'UNKNOWN_MATERIAL');
  const preview=studio({action:'inspect_material',...q});
  assert.equal(sha(bytes),preview.sha256);
  assert.deepEqual(Buffer.from(preview.png,'base64'),bytes);
  const material={id:'logo',kind:'logo',identification:'Insegna della sala',license:'Concessione interna',modify:false};
  const accept={action:'accept_material',...q,sha256:preview.sha256,material};
  studio({...accept,material:{...material,modify:true}},'INVALID_MATERIAL');
  studio({...accept,material:{...material,kind:'photo',modify:true}},'INVALID_MATERIAL');
  replaceImage(bitmap(17));
  studio(accept,'MATERIAL_CHANGED');
  assert.equal(studio({action:'get'}).library_revision,0);
  replaceImage(bytes);
  const saved=studio(accept);
  assert.equal(saved.library_revision,1);
  const imported=rpc('library',{project_id:ids.project_id,command:{action:'list'}}).sources.find(r=>r.id==='logo');
  assert.equal(imported.material.report_sha256,report);
  assert.equal(imported.origin,page);
  assert.equal(imported.material.metadata_url,url);
  assert.equal(imported.permissions.external,false);
  assert.equal(imported.material.distribute,false);
});

test('Ricerca del luogo su richiesta, consenso revocabile e nessuna coda', t=>{
  const {rpc, ids, studio} = setup(t);
  const brief = 'Testo privato con https://example.invalid/ignorato';
  const opened = rpc('message.send',{...ids,text:brief});
  const cmd = {action:'survey',page:'https://127.0.0.1/',confirm:true,revision:opened.revision};
  studio(cmd,'RESEARCH_OFFLINE');
  const change = enabled => rpc('settings.update',{project_id:ids.project_id,offline:!enabled,online_research:enabled});
  change(true);
  studio({...cmd,confirm:false},'RESEARCH_CONFIRM_REQUIRED');
  studio({...cmd,revision:0},'STALE_STUDIO');
  studio(cmd,'PUBLIC_PAGE_REQUIRED');
  change(false);
  studio(cmd,'RESEARCH_OFFLINE');
  change(true);
  const current=studio({action:'get'});
  assert.equal(current.revision,1);
  assert.deepEqual(current.surveys,[]);
  assert.deepEqual(current.studies,[]);
});

test('Biblioteca consultabile, con permessi controllati anche al recupero',t=>{
  const {rpc,dir,ids}=setup(t);
  const library=(command,reason)=>rpc('library',{project_id:ids.project_id,command},reason);
  const item=source(dir,'carta',71);
  library(item);
  const priv=source(dir,'non-indicizzato',97);
  priv.source.permissions.index=false;
  library(priv);
  assert.equal(library({action:'list'}).sources.filter(x=>!x.id.startsWith('open-')).length,2);
  assert.equal(sha(Buffer.from(library({action:'picture',id:'carta'}).png,'base64')),item.source.sha256);
  const methods=library({action:'methods'}).methods.map(m=>m.id);
  assert.ok(methods.includes('apple-emilkowalski-motion') && methods.includes('apple-dickwu-platform'));
  const query={task:'scegliere formato'};
  assert.ok(library({action:'search',query}).matches.some(m=>m.id==='carta'));
  library(source(dir,'controllo',71,'holdout'));
  assert.deepEqual(library({action:'list'}).sources.filter(x=>!x.id.startsWith('open-')).map(v=>v.id),['non-indicizzato']);
  library({action:'picture',id:'carta'},'UNKNOWN_SOURCE');
});

test('Il catalogo installato fornisce immagini vere, distinguibili e consultabili senza rete',t=>{
  const {rpc,ids}=setup(t);
  const library=command=>rpc('library',{project_id:ids.project_id,command});
  const list=library({action:'list'}).sources.filter(item=>item.id.startsWith('open-'));
  assert.ok(list.length>=10);
  const timers=library({action:'search',query:{behavior:'incrementare e diminuire ore minuti e secondi'}});
  assert.equal(timers.matches[0].id,'open-gnome-clocks');
  assert.equal(new Set(list.map(r=>r.sha256)).size,list.length);
  for(const item of list){
    assert.ok(item.title && item.author && item.year && item.license);
    const image=library({action:'picture',id:item.id});
    const b=Buffer.from(image.png,'base64');
    assert.equal(sha(b),item.sha256);
    assert.equal(b.toString('hex',0,8),'89504e470d0a1a0a');
    assert.ok(b.readUInt32BE(16)>=500);
  }
  const query={task:'Consultare il menu di un ristorante e confrontare portate e prezzi'};
  const matches=library({action:'search',query}).matches;
  assert.equal(matches[0].id,'open-cma-2016-149');
});

test('La lingua scelta vale per finestra e terminale, e resta', t => {
  const {rpc,env,dir}=setup(t);
  const say=(args,more={})=>spawnSync(process.env.DESIGN_HARNESS_BIN,args,{env:{...env,...more},cwd:dir,encoding:'utf8',timeout:60000});
  rpc('language.set',{language:'fr'},'INVALID_LANGUAGE');
  for(const [language,help,error] of [['en',/looks at the site and prepares three proposals/,/^Error: REQUEST_REQUIRED: say what you want/],['it',/guarda il sito e prepara tre proposte/,/^Errore: REQUEST_REQUIRED: scrivi cosa vuoi/]]){
    rpc('language.set',{language});
    assert.equal(rpc('workspace.get',{}).language,language);
    assert.match(say(['help']).stdout,help);
    assert.match(say(['site','--url','example.com']).stderr,error);
  }
  // The variable wins over what was saved.
  assert.match(say(['help'],{DESIGN_HARNESS_LANG:'en'}).stdout,/looks at the site/);
});
