import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readdirSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
import { crc32, deflateSync } from 'node:zlib';

function setup(t) {
  const dir = mkdtempSync(join(tmpdir(), 'harness-studio-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const root = join(dir, 'cliente è');
  mkdirSync(root);
  const env = { ...process.env, DESIGN_HARNESS_HOME: join(dir, 'privato') };
  const exec = (args, input) => {
    const p = spawnSync(process.env.DESIGN_HARNESS_BIN, args, { input, env, encoding:'utf8',
      timeout:env.DESIGN_HARNESS_CPU_TRIAL==='qwen3_vl'?960000:150000, maxBuffer: 24 << 20 });
    assert.ifError(p.error);
    assert.ok([0,3].includes(p.status), p.stderr + p.stdout);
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

test('I due ingressi di creazione aprono una ricerca persistente senza produrre frontend', t=>{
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
  const first = exec(['create','--text',brief,'--project',root,'--json']);
  assert.equal(first.state,'research');
  assert.equal(first.project_id,ids.project_id);
  assert.notEqual(first.session_id,ids.session_id);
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

if(process.env.DESIGN_HARNESS_CPU_TRIAL==='qwen3_vl') test('Prova CPU esplicita, dai materiali obbligatori alla composizione',t=>{
  const {dir,rpc,ids,studio}=setup(t);
  const required_materials=['logo','photo'];
  const doc=rpc('message.send',{...ids,text:'Mostra di stampe «Carta e inchiostro», domenica alle 17. Scegli una stampa e guarda il formato. Usa il marchio e la fotografia allegati. Sono due campioni sintetici per verificare il flusso.',required_materials});
  for(const [i,kind] of required_materials.entries()){
    const item=source(dir,kind,30+i*140,'asset');
    item.source.criterion='Campione sintetico '+kind;
    item.source.material={kind,identification:'Campione di prova '+kind,license:'Materiale di test',
      metadata_url:'https://example.org/'+kind,modify:false,website:true,distribute:false};
    rpc('library',{project_id:ids.project_id,command:item});
  }
  const config={action:'explore',engine:'qwen3_vl',max_studies:1,max_new_tokens:1536,max_seconds:900};
  let result=studio({...config,revision:doc.revision,max_calls:2});
  const first=result.explorations[0];
  if(first.status==='open'&&first.receipts.at(-1)?.diagnosis){
    t.diagnostic(JSON.stringify({initial:first.reason,diagnosis:first.receipts.at(-1).diagnosis}));
    result=studio({...config,revision:result.revision,study_id:result.studies[0].id,max_calls:1});
  }
  const run=result.explorations.at(-1);
  if(first!==run)t.diagnostic(JSON.stringify({firstSeconds:first.elapsed_seconds}));
  t.diagnostic(JSON.stringify(run));
  assert.equal(result.chosen,null);
  assert.deepEqual(result.versions,[]);
  assert.equal(run.status,'completed',run.reason);
  assert.equal(first.receipts.length,2);
  assert.equal(first.receipts[0].role,'director');
  assert.equal(run.receipts.at(-1).role,'author');
  assert.equal(run.receipts.at(-1).images,result.studies[0].sources.length);
  for(const kind of required_materials)assert.ok(result.studies[0].sources.some(s=>s.material?.kind===kind));
  assert.equal(result.boards.length,1);
  assert.equal(studio({action:'get'}).boards[0].id,result.boards[0].id);
  if(process.env.DESIGN_HARNESS_UI_EVIDENCE){
    const image=studio({action:'picture',id:result.boards[0].id,frame:'desktop'});
    writeFileSync(join(process.env.DESIGN_HARNESS_UI_EVIDENCE,'model-board.png'),Buffer.from(image.png,'base64'),{flag:'wx'});
  }
  if(process.env.DESIGN_HARNESS_CPU_FRAME==='mobile'){
    const board=result.boards[0];
    const extended=studio({...config,revision:result.revision,max_studies:0,max_calls:1,max_seconds:600,
      extend:{id:board.id,frame:'mobile'}});
    const last=extended.explorations.at(-1);
    t.diagnostic(JSON.stringify(last));
    assert.deepEqual(extended.boards[0].frames.desktop,board.frames.desktop);
    assert.equal(extended.chosen,null);
    assert.deepEqual(extended.versions,[]);
    assert.equal(last.receipts[0].attachments[0],board.frames.desktop.sha256);
    assert.equal(last.status,'completed',last.reason);
    const frame=studio({action:'picture',id:board.id,frame:'mobile'});
    assert.equal(frame.width,390);
    if(process.env.DESIGN_HARNESS_UI_EVIDENCE)
      writeFileSync(join(process.env.DESIGN_HARNESS_UI_EVIDENCE,'model-mobile.png'),Buffer.from(frame.png,'base64'),{flag:'wx'});
  }
});

const publicPage=process.env.DESIGN_HARNESS_PUBLIC_TEST_PAGE;
if(publicPage) test('Prova pubblica esplicita, dal brief della CLI alle fonti della regia', t=>{
  const {root,exec,rpc}=setup(t);
  const site=process.env.DESIGN_HARNESS_TEST_SCOPE==='same-origin';
  const doc=exec(['redesign','--project',root,'--text','Studia lo spazio e il suo marchio.',
    '--public-page',publicPage,'--online-research',...site?['--explore-site']:[],'--require-logo','--require-photo','--json']);
  const {project_id,session_id}=doc;
  const studio=(command,error)=>rpc('studio',{project_id,session_id,command},error);
  assert.equal(doc.state,'research',JSON.stringify(doc).slice(0,200));
  assert.ok(doc.surveys.length>=1&&doc.surveys.length<=(site?4:1));
  assert.ok(doc.surveys.every(r=>new URL(r.page).origin===new URL(publicPage).origin));
  const report=doc.surveys[0];
  assert.equal(report.page,new URL(publicPage).href);
  assert.match(report.sha256,/^[a-f0-9]{64}$/);
  const packet=external=>studio({action:'commission',scope:{external,max_studies:2}});
  const local=packet(false);
  assert.ok(local.unverified_sources.logo>0);
  assert.deepEqual(local.missing_materials,['logo','photo']);
  assert.equal(packet(true).unverified_sources,undefined);
  assert.ok(!JSON.stringify(local).includes(new URL(publicPage).hostname));
  const candidate=report.items.find(r=>r.kind==='logo' && new URL(r.url).origin===new URL(publicPage).origin
    && /\.(?:png|webp|jpe?g)$/i.test(new URL(r.url).pathname) && r.via!=='schema')
    ?? report.items.find(r=>r.kind==='logo' && new URL(r.url).origin===new URL(publicPage).origin &&
      /\.(?:png|webp|jpe?g)$/i.test(new URL(r.url).pathname));
  const proof={page:report.page,html:report.sha256,leads:local.unverified_sources,missing:local.missing_materials};
  if(site)proof.pages=doc.surveys.map(r=>({page:r.page,total:r.items.length,unavailable:r.unavailable||[]}));
  if(process.env.DESIGN_HARNESS_TEST_LOGO==='same-origin'){
    assert.ok(candidate);
    const request={action:'inspect_material',revision:doc.revision,page:report.page,report:report.sha256,url:candidate.url,confirm:true};
    studio({...request,confirm:false},'RESEARCH_CONFIRM_REQUIRED');
    const {sha256,width,height,png}=studio(request);
    assert.ok(width>0&&height>0&&Buffer.from(png,'base64').subarray(1,4).toString()==='PNG');
    proof.preview={width,height,sha256};
    const photo=process.env.DESIGN_HARNESS_TEST_PHOTO;
    if(photo){
      const origin=photo==='same-origin'?new URL(publicPage).origin:new URL(photo).origin;
      const item=report.items.find(r=>['photo','unverified'].includes(r.kind)
        && new URL(r.url).origin===origin && /\.(?:png|webp|jpe?g)$/i.test(new URL(r.url).pathname));
      assert.ok(item);
      const image=studio({...request,url:item.url});
      assert.ok(image.width>0&&image.height>0&&image.sha256!==sha256);
      assert.equal(Buffer.from(image.png,'base64').subarray(1,4).toString(),'PNG');
      proof.photoCandidate={origin,kind:item.kind,width:image.width,height:image.height,sha256:image.sha256};
      assert.equal(studio({action:'get'}).library_revision,0);
    }
    rpc('settings.update',{project_id,offline:true,online_research:false});
    studio(request,'RESEARCH_OFFLINE');
  }
  assert.deepEqual(studio({action:'get'}).surveys,doc.surveys);
  assert.equal(studio({action:'get'}).boards.length,0);
  assert.deepEqual(readdirSync(root),[]);
  t.diagnostic(JSON.stringify(proof));
});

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
  const session=studio({action:'research',revision:saved.revision,question:'Identità?',query:{task:'segno'},source_ids:[]});
  const context={action:'context',id:session.studies[0].id};
  studio({...context,external:true},'REFERENCE_NO_LONGER_ELIGIBLE');
  const local=studio(context);
  assert.equal(local.attachments[0].sha256,sha(bytes));
  assert.equal(JSON.stringify(local).includes('Concessione interna'),false);
});

test('La regia locale si ferma prima dei modelli quando mancano foto obbligatorie', t=>{
  const {rpc,ids,studio}=setup(t);
  rpc('message.send',{...ids,text:'Spazio reale',required_materials:['photo']});
  const request={action:'explore',revision:1,max_studies:2,max_calls:3,max_seconds:180,max_new_tokens:256};
  studio({...request,revision:0},'STALE_STUDIO');
  studio({...request,max_calls:1},'STUDY_BUDGET');
  studio({...request,max_seconds:901},'STUDY_BUDGET');
  studio({...request,engine:'qwen3_vl',max_new_tokens:2049},'STUDY_BUDGET');
  studio({...request,engine:'qwen3_vl',max_new_tokens:1536},'MATERIAL_REQUIRED');
  studio({...request,engine:'codex_sol'},'CODEX_TRIAL_ONLY');
  studio(request,'MATERIAL_REQUIRED');
  assert.deepEqual(studio({action:'get'}).explorations,[]);
});

test('La ripresa prende solo uno studio esistente, non una tavola o un payload dal chiamante',t=>{
  const {rpc,ids,studio}=setup(t);
  rpc('message.send',{...ids,text:'Una prova di ripresa'});
  const request={action:'explore',revision:1,study_id:'missing',engine:'qwen3_vl',max_studies:1,max_calls:1,max_new_tokens:900,max_seconds:100};
  studio({...request,max_calls:2},'STUDY_BUDGET');
  studio(request,'UNKNOWN_STUDY');
  assert.deepEqual(studio({action:'get'}).explorations,[]);
});

test('La regia recupera gli originali richiesti e la tavola non può ometterli', t=>{
  const {dir,rpc,ids,studio}=setup(t);
  const required_materials=['logo','photo'];
  rpc('message.send',{...ids,text:'Un luogo reale',required_materials});
  const command={action:'research',question:'Identità?',revision:1,query:{task:'estraneo'},source_ids:[]};
  const director=external=>studio({action:'commission',scope:{external,max_studies:1}});
  assert.deepEqual(director(false).missing_materials,required_materials);
  const missing=()=>rpc('workspace.get',ids).studio.missing_materials;
  assert.deepEqual(missing(),required_materials);
  studio(command,'MATERIAL_REQUIRED');
  for(const [i,kind] of required_materials.entries()){
    const request=source(dir,kind,11+i,'asset');
    request.source.material={kind,identification:'Confronto con il luogo',license:'Concessione',
      metadata_url:'https://example.org/'+kind,modify:false,website:true,distribute:false};
    rpc('library',{project_id:ids.project_id,command:request});
    assert.deepEqual(missing(),required_materials.slice(i+1));
  }
  assert.deepEqual(director(false).missing_materials,[]);
  assert.deepEqual(director(true).missing_materials,required_materials);
  studio({...command,text_only:true},'MATERIAL_REQUIRED');
  const doc=studio(command);
  const ctx=studio({action:'context',id:doc.studies[0].id});
  assert.deepEqual(ctx.required_materials,required_materials);
  assert.deepEqual(ctx.attachments.map(x=>x.id),required_materials);
  const board=compose(doc,0,'#812321');
  board.observations=required_materials.map(id=>({id,detail:'Segno',decision:'Intero'}));
  studio(board,'MATERIAL_MUST_BE_USED');
  for(const [i,id] of required_materials.entries())board.layout.layers.push({
    type:'image',file:id+'.png',fit:'contain',x:10+i*200,y:15,width:180,height:240
  });
  const hidden=structuredClone(board);
  hidden.layout.layers.push({type:'rect',x:0,y:0,width:195,height:290,fill:'#fffcee'});
  studio(hidden,'MATERIAL_NOT_VISIBLE');
  hidden.layout.layers.at(-1).height=25;
  studio(hidden,'MATERIAL_MUST_BE_WHOLE');
  const submitted=studio(board);
  assert.equal(submitted.boards.length,1);
  assert.equal(submitted.versions.length,0);
  studio({action:'extend',revision:submitted.revision,id:submitted.boards[0].id,frame:'mobile',
    layout:layout('#fffcee',390,600)},'MATERIAL_MUST_BE_USED');
  studio({action:'extend',revision:submitted.revision,id:submitted.boards[0].id,frame:'mobile',
    layout:{...hidden.layout,width:390,height:600}},'MATERIAL_MUST_BE_WHOLE');
  const rejected=studio({action:'reject_all',revision:submitted.revision,reason:'Troppo simile ad altri prodotti.'});
  assert.deepEqual(rejected.required_materials,required_materials);
  assert.equal(rejected.versions.length,0);
});

test('Ricerca del luogo su richiesta, consenso revocabile e nessuna coda', t=>{
  const {root, exec, rpc, ids, studio} = setup(t);
  const brief = 'Testo privato con https://example.invalid/ignorato';
  const opened = rpc('message.send',{...ids,text:brief});
  const cmd = {action:'survey',page:'https://127.0.0.1/',confirm:true,revision:opened.revision};
  studio(cmd,'RESEARCH_OFFLINE');
  const change = enabled => rpc('settings.update',{project_id:ids.project_id,offline:!enabled,online_research:enabled});
  change(true);
  studio({...cmd,confirm:false},'RESEARCH_CONFIRM_REQUIRED');
  studio({...cmd,revision:0},'STALE_STUDIO');
  studio(cmd,'PUBLIC_PAGE_REQUIRED');
  for(const flag of ['--offline','--no-network']){
    const other=exec(['create','--text',brief,'--project',root,flag,'--json']);
    rpc('studio',{...ids,session_id:other.session_id,command:cmd},'RESEARCH_OFFLINE');
  }
  change(false);
  studio(cmd,'RESEARCH_OFFLINE');
  change(true);
  const current=studio({action:'get'});
  assert.equal(current.revision,1);
  assert.deepEqual(current.surveys,[]);
  assert.deepEqual(current.studies,[]);
});

test('Marchio e foto protetta prima degli esempi, sempre interi in tavola', t=>{
  const {dir,rpc,ids,studio}=setup(t);
  const library=command=>rpc('library',{project_id:ids.project_id,command});
  const mark=source(dir,'marchio',7,'asset');
  const photo=source(dir,'veduta',8,'asset');
  const material={kind:'logo',identification:'Insegna locale',license:'Concessione privata',
    metadata_url:'https://example.invalid/brand',modify:false,website:true,distribute:false};
  mark.source.material=material;
  photo.source.material={...material,kind:'photo'};
  library(source(dir,'aa',9));
  library(mark);
  library(photo);
  const query={task:'scegliere formato'};
  assert.deepEqual(library({action:'search',query}).matches.slice(0,2).map(m=>m.id),['marchio','veduta']);
  rpc('message.send',{...ids,text:'Scelta del formato esposto.'});
  const packet = studio({action:'commission',scope:{external:false,max_studies:1}});
  assert.equal(packet.references[0].material.kind,'logo');
  assert.equal(JSON.stringify(packet).includes('Concessione privata'),false);
  const outside=studio({action:'commission',scope:{external:true,max_studies:1}});
  assert.ok(!outside.references.some(r=>r.id==='marchio'));
  const doc=studio({action:'research',revision:1,question:'Forma?',query});
  const proof=layer=>({action:'proof',study_id:doc.studies[0].id,
    layout:{width:400,height:300,layers:[{type:'image',x:0,y:0,width:400,height:300,...layer}]}});
  for(const file of ['marchio.png','veduta.png']){
    studio(proof({file}),'MATERIAL_MUST_BE_WHOLE');
    studio(proof({file,fit:'contain',x:-100}),'MATERIAL_MUST_BE_WHOLE');
    assert.ok(studio(proof({file,fit:'contain'})).png);
    const masked=proof({file,fit:'contain'});
    const overlay={type:'rect',x:120,y:20,width:45,height:10,fill:'#fffcee'};
    masked.layout.layers.push(overlay);
    studio(masked,'MATERIAL_MUST_BE_WHOLE');
    overlay.x=0; // letterboxing on the left, no part of the actual image is obscured
    assert.ok(studio(masked).png);
    overlay.x=120;
    overlay.fill='#fffcee00';
    assert.ok(studio(masked).png);
  }
});

test('Ricerca per progetto, contesti distinti e pixel verificabili, senza invii', t=>{
  const {dir,rpc,ids,studio}=setup(t);
  const library=(command,reason)=>rpc('library',{project_id:ids.project_id,command},reason);
  const original=source(dir,'stampa',8);
  const fake=source(dir,'falso',10);
  writeFileSync(fake.file,'<html></html>');
  library(fake,'SOURCE_CHANGED');
  fake.source.sha256=sha(readFileSync(fake.file));
  library(fake,'INVALID_VISUAL_CAPTURE');
  const intro=library(original);
  assert.equal(intro.width,360);
  assert.equal(intro.height,480);
  library(original,'DUPLICATE_SOURCE');
  library(source(dir,'solo-giudizio',42,'holdout'));
  const other=rpc('project.create',{name:'Altro'});
  assert.deepEqual(rpc('library',{...other,command:{action:'list'}}).sources.filter(x=>!x.id.startsWith('open-')),[]);
  const query={relation:'bordo intero'};
  assert.deepEqual(library({action:'search',query}).matches.map(m=>m.id),['stampa']);
  assert.deepEqual(library({action:'search',query,external:true}).matches,[]);
  const input={...ids,text:'Confrontare le dimensioni reali della stampa con il foglio.'};
  rpc('message.send',input);
  const study={action:'research',revision:1,question:'Come fa il margine a spiegare il formato?',query};
  const started=studio(study);
  assert.equal(started.studies.length,1);
  const id=started.studies[0].id;
  studio(study,'STALE_STUDIO');
  const request=studio({action:'context',id});
  assert.equal(request.attachments.length,1);
  assert.equal(request.attachments[0].role,'inspiration');
  assert.equal(sha(Buffer.from(request.attachments[0].png,'base64')),original.source.sha256);
  assert.equal(request.delivery,'prepared_local');
  assert.doesNotMatch(JSON.stringify(request),/solo-giudizio|Disegno in proprio/);
  const next=studio({action:'research',revision:2,question:'Come reagisce durante lo zoom?',query:{behavior:'zoom'}});
  const isolated=studio({action:'context',id:next.studies[1].id});
  assert.equal(isolated.attachments.length,0);
  assert.doesNotMatch(JSON.stringify(isolated),/spiegare il formato|Conservare il rapporto/);
  library(source(dir,'duplicato',8,'holdout'));
  studio({action:'context',id},'REFERENCE_NO_LONGER_ELIGIBLE');
});

function research(context) {
  const {rpc,ids,studio}=context;
  rpc('message.send',{...ids,text:'Studiare il foglio e i suoi margini. Cambiare il formato e conservare la scelta.'});
  const first=studio({action:'research',revision:1,question:'Come dare scala alla stampa?',query:{task:'scegliere formato'}});
  return studio({action:'research',revision:first.revision,question:'Quanto bordo rimane?',query:{relation:'bordo intero'}});
}
function layout(fill,width=1024,height=680){
  return {width,height,layers:[
    {type:'rect',x:0,y:0,width,height,fill},
    {type:'path',d:'M24 24 L96 72 L160 20 Z',fill:'#ffffaa'}
  ]};
}
function compose(doc,index,fill){
  return {action:'compose',revision:doc.revision,study_id:doc.studies[index].id,
    title:index?'Bordo':'Scala',concept:index?'Misurare il foglio dal vuoto':'Mettere in rapporto persona e foglio',
    preserve:'Relazione con il supporto',behavior:'Scegli il formato di stampa',observations:[],layout:layout(fill)};
}
function finalists(context) {
  const {studio}=context;
  const doc=research(context);
  const a=studio(compose(doc,0,'#812321'));
  const original=a.boards[0].id;
  studio(compose(a,1,'#812321'),'DUPLICATE_BOARD');
  const second=compose(a,1,'#123456');
  studio(second,'COLOR_VARIANT_ONLY');
  second.layout.layers[1].d='M120 32 L240 220 L640 32 L940 420 Z';
  second.layout.layers.push({type:'rect',x:120,y:390,width:630,height:48,fill:'#e5cc7c'});
  let current=studio(second);
  studio({action:'choose',revision:current.revision,id:original},'FINALIST_INCOMPLETE');
  for(const [frame,design] of [['mobile',layout('#b8cd33',390,844)],['interior',layout('#115511')],['interaction',layout('#888888')]]){
    current=studio({action:'extend',revision:current.revision,id:original,frame,layout:design});
  }
  return current;
}
test('Tavole private, preferiti, scelta unica e passaggio del solo concept scelto', t=>{
  const ctx=setup(t);
  const {studio,root}=ctx;
  let doc=finalists(ctx);
  const [a,b]=doc.boards;
  assert.equal(doc.state,'gallery');
  const extension={action:'explore',revision:doc.revision,engine:'qwen3_vl',max_calls:1,max_studies:0,max_new_tokens:800,max_seconds:360};
  studio({...extension,extend:{id:a.id,frame:'mobile'}},'FRAME_ALREADY_EXISTS');
  studio({...extension,extend:{id:b.id,frame:'desktop'}},'UNKNOWN_FRAME');
  studio({...extension,extend:{id:b.id,frame:'mobile'},review:[b.id,a.id]},'STUDY_BUDGET');
  assert.deepEqual(studio({action:'get'}).explorations,[]);
  studio({action:'handoff'},'CHOICE_REQUIRED');
  assert.deepEqual(readdirSync(root),[]);
  doc=studio({action:'favorite',id:b.id,revision:doc.revision,value:true});
  doc=studio({action:'note',id:a.id,frame:'mobile',text:'Conservare il rapporto',revision:doc.revision});
  assert.equal(doc.boards[1].favorite,true);
  assert.equal(doc.chosen,null);
  assert.equal(studio({action:'get'}).boards[0].notes[0].text,'Conservare il rapporto');
  const picture=studio({action:'picture',id:a.id,frame:'mobile'});
  assert.equal(sha(Buffer.from(picture.png,'base64')),a.frames.mobile.sha256);
  const choice={action:'choose',revision:doc.revision,id:a.id};
  doc=studio(choice);
  assert.equal(doc.state,'selected');
  assert.equal(doc.chosen,a.id);
  studio(choice,'STALE_STUDIO');
  studio({...choice,id:b.id,revision:doc.revision},'DIRECTION_LOCKED');
  const task=studio({action:'handoff'});
  assert.equal(task.board.id,a.id);
  assert.equal(Object.keys(task.frames).length,4);
  assert.deepEqual(task.layouts.mobile,layout('#b8cd33',390,844));
  assert.deepEqual(task.layouts.desktop,layout('#812321'));
  assert.doesNotMatch(JSON.stringify(task.layouts),/#123456/);
  assert.equal(sha(Buffer.from(task.frames.mobile.png,'base64')),a.frames.mobile.sha256);
  assert.ok(!JSON.stringify(task).includes(b.concept));
  assert.deepEqual(readdirSync(root),[]);
});
test('Una serie rifiutata non trasferisce il piano di prova alla nuova scelta', t=>{
  const ctx=setup(t);
  const {studio,rpc,exec,dir,root,ids,env}=ctx;
  // Persist genuine immutable versions but no external/browser work in this test.
  env.DESIGN_HARNESS_BROWSER_WORKER=join(dir,'worker-volutamente-assente.js');
  const library=command=>rpc('library',{project_id:ids.project_id,command});
  const stepsA=[{action:'click',role:'button',name:'Apri vecchio'},{action:'expectVisible',role:'button',name:'Vecchio aperto'}];
  const stepsB=[{action:'click',role:'button',name:'Apri nuovo'},{action:'expectVisible',role:'button',name:'Nuovo aperto'}];
  const htmlA='<html lang="it"><title>Prima</title><button>Apri vecchio</button></html>';
  const htmlB='<html lang="it"><title>Seconda</title><button>Apri nuovo</button></html>';
  let doc=finalists(ctx);
  library(source(dir,'riferimento-locale',60));
  const acl=library({action:'list'}).sources.find(r=>r.id==='riferimento-locale');
  const a=doc.boards[0].id;
  doc=studio({action:'favorite',revision:doc.revision,id:a,value:true});
  doc=studio({action:'note',revision:doc.revision,id:a,frame:'mobile',text:'Annotazione storica.'});
  doc=studio({action:'choose',revision:doc.revision,id:a});
  doc=studio({action:'plan',revision:doc.revision,steps:stepsA});
  const oldTask=studio({action:'handoff'});
  assert.deepEqual(oldTask.test_plan,{steps:stepsA});
  doc=studio({action:'implement',revision:doc.revision,board_id:a,html:htmlA});
  const old=doc.versions[0];
  assert.equal(old.technical,'OPEN');
  const before=()=>{
    const dirs=join(env.DESIGN_HARNESS_HOME,'vaults');
    const db=new DatabaseSync(join(dirs,readdirSync(dirs)[0],'project.sqlite'),{readOnly:true});
    try{
      return {
        version:db.prepare("SELECT cfg,state,verdict FROM runs WHERE id=?").get(old.run_id),
        snapshot:db.prepare("SELECT digest,bytes FROM artifacts WHERE run_id=? AND id='source'").get(old.run_id),
        runs:db.prepare('SELECT count(*) AS total FROM runs').get().total
      };
    }finally{db.close();}
  };
  const saved=before();
  assert.ok(saved.snapshot);
  assert.deepEqual(JSON.parse(saved.version.cfg).test_plan,{steps:stepsA});
  const reject={action:'reject_all',revision:doc.revision,reason:'La nuova serie propone un percorso diverso.'};
  studio({...reject,revision:doc.revision-1},'STALE_STUDIO');
  assert.equal(studio({action:'get'}).step_count,stepsA.length);
  doc=studio(reject);
  studio(reject,'STALE_STUDIO');
  assert.equal(doc.state,'research');
  assert.equal(doc.round,2);
  assert.equal(doc.chosen,null);
  assert.deepEqual(doc.versions,[]);
  assert.deepEqual(doc.explorations,[]);
  assert.deepEqual(doc.history[0].versions,[old]);
  assert.equal(doc.history[0].reason,reject.reason);
  assert.equal(doc.history[0].boards[0].favorite,true);
  assert.equal(doc.history[0].boards[0].notes[0].text,'Annotazione storica.');
  assert.deepEqual(before(),saved);
  assert.deepEqual(library({action:'list'}).sources.find(r=>r.id==='riferimento-locale'),acl);
  const reopened=studio({action:'get'});
  assert.deepEqual(reopened.history,doc.history);
  assert.equal(studio({action:'commission',scope:{external:false,max_studies:1}}).reconsider,reject.reason);
  studio({action:'handoff'},'CHOICE_REQUIRED');
  for(const [index,question] of ['Come trovi il materiale?','Come confermi la misura?'].entries()){
    doc=studio({action:'research',revision:doc.revision,question,query:{task:question},source_ids:[]});
    const board=compose(doc,index,index?'#734567':'#555785');
    if(index)board.layout.layers.push({type:'rect',x:110,y:310,width:145,height:92,fill:'#fffbaa'});
    doc=studio(board);
  }
  const b=doc.boards[0].id;
  assert.notEqual(a,b);
  for(const [frame,design] of [['mobile',layout('#b8cd33',390,844)],['interior',layout('#115511')],['interaction',layout('#888888')]]){
    doc=studio({action:'extend',revision:doc.revision,id:b,frame,layout:design});
  }
  doc=studio({action:'choose',revision:doc.revision,id:b});
  const newTask=studio({action:'handoff'});
  const attempt={action:'implement',revision:doc.revision,board_id:b,html:htmlB};
  const reply=exec(['ui'],JSON.stringify({v:1,id:'prova',op:'studio',input:{...ids,command:attempt}}));
  assert.deepEqual({
    inherited_plan:newTask.test_plan!==null, stale_step_count:doc.step_count??null,
    accepted:reply.ok, code:reply.error?.code, run_created:before().runs!==saved.runs
  },{inherited_plan:false,stale_step_count:null,accepted:false,code:'TEST_PLAN_REQUIRED',run_created:false});
  assert.deepEqual(before(),saved);
  doc=studio({action:'plan',revision:doc.revision,steps:stepsB});
  assert.deepEqual(studio({action:'handoff'}).test_plan,{steps:stepsB});
  doc=studio({...attempt,revision:doc.revision});
  assert.equal(doc.versions[0].sha256,sha(htmlB));
  assert.equal(before().runs,saved.runs+1);
  assert.deepEqual(before().snapshot,saved.snapshot);
  assert.deepEqual(before().version,saved.version);
  assert.deepEqual(readdirSync(root),[]);
});

test('Scartare tutto riapre la ricerca con la motivazione e mantiene la cronologia',t=>{
  const ctx=setup(t);
  const {studio,root}=ctx;
  let doc=studio(compose(research(ctx),0,'#112233'));
  const {id}=doc.boards[0];
  const reason='La misura del foglio è ambigua in tutte le proposte.';
  doc=studio({action:'reject_all',revision:doc.revision,reason});
  assert.equal(doc.round,2);
  assert.equal(doc.state,'research');
  assert.deepEqual(doc.boards,[]);
  assert.equal(doc.history[0].boards[0].id,id);
  assert.equal(doc.history[0].reason,reason);
  const packet=external=>studio({action:'commission',scope:{external,max_studies:1}});
  assert.equal(packet(false).reconsider,reason);
  assert.ok(!JSON.stringify(packet(true)).includes(reason));
  studio({action:'handoff'},'CHOICE_REQUIRED');
  doc=studio({action:'research',revision:doc.revision,question:'Quale unità usare?',query:{task:'leggere misura'}});
  const task=studio({action:'context',id:doc.studies[0].id});
  assert.equal(task.reconsider,reason);
  assert.ok(!JSON.stringify(task).includes(id));
  assert.deepEqual(readdirSync(root),[]);
});

test('Una sola versione eseguibile per scelta, critica anche con prove verdi, revisione e confronto sullo stesso stato', t=>{
  const ctx=setup(t);
  const {studio,root}=ctx;
  let doc=finalists(ctx);
  const board_id=doc.boards[0].id;
  const html='<!doctype html><html lang="it"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Prova di stampa</title><style>button{padding:16px;color:black;background:white}</style><main><h1>Formato</h1><button onclick="this.textContent=\'Scelto\'">Scegli</button></main></html>';
  studio({action:'implement',revision:doc.revision,html,board_id},'CHOICE_REQUIRED');
  const steps=[{action:'click',role:'button',name:'Scegli'},{action:'expectVisible',role:'button',name:'Scelto'},
    {action:'click',role:'button',name:'Scelto'},{action:'reopen'},{action:'expectVisible',role:'button',name:'Scegli'}];
  doc=studio({action:'plan',revision:doc.revision,steps});
  assert.equal(doc.step_count,5);
  doc=studio({action:'choose',revision:doc.revision,id:board_id});
  const submit={action:'implement',revision:doc.revision,html,board_id};
  studio({...submit,board_id:doc.boards[1].id},'FOREIGN_DIRECTION');
  const inline=html.replace('<main>', '<main><img alt="" src="data:image/png;base64,'+bitmap(41,2,2).toString('base64')+'">');
  studio({...submit,html:inline},'INLINE_ASSET_NOT_AUTHORIZED');
  doc=studio(submit);
  assert.equal(doc.state,'review');
  assert.equal(doc.versions.length,1);
  const v=doc.versions[0];
  assert.equal(v.technical,'PASS', JSON.stringify(v));
  assert.equal(v.personal,null);
  assert.equal(v.professional,null);
  assert.equal(v.sha256,sha(html));
  assert.equal(v.captures.length,6);
  assert.equal(v.parent,null);
  studio(submit,'STALE_STUDIO');
  studio({...submit,revision:doc.revision},'DIAGNOSIS_REQUIRED');
  const shot=v.captures.find(c=>c.viewport==='390x844');
  const observe={action:'observe',revision:doc.revision,run_id:v.run_id,viewport:shot.viewport,step:1};
  studio({...observe,step:0},'INVALID_CHECKPOINT_STEP');
  studio({...observe,step:6},'INVALID_CHECKPOINT_STEP');
  studio({...observe,viewport:'1280x720'},'MISSING_CAPTURE');
  doc=studio(observe);
  studio(observe,'STALE_STUDIO');
  studio({...observe,revision:doc.revision},'CHECKPOINT_EXISTS');
  const checkpoint=doc.versions[0].checkpoints[0];
  assert.equal(checkpoint.step,1);
  assert.equal(checkpoint.viewport,shot.viewport);
  assert.notEqual(checkpoint.sha256,shot.sha256);
  assert.deepEqual(doc.versions[0],{...v,checkpoints:[checkpoint]});
  assert.deepEqual(studio({action:'get'}).versions,doc.versions);
  const image={action:'capture',run_id:v.run_id,viewport:shot.viewport,step:1};
  studio({...image,step:2},'MISSING_CHECKPOINT');
  studio({...image,viewport:'320x720'},'MISSING_CHECKPOINT');
  assert.equal(sha(Buffer.from(studio(image).png,'base64')),checkpoint.sha256);
  const issue={...image,action:'diagnose',revision:doc.revision,sha256:checkpoint.sha256,
    problem:'Titolo a ridosso del bordo',effect:'Difficile separare titolo e controllo',preserve:'Mantenere pulsante e testo'};
  studio({...issue,sha256:shot.sha256},'CAPTURE_MISMATCH');
  studio({...issue,step:undefined},'CAPTURE_MISMATCH');
  doc=studio(issue);
  assert.equal(doc.state,'revision_requested');
  const revision=studio({action:'handoff'});
  assert.equal(revision.previous.html,html);
  assert.equal(revision.previous.diagnosis.problem,issue.problem);
  assert.equal(revision.previous.diagnosis.step,1);
  assert.equal(sha(Buffer.from(revision.previous.png,'base64')),checkpoint.sha256);
  const next=html.replace('button{','main{padding:24px}button{')
    .replace('onclick="', 'onclick="if(this.textContent===\'Scelto\') location.hash=\'formato\';');
  doc=studio({...submit,html:next,revision:doc.revision,parent:v.run_id});
  assert.equal(doc.versions.length,2);
  assert.equal(doc.versions[1].parent,v.run_id);
  assert.equal(doc.versions[1].technical,'PASS',JSON.stringify(doc.versions[1]));
  const after=doc.versions[1].run_id;
  const pair=studio({action:'compare',run_id:after,viewport:'390x844'});
  assert.equal(sha(Buffer.from(pair.before.png,'base64')),shot.sha256);
  assert.notEqual(pair.before.sha256,pair.after.sha256);
  assert.equal(pair.before.viewport,pair.after.viewport);
  assert.equal(pair.before.state,pair.after.state);
  assert.equal(pair.before.route,pair.after.route);
  const compare={...image,action:'compare',run_id:after};
  studio(compare,'MISSING_CHECKPOINT');
  doc=studio({...observe,run_id:after,revision:doc.revision});
  const observed=studio(compare);
  assert.equal(observed.before.step,1);
  assert.equal(observed.after.step,1);
  assert.equal(observed.before.sha256,checkpoint.sha256);
  assert.equal(observed.after.sha256,doc.versions[1].checkpoints[0].sha256);
  assert.notEqual(observed.before.sha256,observed.after.sha256);
  for(const run_id of [v.run_id,after])doc=studio({...observe,run_id,step:3,revision:doc.revision});
  studio({...compare,step:3},'INCOMPARABLE_VIEWS');
  doc=studio({action:'restore',revision:doc.revision,run_id:v.run_id,reason:'Conservare la misura originale'});
  assert.equal(doc.active_version,v.run_id);
  const reopened=ctx.rpc('workspace.get',ctx.ids);
  assert.equal(reopened.run.id,v.run_id);
  const shown=ctx.rpc('preview.get',{...ctx.ids,candidate_id:reopened.preview_id});
  assert.equal(shown.html,html);
  assert.equal(doc.versions.length,2);
  assert.deepEqual(readdirSync(root),[]);
});

test('Una riserva successiva blocca anche i derivati e un riferimento non è una risorsa del layout',t=>{
  const ctx=setup(t);
  const {rpc,studio,dir,ids}=ctx;
  const add=command=>rpc('library',{project_id:ids.project_id,command});
  add(source(dir,'solo-ispirazione',32));
  add(source(dir,'foglio',64,'asset'));
  const d=research(ctx);
  const item=compose(d,0,'#556677');
  item.observations=d.studies[0].sources.map(v=>({id:v.id,detail:'Margine sinistro',decision:'Allineamento alla didascalia'}));
  const image={type:'image',file:'solo-ispirazione.png',x:0,y:0,width:360,height:480};
  item.layout.layers.push(image);
  studio(item,'ASSET_NOT_AUTHORIZED');
  image.file='foglio.png';
  const composed=studio(item);
  const command={action:'picture',id:composed.boards[0].id,frame:'desktop'};
  assert.ok(studio(command).png);
  add(source(dir,'valutazione',64,'holdout'));
  studio(command,'REFERENCE_NO_LONGER_ELIGIBLE');
});
test('Una verifica interrotta prima della prima cattura può ripartire dallo stesso sorgente',t=>{
  const ctx=setup(t);
  const {dir,env,studio}=ctx;
  let d=finalists(ctx);
  const board_id=d.boards[0].id;
  d=studio({action:'plan',revision:d.revision,steps:[
    {action:'click',role:'button',name:'Apri'},{action:'expectVisible',role:'button',name:'Aperto'}]});
  d=studio({action:'choose',revision:d.revision,id:board_id});
  const html='<html lang="it"><title>Prova</title><main><h1>Apri</h1><button onclick="this.textContent=\'Aperto\'">Apri</button></main></html>';
  env.DESIGN_HARNESS_BROWSER_WORKER=join(dir,'inesistente.js');
  d=studio({action:'implement',revision:d.revision,board_id,html});
  assert.equal(d.versions[0].technical,'OPEN');
  assert.equal(d.versions[0].captures.length,0);
  delete env.DESIGN_HARNESS_BROWSER_WORKER;
  const first=d.active_version;
  // Simulate process loss after snapshot commit, with no owner of the run lock.
  const vaults=join(env.DESIGN_HARNESS_HOME,'vaults');
  const db=new DatabaseSync(join(vaults,readdirSync(vaults)[0],'project.sqlite'));
  try {db.prepare("UPDATE runs SET state='running',verdict=NULL WHERE id=?").run(first);} finally {db.close();}
  d=studio({action:'recheck',revision:d.revision,run_id:first});
  assert.equal(d.versions.length,1);
  assert.equal(d.versions[0].sha256,sha(html));
  assert.equal(d.versions[0].technical,'PASS');
  assert.equal(d.versions[0].captures.length,6);
  assert.deepEqual(d.versions[0].prior_checks,[first]);
});

test('Biblioteca consultabile e scelte esplicite, con permessi controllati anche al recupero',t=>{
  const {rpc,dir,studio,ids}=setup(t);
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
  rpc('message.send',{...ids,text:'Studiare il foglio e i suoi margini.'});
  const q={action:'research',revision:1,question:'Come impostare il ritmo?',query:{behavior:'ritmo'},methods:['taste-composition']};
  studio({...q,source_ids:['non-indicizzato']},'SOURCE_SELECTION_DENIED');
  studio({...q,source_ids:['carta','carta']},'SOURCE_SELECTION_DENIED');
  const doc=studio({...q,source_ids:['carta']});
  const command={action:'context',id:doc.studies[0].id};
  const ctx=studio(command);
  assert.equal(ctx.attachments[0].id,'carta');
  assert.equal(ctx.methods[0].id,'taste-composition');
  assert.equal(ctx.methods.length,1);
  studio({...command,external:true},'REFERENCE_NO_LONGER_ELIGIBLE');
  const noImage=studio({...q,revision:doc.revision,source_ids:['carta'],text_only:true});
  const info=studio({action:'context',id:noImage.studies[1].id});
  assert.equal(info.attachments.length,0);
  assert.equal(info.references[0].id,'carta');
  const none=studio({...q,revision:noImage.revision,source_ids:[]});
  const empty=studio({action:'context',id:none.studies[2].id});
  assert.deepEqual(empty.references,[]);
  library(source(dir,'controllo',71,'holdout'));
  const current=studio({action:'get'});
  assert.ok(current.library_revision>none.library_revision);
  assert.deepEqual(library({action:'list'}).sources.filter(x=>!x.id.startsWith('open-')).map(v=>v.id),['non-indicizzato']);
  library({action:'picture',id:'carta'},'UNKNOWN_SOURCE');
  studio(command,'REFERENCE_NO_LONGER_ELIGIBLE');
});

test('Il catalogo installato fornisce immagini vere, distinguibili e selezionabili senza rete',t=>{
  const {rpc,ids,studio}=setup(t);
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
  rpc('message.send',{...ids,text:'Ordinare un piatto dal menu.'});
  const entry=studio({action:'research',revision:1,question:'Dove spostare il segno senza coprire i prezzi?',query});
  const req=studio({action:'context',id:entry.studies[0].id,external:true});
  assert.equal(req.attachments[0].sha256,matches[0].sha256);
  assert.equal(sha(Buffer.from(req.attachments[0].png,'base64')),matches[0].sha256);
});

test('Il pacchetto del singolo autore vincola i pixel e non permette comandi arbitrari', t=>{
  const ctx=setup(t);
  const {rpc,env,studio,ids,dir}=ctx;
  rpc('message.send',{...ids,text:'Test del gesto durante la lettura.'});
  const d=studio({action:'research',revision:1,question:'Come descrivere il gesto?',query:{relation:'gesto'},source_ids:['open-cma-1952-10']});
  const id=d.studies[0].id;
  const invoke=(op,answer,err)=>{
    const p=spawnSync(process.execPath,['tools/study.mjs',op,ids.project_id,ids.session_id,id],{
      env,input:JSON.stringify(answer),encoding:'utf8',timeout:30000});
    assert.ifError(p.error);
    if(err){assert.notEqual(p.status,0);assert.match(p.stderr,new RegExp(err));return;}
    assert.equal(p.status,0,p.stderr);return JSON.parse(p.stdout);
  };
  const {folder}=invoke('prepare',{external:true});
  assert.ok(folder.startsWith(env.DESIGN_HARNESS_HOME));
  const packet=JSON.parse(readFileSync(join(folder,'study.json'),'utf8'));
  assert.ok(!JSON.stringify(packet).includes(dir));
  const img=packet.attachments[0];
  assert.equal(sha(readFileSync(join(folder,img.file))),img.sha256);
  const response={assignment:packet.assignment,observations:[{id:img.id,decision:'Mostrare il passo',detail:'Piede sul bordo'}],
    concept:'Apertura sul movimento',title:'Gesto',preserve:'La posizione del piede',behavior:'Scegli un passo',layout:layout('#192255')};
  invoke('submit',{...response,action:'choose'},'INVALID_ANSWER');
  invoke('submit',{...response,assignment:'0'.repeat(64)},'WRONG_ASSIGNMENT');
  const preview=invoke('proof',response);
  assert.ok(readFileSync(preview.file).length>100);
  assert.equal(studio({action:'get'}).boards.length,0);
  const board=invoke('submit',response);
  assert.equal(studio({action:'get'}).boards[0].id,board.id);
  assert.equal(sha(readFileSync(preview.file)),board.frames.desktop.sha256);
  invoke('submit',response,'DISTINCT_STUDY_REQUIRED');
});

test('Ogni autore usa solo font assegnati, con permesso separato per i nomi esterni',t=>{
  const {ids,dir,rpc,studio}=setup(t);
  const bytes=Buffer.concat([readFileSync('apps/desktop/public/fonts/Lora_400Regular.ttf'),Buffer.alloc(4)]);
  const file=join(dir,'private.ttf');
  writeFileSync(file,bytes);
  rpc('library',{project_id:ids.project_id,command:{action:'font_import',file,name:'local.ttf',license:'OFL-1.1',
    origin:'private foundry',compose:true,site:false,sha256:sha(bytes)}});
  rpc('message.send',{...ids,text:'Comporre il programma delle letture.'});
  const base={action:'research',revision:1,question:'Come dare un ritmo ai nomi?',query:{content:'Programma'},source_ids:[]};
  const first=studio(base);
  const firstID=first.studies[0].id;
  const external=studio({action:'context',id:firstID,external:true});
  assert.ok(external.fonts.includes('IBMPlexSans_400Regular.ttf'));
  assert.doesNotMatch(JSON.stringify(external),/local.ttf|private foundry/);
  const layout={width:500,height:300,layers:[{type:'text',x:10,y:15,width:300,height:60,
    size:32,font:'local.ttf',text:'Letture',fill:'#000000'}]};
  studio({action:'proof',study_id:firstID,layout},'FONT_OUTSIDE_STUDY');
  const spec={...base,revision:2,font_names:['local.ttf']};
  studio({...spec,font_names:['no.ttf']},'FONT_NOT_AUTHORIZED');
  studio({...spec,font_names:['local.ttf','local.ttf']},'INVALID_FONT_SELECTION');
  const second=studio(spec);
  const secondID=second.studies[1].id;
  const local=studio({action:'context',id:secondID});
  assert.deepEqual(local.fonts,['local.ttf']);
  assert.deepEqual(local.site_fonts,[]);
  studio({action:'context',id:secondID,external:true},'PRIVATE_FONT_NAMES');
  const third=studio({...spec,question:'Come distinguere letture e pause?',revision:3,share_font_names:true});
  const id=third.studies[2].id;
  const ctx=studio({action:'context',id,external:true});
  assert.deepEqual(ctx.fonts,['local.ttf']);
  assert.deepEqual(ctx.site_fonts,[]);
  assert.doesNotMatch(JSON.stringify(ctx),/private foundry|private.ttf/);
  assert.ok(studio({action:'proof',study_id:id,layout}).png);
  layout.layers[0].font='IBMPlexSans_400Regular.ttf';
  studio({action:'proof',study_id:id,layout},'FONT_OUTSIDE_STUDY');
});

test('Una finalista conserva le istruzioni grafiche della propria tavola e le passa solo a chi la approfondisce',t=>{
  const ctx=setup(t);
  const {studio,env,ids}=ctx;
  let doc=research(ctx);
  const base=compose(doc,0,'#2288ff');
  doc=studio(base);
  const id=doc.boards[0].id;
  doc=studio({action:'note',id,revision:doc.revision,frame:'desktop',text:'Annotazione privata'});
  const other=compose(doc,1,'#789012');
  other.layout.layers[1].d='M 10 30 L 100 8 L 12 60 Z';
  doc=studio(other);
  const continuation={action:'continuation',study_id:base.study_id,external:true};
  const source=studio(continuation);
  assert.equal(source.id,id);
  assert.equal(source.concept,base.concept);
  assert.deepEqual(source.layout,base.layout);
  assert.equal(sha(Buffer.from(source.preview.png,'base64')),doc.boards[0].frames.desktop.sha256);
  assert.doesNotMatch(JSON.stringify(source),/Annotazione privata|#789012|Misura dello spazio/);
  const run=(op,payload,frame,err)=>{
    const p=spawnSync(process.execPath,['tools/study.mjs',op,ids.project_id,ids.session_id,base.study_id,frame],{
      env,input:JSON.stringify(payload),encoding:'utf8',timeout:30000});
    assert.ifError(p.error);
    if(err){assert.notEqual(p.status,0); assert.match(p.stderr,new RegExp(err));return;}
    assert.equal(p.status,0,p.stderr);return JSON.parse(p.stdout);
  };
  const {folder,assignment}=run('prepare',{external:true},'mobile');
  const packet=JSON.parse(readFileSync(join(folder,'study.json'),'utf8'));
  assert.deepEqual(packet.original.layout,base.layout);
  assert.equal(sha(readFileSync(join(folder,packet.original.file))),source.preview.sha256);
  assert.doesNotMatch(JSON.stringify(packet),/Annotazione privata|#789012/);
  assert.equal(packet.requested_frame,'mobile');
  const answer={assignment,layout:layout('#390110',390,844)};
  run('submit',answer,'interaction','WRONG_ASSIGNMENT');
  run('submit',{...answer,id:doc.boards[1].id},'mobile','INVALID_ANSWER');
  const proof=run('proof',answer,'mobile');
  const result=run('submit',answer,'mobile');
  assert.equal(result.frames.mobile.sha256,proof.sha256);
  assert.equal(studio({action:'get'}).chosen,null);
  const vaults=join(env.DESIGN_HARNESS_HOME,'vaults');
  const db=new DatabaseSync(join(vaults,readdirSync(vaults)[0],'project.sqlite'));
  try {db.prepare("UPDATE studio_layouts SET layout='{}'").run();} finally {db.close();}
  studio(continuation,'LAYOUT_CHANGED');
});

test('Due varianti restano consultabili ma non costituiscono due direzioni indipendenti',t=>{
  const ctx=setup(t);
  const {studio}=ctx;
  let d=finalists(ctx);
  const [a,b]=d.boards;
  d=studio({action:'favorite',revision:d.revision,id:a.id,value:true});
  d=studio({action:'note',revision:d.revision,id:b.id,frame:'desktop',text:'Annotazione privata'});
  const pair=studio({action:'review_pair',first:a.id,second:b.id,external:true});
  assert.equal(sha(Buffer.from(pair.first.png,'base64')),a.frames.desktop.sha256);
  assert.equal(sha(Buffer.from(pair.second.png,'base64')),b.frames.desktop.sha256);
  for(const secret of ['Annotazione privata',a.concept,b.title,'favorite',a.id,b.id])assert.ok(!JSON.stringify(pair).includes('"'+secret+'"'));
  const assessment={first:a.id,second:b.id,first_sha256:pair.first.sha256,second_sha256:pair.second.sha256,
    verdict:'variant',evidence:'Stessa sagoma nella testata a sinistra.',effect:'La scelta si appoggia sempre alla stessa indicazione.',
    next_question:'Come si può giudicare la scala in un ambiente reale?',author:'agent'};
  const record={action:'contrast',revision:d.revision,assessment};
  studio({...record,assessment:{...assessment,first_sha256:pair.second.sha256}},'CAPTURE_MISMATCH');
  studio({...record,assessment:{...assessment,next_question:''}},'ALTERNATIVE_QUESTION_REQUIRED');
  studio({...record,assessment:{...assessment,first:b.id}},'DIFFERENT_BOARDS_REQUIRED');
  d=studio(record);
  assert.deepEqual(d.direction_groups,[[a.id,b.id]]);
  assert.equal(d.boards[0].favorite,true);
  assert.equal(d.chosen,null);
  assert.equal(d.contrasts[0].next_question,assessment.next_question);
  assert.equal(d.versions.length,0);
  studio({action:'choose',revision:d.revision,id:a.id},'MORE_DIRECTIONS_REQUIRED');
  const another=studio({action:'research',revision:d.revision,question:assessment.next_question,query:{task:'dimensioni in interno'}});
  const fresh=studio({action:'context',id:another.studies[2].id});
  assert.doesNotMatch(JSON.stringify(fresh),/Stessa sagoma|Annotazione privata/);
  const revised={...assessment,first:b.id,second:a.id,first_sha256:pair.second.sha256,second_sha256:pair.first.sha256,
    author:'user',verdict:'distinct',evidence:'Il margine rimane fisso solo sulla seconda tavola.',effect:'Permette di capire la scala.',next_question:''};
  d=studio({...record,revision:another.revision,assessment:revised});
  assert.deepEqual(d.direction_groups,[[a.id],[b.id]]);
  assert.deepEqual(d.contrasts,[revised]);
  studio({...record,revision:d.revision},'USER_DECISION_PROTECTED');
  const review={action:'explore',engine:'qwen3_vl',revision:d.revision,review:[a.id,b.id],max_calls:1,max_studies:0,max_new_tokens:384,max_seconds:360};
  studio({...review,max_studies:1},'STUDY_BUDGET');
  studio({...review,review:[b.id,b.id]},'DIFFERENT_BOARDS_REQUIRED');
  studio(review,'USER_DECISION_PROTECTED');
  assert.equal(studio({action:'get'}).explorations.length,0);
  d=studio({action:'choose',revision:d.revision,id:b.id},'FINALIST_INCOMPLETE')||d;
  d=studio({action:'reject_all',revision:d.revision,reason:'Cercare un confronto più preciso.'});
  assert.deepEqual(d.contrasts,[]);
  assert.equal(d.history.at(-1).contrasts[0].author,'user');
  assert.equal(d.boards.length,0);
});

test('Il direttore propone ipotesi distinte entro il limite, senza accesso a materiali privati o azioni di sviluppo',t=>{
  const {rpc,ids,dir,studio}=setup(t);
  const library=command=>rpc('library',{project_id:ids.project_id,command});
  library(source(dir,'solo-locale',29));
  library(source(dir,'riservato',36,'holdout'));
  rpc('message.send',{...ids,text:'Scegliere una durata, cambiarla e tornare alla lettura.'});
  const scope={external:true,max_studies:2,font_names:['IBMPlexSans_400Regular.ttf','Lora_400Regular.ttf']};
  const task=studio({action:'commission',scope});
  assert.equal(task.delivery,'prepared_local');
  assert.doesNotMatch(JSON.stringify(task),/solo-locale|riservato|private foundry/);
  assert.ok(task.references.some(v=>v.id==='open-gnome-clocks'));
  assert.ok(task.methods.some(v=>v.id==='apple-emilkowalski-motion'));
  assert.equal(task.max_studies,2);
  assert.deepEqual(task.fonts,scope.font_names);
  const first={question:'Quanto manca alla fine?',query:{task:'impostare durata'},source_ids:['open-gnome-clocks'],
    methods:['uiux-task'],font_names:[scope.font_names[0]],intent:{
      opening:'Il tempo residuo mentre si legge',action:'Ruotare il limite del tempo',identity:'La pausa tra due paragrafi',risk:'Cosa succede uscendo prima della fine?'}};
  const other={...first,question:'Dove ero arrivato?',query:{task:'tornare alla stessa frase'},source_ids:['open-wikisource'],
    font_names:[scope.font_names[1]],intent:{opening:'La frase interrotta',action:'Spostare un segno sul testo',
      identity:'Capitoli e margini del libro',risk:'Ritrovare il segno dopo aver cambiato il corpo del testo'}};
  const request={action:'direct',revision:1,scope,assignment:task.assignment,studies:[first,other]};
  studio({...request,assignment:'bad'},'WRONG_ASSIGNMENT');
  studio({...request,studies:[first,other,first]},'STUDY_BUDGET');
  studio({...request,studies:[first,{...other,source_ids:['solo-locale']}]},'REFERENCE_NO_LONGER_ELIGIBLE');
  studio({...request,studies:[first,{...other,font_names:['IBMPlexSans_700Bold.ttf']}]},'FONT_OUTSIDE_COMMISSION');
  studio({...request,studies:[first,{...other,intent:{...first.intent,risk:'Altro'}}]},'REPEATED_APPROACH');
  assert.deepEqual(studio({action:'get'}).studies,[]);
  const doc=studio(request);
  assert.equal(doc.revision,2);
  assert.equal(doc.studies.length,2);
  assert.equal(doc.boards.length,0);
  assert.equal(doc.chosen,null);
  assert.equal(doc.versions.length,0);
  const packet=studio({action:'context',id:doc.studies[1].id,external:true});
  assert.deepEqual(packet.intent,other.intent);
  assert.equal(packet.attachments[0].id,'open-wikisource');
  assert.doesNotMatch(JSON.stringify(packet),/tempo residuo|open-gnome-clocks/);
  studio(request,'STALE_STUDIO');
});

test('Il trasporto di direzione prepara cartelle disgiunte e limita la risposta al piano',t=>{
  const {rpc,ids,env,studio}=setup(t);
  rpc('message.send',{...ids,text:'Programmare la durata di una lettura.'});
  const run=(op,payload,error)=>{
    const p=spawnSync(process.execPath,['tools/study.mjs',op,ids.project_id,ids.session_id],{
      env,input:JSON.stringify(payload),encoding:'utf8',timeout:30000});
    assert.ifError(p.error);
    if(error){ assert.notEqual(p.status,0);assert.match(p.stderr,new RegExp(error));return }
    assert.equal(p.status,0,p.stderr);return JSON.parse(p.stdout);
  };
  const scope={external:true,max_studies:2};
  run('commission',{scope:{...scope,external:false}},'EXTERNAL_ELIGIBILITY_REQUIRED');
  const packet=run('commission',{scope});
  const content=JSON.parse(readFileSync(join(packet.folder,'director.json'),'utf8'));
  const proposal={question:'Quanto tempo?',query:{task:'durata'},source_ids:['open-gnome-clocks'],methods:[],font_names:content.fonts,
    intent:{opening:'Tempo',action:'Scegli una durata',identity:'Ritmo di lettura',risk:'Cambio accidentale'}};
  const second={...proposal,source_ids:[],question:'Dove ero?',intent:{...proposal.intent,opening:'Margine'}};
  const answer={assignment:content.assignment,studies:[proposal,second]};
  run('direct',{scope,answer:{...answer,action:'choose'}},'INVALID_ANSWER');
  run('direct',{scope:{...scope,max_studies:5},answer},'WRONG_ASSIGNMENT');
  assert.equal(studio({action:'get'}).studies.length,0);
  const applied=run('direct',{scope,answer});
  assert.equal(applied.jobs.length,2);
  assert.notEqual(applied.jobs[0].folder,applied.jobs[1].folder);
  assert.equal(applied.jobs[0].attachments,1);
  assert.equal(applied.jobs[1].attachments,0);
  const info=readFileSync(join(applied.jobs[1].folder,'study.json'),'utf8');
  assert.doesNotMatch(info,/Quanto tempo|open-gnome-clocks/);
  assert.equal(JSON.parse(info).intent.opening,'Margine');
  assert.equal(studio({action:'get'}).chosen,null);
});

test('Un autore operativo con testo senza font si ferma prima di aprire il tentativo',t=>{
  const {root,exec} = setup(t);
  const doc = exec(['create','--text','Studia un orario e il suo contesto.',
    '--project',root,'--offline','--json']);
  const request = {action:'research',revision:doc.revision,question:'Dove compare la misura?',
    query:{task:'Leggere la scala'},source_ids:[],font_names:[]};
  const send = command => exec(['ui'],JSON.stringify({v:1,id:'prova',op:'studio',input:{
    project_id:doc.project_id,session_id:doc.session_id,command}}));
  const change = send(request);
  assert.equal(change.ok,true);
  const before = change.output;
  const id = before.studies[0].id;
  const input = {action:'explore',engine:'qwen3_vl',revision:before.revision,study_id:id,
    max_studies:1,max_calls:1,max_seconds:10,max_new_tokens:128};
  // Even the old binary must reject before any agent call: its grammar builder
  // cannot use an empty font list. The regression is the premature run write.
  const reply=send(input);
  assert.equal(reply.ok,false,'opening an unusable author run is a state change');
  assert.equal(reply.error?.code,'FONT_OUTSIDE_STUDY');
  const saved=send({action:'get'});
  assert.equal(saved.ok,true);
  assert.deepEqual(saved.output,before);
  assert.deepEqual(saved.output.explorations,[]);
  assert.deepEqual(saved.output.boards,[]);
  assert.deepEqual(saved.output.versions,[]);
  assert.deepEqual(readdirSync(root),[]);
});

test('L’estensione operativa rifiuta il font mancante senza cambiare la tavola astratta',t=>{
  const {root,exec} = setup(t);
  const opened = exec(['create','--text','Studia i margini di una stampa.',
    '--project',root,'--offline','--json']);
  const send = command => exec(['ui'],JSON.stringify({v:1,id:'prova',op:'studio',input:{
    project_id:opened.project_id,session_id:opened.session_id,command}}));
  const created = send({action:'research',revision:opened.revision,question:'Dove cade l’ombra?',
    query:{task:'Confrontare le forme'},source_ids:[],font_names:[]});
  assert.equal(created.ok,true);
  const {revision,studies} = created.output;
  const composed = send({action:'compose',revision,study_id:studies[0].id,title:'Forma',
    concept:'Studio del margine',preserve:'La proporzione',behavior:'Osservare la forma',
    observations:[],layout:{width:240,height:120,layers:[
      {type:'rect',x:0,y:0,width:240,height:120,fill:'#fff8ef'}]}});
  assert.equal(composed.ok,true);
  const before = composed.output;
  const [abstract] = before.boards;
  assert.match(abstract.frames.desktop.sha256,/^[a-f0-9]{64}$/);
  const reply=send({action:'explore',engine:'qwen3_vl',revision:before.revision,
    extend:{id:abstract.id,frame:'mobile'},max_studies:0,max_calls:1,max_seconds:10,max_new_tokens:128});
  assert.equal(reply.ok,false,'the abstract desktop must not open an unusable extension attempt');
  assert.equal(reply.error?.code,'FONT_OUTSIDE_STUDY');
  assert.match(reply.error?.detail,/Scegli un carattere autorizzato/);
  const after = send({action:'get'});
  assert.equal(after.ok,true);
  assert.deepEqual(after.output,before);
  assert.deepEqual(after.output.explorations,[]);
  assert.deepEqual(Object.keys(after.output.boards[0].frames),['desktop']);
  assert.deepEqual(readdirSync(root),[]);
});

test('Una tavola manuale può essere astratta; un suo livello di testo richiede una faccia della commessa',t=>{
  const {root,ids,rpc,studio}=setup(t);
  rpc('message.send',{...ids,text:'Mostrare la rotazione di pannelli mobili in un laboratorio.'});
  const lora='Lora_400Regular.ttf', plex='IBMPlexSans_400Regular.ttf';
  const scope={external:false,max_studies:2,font_names:[lora]};
  const packet=studio({action:'commission',scope});
  assert.deepEqual(packet.fonts,[lora]);
  assert.deepEqual(packet.site_fonts,[lora]);
  const a={question:'Come cambia l’ombra ruotando un pannello?',query:{task:'Confrontare le ombre'},source_ids:[],
    methods:[],font_names:[],intent:{opening:'Una forma a ventaglio',action:'Ruotare una lamella',
      identity:'Due ombre sovrapposte',risk:'La sovrapposizione è leggibile?'}};
  const b={...a,question:'Come leggere insieme le misure?',font_names:[lora],
    intent:{opening:'Un indice numerato',action:'Scegli una misura',identity:'Scatti di rotazione',risk:'Si distingue la misura selezionata?'}};
  const direct={action:'direct',revision:1,scope,assignment:packet.assignment};
  studio({...direct,studies:[a,{...b,font_names:[plex]}]},'FONT_OUTSIDE_COMMISSION');
  assert.deepEqual(studio({action:'get'}).studies,[]);
  const assigned=studio({...direct,studies:[a,b]});
  const [abstract,captioned]=assigned.studies;
  const context=id=>studio({action:'context',id,external:false});
  assert.deepEqual(context(abstract.id).fonts,[]);
  assert.deepEqual(context(abstract.id).site_fonts,[]);
  assert.deepEqual(context(captioned.id).fonts,[lora]);
  const rect={type:'rect',x:0,y:0,width:240,height:120,fill:'#fff8ef'};
  const shape={type:'path',d:'M20 20 L100 45 L20 90 Z',fill:'#522713'};
  const label={type:'text',x:113,y:27,width:110,height:58,fill:'#211e1a',font:lora,size:22,text:'43 gradi'};
  const proof=(id,layers,error)=>studio({action:'proof',study_id:id,layout:{width:240,height:120,layers}},error);
  assert.match(proof(abstract.id,[rect,shape]).sha256,/^[a-f0-9]{64}$/);
  proof(abstract.id,[rect,shape,label],'FONT_OUTSIDE_STUDY');
  proof(captioned.id,[rect,shape,{...label,font:plex}],'FONT_OUTSIDE_STUDY');
  assert.match(proof(captioned.id,[rect,shape,label]).sha256,/^[a-f0-9]{64}$/);
  assert.deepEqual(studio({action:'get'}).versions,[]);
  assert.deepEqual(readdirSync(root),[]);
});

test('Il pacchetto manuale dello Studio spiega font della tavola e separazione dal sito',t=>{
  const {ids,rpc,studio}=setup(t);
  rpc('message.send',{...ids,text:'Preparare il diagramma per uno strumento di misura.'});
  const scope={external:false,max_studies:1,font_names:['Lora_400Regular.ttf']};
  const packet=studio({action:'commission',scope});
  assert.equal(packet.instructions,readFileSync(new URL('../prompts/director.md',import.meta.url),'utf8'));
  assert.match(packet.instructions,/Per il testo della tavola PNG/);
  const study=studio({action:'research',revision:1,question:'Dove compare la misura?',query:{task:'Leggere la scala'},source_ids:[],font_names:scope.font_names});
  const author=studio({action:'context',id:study.studies[0].id,external:false});
  assert.equal(author.instructions,readFileSync(new URL('../prompts/board.md',import.meta.url),'utf8'));
  assert.match(author.instructions,/file assegnato alla tavola in fonts/);
});
