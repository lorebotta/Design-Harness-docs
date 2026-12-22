/** Exercise the real desktop bridge with synthetic, deliberately unscored boards. */
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {startBridge} from '../server.mjs';
import {createHash} from 'node:crypto';
import {join} from 'node:path';
const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE||'playwright-core');
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_BIN||undefined,chromiumSandbox:true,headless:true});
const page=await browser.newPage({viewport:{width:1440,height:900}});
page.setDefaultTimeout(4500);
const errors=[];
page.on('pageerror',e=>errors.push(e.message));
const button=name=>page.getByRole('button',{name,exact:true});
const fixture=async(width,height,tone)=>{
 const png=await page.evaluate(([w,h,c])=>{
  const cv=document.createElement('canvas');cv.width=w;cv.height=h;
  const ctx=cv.getContext('2d');ctx.fillStyle=c;ctx.fillRect(0,0,w,h);
  ctx.strokeStyle='#fff';ctx.lineWidth=4;ctx.strokeRect(w*.08,h*.1,w*.84,h*.8);
  return cv.toDataURL().split(',')[1];
 },[width,height,tone]);
 return {png,width,height};
};
const pictures={};
async function board(id,title,tone,complete){
 const frames={};
 for(const frame of complete?['desktop','mobile','interior','interaction']:['desktop']){
  const picture=await fixture(...(frame==='mobile'?[390,844]:[1200,800]),tone);
  frames[frame]={width:picture.width,height:picture.height,sha256:createHash('sha256').update(Buffer.from(picture.png,'base64')).digest('hex')};
  pictures[id+frame]={...picture,sha256:frames[frame].sha256};
 }
 return {id,title,frames,concept:'Il margine mostra le proporzioni della stampa.',preserve:'La scala',behavior:'Scegliere il formato',notes:[],favorite:false};
}
const boards=[await board('one','Margini','#376057',true),await board('two','Ritmo','#a45738',false),await board('three','Scala','#45566e',true)];
const studio={project_id:'p',session_id:'s',revision:1,brief:'Confrontare poster di diversi formati.',state:'gallery',boards,studies:[],chosen:null,round:1,history:[]};
const contrast=(a,b)=>({first:boards[a].id,second:boards[b].id,first_sha256:boards[a].frames.desktop.sha256,second_sha256:boards[b].frames.desktop.sha256});
studio.direction_groups=[['one','two','three']];
studio.contrasts=[
 {...contrast(1,0),author:'agent',verdict:'variant',evidence:'Stessa cornice',effect:'Resta lo stesso percorso',next_question:'Come si può variare il taglio?'},
 {...contrast(0,2),author:'agent',verdict:'distinct',evidence:'Impronta superata',effect:'Da ignorare',second_sha256:'0'.repeat(64)}
];
boards[0].study_id='a';boards[0].observations=[{id:'sample',detail:'Taglio obliquo',decision:'Tenere il bordo libero'}];
boards[2].study_id='b';
studio.explorations=[{status:'completed',request:{engine:'codex_sol',max_calls:2,max_seconds:100},elapsed_seconds:80,
 receipts:[{status:'accepted',role:'author',model:'gpt-6.2-sol',effort:'high',images:1,board_id:'one',frame:'desktop',
  frame_sha256:boards[0].frames.desktop.sha256,attachments:['a'.repeat(64)]},
 {status:'accepted',role:'author',model:'Modello locale B',images:0,board_id:'two',frame:'desktop',
  frame_sha256:'0'.repeat(64),attachments:[]}]}];
studio.studies=[{id:'a',sources:[{id:'sample',role:'inspiration',criterion:'Margine netto'}]},{id:'b',sources:[{id:'model',role:'approved_mockup'}]}];
const versions=boards.slice(0,2).map((b,i)=>({
 run_id:b.id,board_id:'one',parent:i?'one':null,sha256:b.frames.desktop.sha256,technical:'PASS',personal:null,professional:null,
 captures:[{sha256:b.frames.desktop.sha256,viewport:'1200x800',route:'/',state:'ready'}]
}));
const shot=i=>({...versions[i].captures[0],run_id:versions[i].run_id,png:pictures[versions[i].run_id+'desktop'].png});
let retry=true,reads=0,conflict=true;
const sources=boards.map((b,i)=>({
 id:b.id,client:'p',image_id:b.id+'.png',role:'inspiration',sha256:b.frames.desktop.sha256,
 origin:'Archivio locale',criterion:b.title,limits:'Solo confronto',permissions:{local:true,vision:i!==1,index:true},
 task:'Studiare il formato',relation:'Misurare la cornice'
}));
Object.assign(sources[0],{title:'La cornice',author:'Laboratorio',year:'1912',license:'Uso locale',origin:'https://example.invalid/prova'});
const method={id:'uiux-task',intent:'Seguire il percorso',criterion:'Osserva il passaggio',exceptions:'Verifica il contesto',check:'Ripeti la scelta',source:'lettura locale'};
const workspace={projects:[{id:'p',name:'Stampe'}],sessions:[{id:'s',title:'Formati'}],project_id:'p',session_id:'s',studio};
const website='https://stampe.invalid/mostra',brief='Bozza privata https://altro.invalid/';
const online=[];
let fetchingPreview=false,overlaps=0;
const local=[];
const stopped=Promise.withResolvers();
const report={page:website,sha256:'c'.repeat(64),items:[
 {kind:'social',url:'https://social.invalid/profilo',via:'link'},
 {kind:'logo',url:website+'/logo.png',via:'schema'},
 {kind:'placeholder',url:website+'/placeholder.jpg',via:'meta'},
 {kind:'graphic',url:website+'/poster.svg',via:'image'},
 {kind:'photo',url:website+'/'+'foto'.repeat(40)+'.webp',via:'image'},
 {kind:'unverified',url:website+'/placeholders/ingresso.jpg',via:'image'}
]};
const bridge=await startBridge({invoke:async({v,id,op,input})=>{
 const ok=output=>({v,id,ok:true,output});
 if(op==='workspace.get'){
  if(fetchingPreview)overlaps++;
  return ok(workspace);
 }
 if(op==='message.send'){
  online.push(input);
  workspace.studio={project_id:input.project_id,session_id:input.session_id,view:'gallery',revision:1,brief:input.text,state:'research',boards:[],studies:[],round:1,required_materials:input.required_materials,missing_materials:[...input.required_materials],surveys:[]};
  return ok(workspace.studio);
 }
 if(op==='library'){
  assert.equal(input.project_id,'p');
  const {action,id}=input.command;
  if(action==='list')return ok({sources});
  if(action==='methods')return ok({methods:[method]});
  if(action==='search')return ok({matches:[sources[2]]});
  if(action==='picture')return ok({...pictures[id+'desktop'],sha256:sources.find(s=>s.id===id).sha256});
 }
 assert.equal(op,'studio');assert.equal(input.project_id,'p');assert.equal(input.session_id,'s');
 const cmd=input.command;
 if(cmd.action==='explore'){
  local.push(cmd);
  const doc=workspace.studio;
  if(local.length>1){
   doc.explorations.push({id:'second',status:'running',request:cmd,elapsed_seconds:0,receipts:[
    {role:'director',model:'Qwen2.5-Coder-0.5B-Instruct',status:'accepted',images:0},
    {role:'author',model:'SmolVLM-256M-Instruct',status:'reserved',images:1}
   ]});
   doc.boards=[boards[0]];doc.revision++;
   await stopped.promise;
   return ok(doc);
  }
  doc.explorations=[{id:'pilot',request:cmd,status:'open',reason:'LOCAL_INVALID_DIRECTION',elapsed_seconds:7,
   receipts:[{role:'director',model:'Qwen2.5-Coder-0.5B-Instruct',status:'rejected',images:0}]}];
  doc.revision++;
  return ok(doc);
 }
 if(cmd.action==='stop_exploration'){
  local.push(cmd);
  workspace.studio.explorations.at(-1).status='cancelled';workspace.studio.revision++;
  stopped.resolve();
  return ok(workspace.studio);
 }
 if(cmd.action==='inspect_material'){
  online.push(cmd);
  if(online.length===3)return {v,id,ok:false,error:{code:'PROJECT_BUSY'}};
  if(online.length===4){
   fetchingPreview=true;
   // The preview holds the project lock across one automatic refresh.
   await new Promise(resolve=>setTimeout(resolve,2400));
   fetchingPreview=false;
  }
  return ok({...pictures.onedesktop,sha256:'f'.repeat(64)});
 }
 if(cmd.action==='accept_material'){
  online.push(cmd);
  if(online.length===5)return {v,id,ok:false,error:{code:'MATERIAL_CHANGED'}};
  workspace.studio.missing_materials=workspace.studio.missing_materials.filter(k=>k!==cmd.material.kind);
  workspace.studio.revision++;
  return ok(workspace.studio);
 }
 if(cmd.action==='survey'){
  online.push(cmd);
  if(cmd.page===website+'/nuova'){
   workspace.studio.surveys.push({page:cmd.page,sha256:'4'.repeat(64),items:[
    ...report.items.slice(-2),report.items[1],{kind:'logo',url:website+'/header.png',via:'img'},
    ...Array.from({length:9},(_,i)=>({kind:'photo',url:website+'/f'+i+'.jpg',via:'img'}))
   ]},{page:website+'/sala',sha256:'5'.repeat(64),items:[report.items[1],{kind:'photo',url:website+'/sala.jpg',via:'img'}]});
  }else workspace.studio.surveys.push(report);
  workspace.studio.revision++;
  workspace.studio.required_materials.push(...cmd.required_materials||[]);
  workspace.studio.missing_materials.push(...cmd.required_materials||[]);
  return ok(workspace.studio);
 }
 if(cmd.action==='contrast'){
  const first=studio.revision===1;
  assert.deepEqual(cmd,{action:'contrast',revision:studio.revision,assessment:{
   ...contrast(0,1),author:'user',verdict:first?'distinct':'variant',
   evidence:'Bordo largo',effect:'Guida lo sguardo',next_question:first?'':'Come cambia la scala?'
  }});
  if(conflict){
   conflict=false;
   return {v,id,ok:false,error:{code:'CONTRAST_CONFLICT',detail:'CONTRAST_CONFLICT'}};
  }
  studio.direction_groups=first?[['one','three'],['two']]:[['one','two','three']];
  studio.contrasts[0]=cmd.assessment;studio.revision++;
  return ok(studio);
 }
 if(cmd.action==='picture'){
  reads++;
  if(retry){retry=false;return {v,id,ok:false,error:{code:'PROJECT_BUSY',detail:'PROJECT_BUSY'}};}
  return ok(pictures[cmd.id+cmd.frame]);
 }
 if(cmd.action==='research'){
  assert.deepEqual(cmd.source_ids,['three','one']);assert.deepEqual(cmd.methods,['uiux-task']);
  assert.equal(cmd.question,'Come si vede la scala?');
  assert.equal(cmd.query.task,'formato');
  studio.studies.push({...cmd,sources:[sources[2],sources[0]]});studio.revision++;
  return ok(studio);
 }
 if(cmd.action==='capture')return ok(shot(cmd.run_id==='one'?0:1));
 if(cmd.action==='compare')return ok({before:shot(0),after:shot(1)});
 if(cmd.action==='diagnose'){
  assert.deepEqual(cmd,{action:'diagnose',revision:2,run_id:'two',viewport:'1200x800',sha256:shot(1).sha256,problem:'Distanza',effect:'Lettura',preserve:'Colore'});
  versions[1].diagnosis=cmd;studio.state='revision_requested';studio.revision++;return ok(studio);
 }
 if(cmd.action==='restore'){
  assert.deepEqual(cmd,{action:'restore',revision:3,run_id:'one',reason:'Più chiaro'});
  studio.state='review';studio.active_version='one';studio.revision++;return ok(studio);
 }
 throw Error('Unexpected command');
}});
try{
 await page.goto(bridge.url);
 await page.getByRole('heading',{name:'Direzioni visive'}).waitFor();
 assert.equal(await page.locator('#brief').isVisible(),false);
 await page.waitForFunction(()=>document.querySelectorAll('#directions img').length===3);
 assert.equal(await page.locator('#directions article').count(),3);
 assert.equal(await button('Scegli Ritmo').count(),0);
 assert.equal(await button('Scegli Margini').count(),0);
 assert.equal(await button('Scegli Scala').count(),1);
 await page.getByText('Direzione 01 · 3 varianti').waitFor();
 await page.locator('.folio-detail summary').first().click();
 await page.getByText('Taglio obliquo',{exact:true}).waitFor();
 await page.getByText('Tenere il bordo libero',{exact:true}).waitFor();
 await page.getByText('Prova Codex · Prova terminata',{exact:true}).waitFor();
 await page.getByText('Composta dall’harness · gpt-6.2-sol · high · 1 allegato',{exact:true}).waitFor();
 assert.equal(await page.getByText(/Composta dall’harness · Modello locale B/).count(),0);
 assert.equal(await page.getByText('Composizione senza ricevuta locale',{exact:true}).count(),2);
 await button('Confronta').click();
 assert.equal(await page.getByText('Stessa cornice').isVisible(),false);
 await page.getByText('Parere dell’agente').click();
 await button('Chiedi un parere locale').click();
 await page.getByText(/Le due tavole desktop/).waitFor();
 await button('Annulla').click();
 assert.equal(local.length,0);
 await page.getByText('Stessa cornice').waitFor();
 await button('Mobile').click();
 await button('Componi Mobile · Ritmo').click();
 await page.getByText(/La tavola desktop e i materiali/).waitFor();
 await button('Annulla').click();
 assert.equal(local.length,0);
 assert.equal(await button('Valuta la coppia').count(),0,'mobile inspection is not the bound desktop opinion');
 await page.getByText('Parere dell’agente',{exact:true}).click();
 await page.getByText('Il parere riguarda soltanto le due tavole desktop.').waitFor();
 await button('Apri le tavole desktop').click();
 await page.getByAltText('Margini · Desktop',{exact:true}).waitFor();
 await page.getByAltText('Ritmo · Desktop',{exact:true}).waitFor();
 await button('Valuta la coppia').click();
 const verdict=page.getByLabel('Come vedi le due tavole?');
 assert.equal(await verdict.inputValue(),'');
 await verdict.selectOption('distinct');
 await page.getByLabel('Che cosa osservi?').fill('Bordo largo');
 await page.getByLabel('Quale effetto ha?').fill('Guida lo sguardo');
 await button('Salva confronto').click();
 await page.getByText('Il giudizio è in conflitto con gli altri confronti della serie. Controlla le coppie già valutate.').waitFor();
 await button('Salva confronto').click();
 await page.getByText('Il tuo confronto · Direzioni diverse').waitFor();
 await button('Scegli Margini').waitFor();
 await button('Modifica confronto').click();
 assert.equal(await button('Chiedi un parere locale').count(),0);
 assert.equal(await page.getByLabel('Che cosa osservi?').inputValue(),'Bordo largo');
 await verdict.selectOption('variant');
 await page.setViewportSize({width:320,height:640});
 assert.ok(await page.locator('#dialog').evaluate(e=>e.scrollWidth<=e.clientWidth));
 await button('Salva confronto').click();
 const question=page.getByLabel('Quale domanda vuoi esplorare?');
 assert.ok(await question.evaluate(e=>e.validity.valueMissing));
 await question.fill('Come cambia la scala?');
 await button('Salva confronto').click();
 await page.getByText('Il tuo confronto · Varianti della stessa direzione').waitFor();
 await page.setViewportSize({width:1440,height:900});
 assert.equal(await button('Scegli Margini').count(),0);
 await page.getByLabel('Tavola destra').selectOption({label:'01.3   Scala'});
 assert.equal(await page.getByText('Parere dell’agente').count(),0);
 assert.equal(await page.getByText('Impronta superata').count(),0);
 assert.equal(await page.getByText('Bordo largo').count(),0);
 await button('Valuta la coppia').waitFor();
 assert.equal(await page.locator('#directions article').count(),2);
 for(const name of ['Interno','Interazione','Mobile','Desktop']){
  await button(name).click();
  await page.getByAltText('Scala · '+name,{exact:true}).waitFor();
 }
 for(const width of [320,390,768,1024,1440]){
  await page.setViewportSize({width,height:820});
  const [left,right]=await page.locator('#directions article').evaluateAll(nodes=>nodes.map(n=>n.getBoundingClientRect()));
  assert.ok(right.left>=left.right&&right.top===left.top);
  assert.ok(await page.locator('#directions').evaluate(e=>e.scrollWidth<=e.clientWidth));
 }
 await button('Ingrandisci Scala · Desktop').focus();
 await page.keyboard.press('Enter');
 await button('Aumenta').click();
 assert.equal(await page.locator('dialog[open] img').evaluate(i=>i.width),1500);
 await page.keyboard.press('Escape');
 await button('Galleria').click();
 assert.equal(await page.locator('#directions article').count(),3);
 const firstReads=reads;
 studio.library_revision=2;
 const repainted=page.waitForResponse(r=>r.request().postDataJSON()?.input?.command?.action==='picture');
 await button('Aggiorna').click();await repainted;await page.getByAltText('Margini · Desktop').waitFor();
 assert.ok(reads>firstReads);
 await button('Biblioteca').click();
 await page.getByAltText('Ritmo').waitFor();
 await page.getByText('Laboratorio · 1912').waitFor();
 assert.equal(await page.locator('#directions a').count(),0);
 for(const width of [320,390,768,1280]){
  await page.setViewportSize({width,height:800});
  assert.ok(await page.locator('#directions').evaluate(e=>e.scrollWidth<=e.clientWidth));
  const firstRow=await page.locator('.library-list article').evaluateAll(nodes=>nodes.filter(n=>n.offsetTop===nodes[0].offsetTop).length);
  assert.ok(firstRow>=(width>=768?3:2));
 }
 const details=button('Dettagli · La cornice');
 await details.focus();await page.keyboard.press('Enter');
 await page.getByText('Solo confronto',{exact:true}).waitFor();
 await page.getByText('Uso locale',{exact:true}).waitFor();
 assert.equal(await page.locator('.library-detail a').count(),0);
 await button('Ingrandisci La cornice').focus();await page.keyboard.press('Enter');
 await button('Aumenta').click();
 await page.keyboard.press('Escape');
 assert.equal(await page.locator('.library-detail').isVisible(),true);
 await page.keyboard.press('Escape');
 assert.ok(await details.evaluate(e=>document.activeElement===e));
 assert.equal(await button('Seleziona Ritmo').count(),0);
 await button('Seleziona Scala').click();
 await button('Seleziona La cornice').click();
 // Browsing published work must not touch the two selections or invoke an engine/provider.
 const editorial=page.locator('.pc-section'),during=[];
 const record=r=>during.push({path:new URL(r.url()).pathname,origin:new URL(r.url()).origin});
 page.on('request',record);
 try{
  await editorial.locator(':scope > summary').focus();await page.keyboard.press('Enter');
  await editorial.getByText('6 schermate disponibili.',{exact:true}).waitFor();
  assert.equal(await editorial.locator('figure').count(),6);
  assert.equal(await editorial.locator('figure button, figure [role="button"], figure input').count(),0);
  assert.equal(await editorial.locator('a').count(),0);
  await editorial.getByLabel('Mostra categoria').selectOption('narrative');
  await editorial.getByText('2 schermate disponibili.',{exact:true}).waitFor();
  const firstCredit=editorial.locator('figure summary').first();
  assert.equal((await firstCredit.textContent()).trim(),'Fonte, attribuzione e limiti di We Become What We Behold');
  await firstCredit.focus();await page.keyboard.press('Enter');
  assert.equal(await editorial.locator('a').count(),4);
  await editorial.locator(':scope > summary').focus();await page.keyboard.press('Enter');
  assert.equal(await editorial.getAttribute('open'),null);
  const own=new URL(page.url()).origin;
  // Old thumbnail lazy loading may scroll into view: assert provider isolation,
  // and rely on the exact research.source_ids check in the RPC fixture.
  assert.ok(during.every(r=>r.origin===own));
  assert.ok(during.some(r=>r.path==='/published/behold-title.png'));
 }finally{page.off('request',record);}
 await button('Biblioteca').click();
 assert.equal(await button('Seleziona La cornice').getAttribute('aria-pressed'),'true');
 await page.getByLabel('Cerca nelle note').fill('formato');await button('Cerca').click();
 await page.getByRole('heading',{name:'Riferimenti di progetto',exact:true}).waitFor();
 await page.getByText('1 riferimento del progetto',{exact:true}).waitFor();
 await button('Studia selezione').click();
 await page.getByLabel('Domanda',{exact:true}).fill('Come si vede la scala?');
 await page.getByText('Criteri facoltativi',{exact:true}).click();
 await page.getByLabel('Seguire il percorso').check();
 await button('Avvia studio').click();
 await page.getByText('Come si vede la scala?').waitFor();
 await button('Torna alle tavole').click();
 Object.assign(studio,{versions,active_version:'two',state:'review',chosen:'one',revision:2});
 studio.explorations.push({status:'completed',request:{engine:'codex_sol',max_calls:1,max_seconds:100},elapsed_seconds:12,
  receipts:[{status:'accepted',role:'developer',board_id:'one',entry_sha256:versions[1].sha256,model:'gpt-6.2-sol',effort:'high',tokens:100}]});
 await button('Aggiorna').click();await button('Versioni').click();
 await page.getByText('Verifica tecnica · PASS').waitFor();
 await page.getByText('Gusto personale · Nessun giudizio').waitFor();
 await page.getByText('Sviluppo dell’harness · gpt-6.2-sol · high',{exact:true}).waitFor();
 await page.getByText('Sessione · 3 chiamate · 92 s · 100 token registrati · conteggio incompleto',{exact:true}).waitFor();
 await button('Confronta con la tavola').click();
 await page.getByAltText('Tavola scelta · Margini').waitFor();
 await page.getByAltText('Versione 02').waitFor();
 assert.equal(await page.locator('.review-images img').count(),2);
 await button('Solo questa versione').click();
 pictures.onedesktop.sha256='f'.repeat(64);
 await button('Confronta con la tavola').click();
 await page.getByText('Cattura non verificabile.').waitFor();
 assert.equal(await page.locator('.review-images img').count(),0);
 pictures.onedesktop.sha256=boards[0].frames.desktop.sha256;
 await button('Riprova').click();
 await page.getByAltText('Tavola scelta · Margini').waitFor();
 await button('Confronta con la precedente').click();
 await page.getByAltText('Prima · Versione 01').waitFor();
 await page.getByAltText('Dopo · Versione 02').waitFor();
 assert.equal(await page.getByAltText('Tavola scelta · Margini').count(),0);
 await button('Richiedi revisione').click();
 await page.getByLabel('Problema',{exact:true}).fill('Distanza');
 await page.getByLabel('Effetto',{exact:true}).fill('Lettura');
 await page.getByLabel('Da conservare',{exact:true}).fill('Colore');
 await button('Salva diagnosi').click();
 await page.getByText('Revisione richiesta').waitFor();
 await page.getByLabel('Versione da esaminare').selectOption('one');
 assert.equal(await page.getByText('Sviluppo dell’harness · gpt-6.2-sol · high').count(),0);
 await button('Ripristina versione').click();
 await page.getByLabel('Motivo del ripristino').fill('Più chiaro');
 await button('Conferma ripristino').click();
 await page.getByText('Versione attiva · 01').waitFor();
 // A family of variants must not take the entire first row. The server may merge
 // groups out of order, so use the arrival of boards within each family.
 const many=[...boards,await board('four','Spazio','#584068',false),await board('five','Passo','#936c44',false),await board('six','Linea','#3d5253',true)];
 many[0].concept='Un margine accompagna la lettura. '.repeat(15).trim();
 workspace.studio={...studio,boards:many,chosen:null,state:'gallery',versions:[],active_version:null,
  direction_groups:[['one','three','two'],['four','six'],['five']]};
 await page.setViewportSize({width:1440,height:900});await page.reload();
 const grid=page.locator('.folio-grid');
 await grid.locator('img').nth(5).waitFor();
 const order=['Margini','Spazio','Passo','Ritmo','Linea','Scala'];
 assert.deepEqual(await grid.locator('h2').allTextContents(),order);
 assert.deepEqual(await grid.locator('.folio-number').allTextContents(),[
  'Direzione 01 · Variante 1 di 3','Direzione 02 · Variante 1 di 2','Direzione 03',
  'Direzione 01 · Variante 2 di 3','Direzione 02 · Variante 2 di 2','Direzione 01 · Variante 3 di 3'
 ]);
 const screen=async name=>{
  if(process.env.DESIGN_HARNESS_UI_EVIDENCE)await page.screenshot({path:join(process.env.DESIGN_HARNESS_UI_EVIDENCE,'groups-'+name+'.png')});
 };
 for(const width of [1440,1740,390,320]){
  await page.setViewportSize({width,height:900});
  const rows=await grid.locator('.folio-image img').evaluateAll(nodes=>nodes.map(img=>{
   const {x,y,right,bottom}=img.getBoundingClientRect();
   return {x,y,right,bottom,fit:getComputedStyle(img).objectFit};
  }));
  assert.ok(rows.every(r=>r.fit==='contain'&&r.x>=0&&r.right<=width));
  assert.equal(rows.filter(r=>r.y===rows[0].y).length,width>=1440?3:1);
  if(width>=1440)assert.ok(rows[3].y<850);
  await screen(width);
 }
 await page.setViewportSize({width:1440,height:900});
 await grid.locator('.folio-image').first().focus();
 for(const next of order.slice(1)){
  for(let i=0;i<6;i++){
   await page.keyboard.press('Tab');
   if(await grid.locator('.folio-image:focus').count())break;
  }
  assert.equal(await grid.locator('.folio-image:focus').getAttribute('aria-label'),'Ingrandisci '+next+' · Desktop');
 }
 await grid.locator('.folio-detail summary').first().click();
 await page.getByText(many[0].concept,{exact:true}).waitFor();
 await button('Mobile').click();
 await grid.locator('img').nth(2).waitFor();
 assert.deepEqual((await grid.locator('h2').allTextContents()).slice(0,3),['Margini','Linea','Scala']);
 assert.equal(await grid.locator('.folio-number').nth(1).textContent(),'Direzione 02 · Variante 2 di 2');
 workspace.studio=null;
 workspace.settings={offline:true,online_research:true};
 await page.setViewportSize({width:320,height:720});await page.reload();
 await page.locator('#brief').fill(brief);
 await button('Sito e materiali').click();
 assert.equal(await page.getByLabel('Pagina pubblica',{exact:true}).count(),0);
 await button('Annulla').click();
 workspace.settings.offline=false;
 await page.reload();await page.locator('#brief').fill(brief);
 await page.locator('#brief').press('Enter');
 const address=page.getByLabel('Pagina pubblica',{exact:true});
 await address.waitFor();
 assert.equal(await address.inputValue(),'https://altro.invalid/');
 assert.equal(await page.getByLabel('Autorizzo la lettura di questa pagina').isChecked(),false);
 assert.equal(await page.getByLabel('Logo originale').isChecked(),true);
 assert.equal(await page.getByLabel('Foto reale').isChecked(),true);
 assert.equal(online.length,0);
 await button('Annulla').click();
 assert.equal(await page.locator('#brief').inputValue(),brief);
 await page.locator('#brief').fill('Altro https://altro.invalid/private?token=segreto');
 await button('Sito e materiali').click();
 assert.equal(await address.inputValue(),'');
 await button('Annulla').click();
 await page.locator('#brief').fill(brief);
 await button('Sito e materiali').click();
 await address.fill('');
 assert.equal(await page.getByLabel('Logo originale').isChecked(),false);
 assert.equal(await page.getByLabel('Foto reale').isChecked(),false);
 await address.fill(website);
 assert.equal(await page.getByLabel('Logo originale').isChecked(),true);
 await page.getByLabel('Foto reale').uncheck();
 const site=page.getByLabel('Estendi la ricerca');
 const previews=page.getByLabel('Carica fino a 6 anteprime');
 assert.equal(await previews.isChecked(),false);
 await previews.check();
 assert.equal(await site.isChecked(),false);
 await site.check();
 await page.getByLabel('Autorizzo la lettura di questa pagina').check();
 await address.fill(website+'/altra');
 assert.equal(await previews.isChecked(),false);
 assert.equal(await site.isChecked(),false);
 assert.equal(await page.getByLabel('Autorizzo la lettura di questa pagina').isChecked(),false);
 await address.fill(website);
 await button('Invia e cerca').click();
 assert.equal(online.length,0);
 await page.getByLabel('Autorizzo la lettura di questa pagina').check();
 await button('Invia e cerca').click();
 await page.getByRole('heading',{name:'Ricerca visiva'}).waitFor();
 assert.deepEqual(online,[{project_id:'p',session_id:'s',text:brief,public_page:website,required_materials:['logo']}]);
 await button('Cerca sul sito').click();
 await address.fill(website);
 assert.equal(await page.getByLabel('Logo originale').count(),0);
 await page.getByLabel('Foto reale').check();
 await site.check();
 await page.getByLabel('Autorizzo la lettura di questa pagina').check();
 await button('Cerca metadati').click();
 await page.getByText(report.items[4].url,{exact:true}).waitFor();
 await page.getByText('Da autorizzare · Logo originale e Foto reale',{exact:true}).waitFor();
 assert.ok(await button('Prova regia locale').isDisabled());
 assert.deepEqual(online.slice(1),[{action:'survey',revision:1,page:website,confirm:true,explore_site:true,required_materials:['photo']}]);
 assert.equal(await page.locator('#directions [href],#directions [src]').count(),0);
 assert.equal(await page.locator('#directions').evaluate(e=>e.scrollWidth<=e.clientWidth),true);
 assert.equal(await page.getByText(report.items[2].url,{exact:true}).locator('..').getByRole('button').count(),0);
 const row=i=>page.getByText(report.items[i].url,{exact:true}).locator('..');
 await page.getByText('Altri riferimenti · 4').click();
 for(const i of [0,2,3])assert.equal(await row(i).getByRole('button').count(),0);
 for(const i of [1,4,5])assert.equal(await row(i).getByRole('button').count(),1);
 const preview=row(1).getByRole('button',{name:'Richiedi anteprima'});
 await preview.click();
 await page.getByText('Il progetto è occupato. Riprova tra poco.').waitFor();
 assert.equal(online.length,3);
 await preview.click();
 await row(1).getByAltText('Logo').waitFor();
 assert.equal(overlaps,0,'Workspace polling overlaps a public preview');
 const subject={revision:2,report:report.sha256,page:website,url:report.items[1].url,confirm:true};
 assert.deepEqual(online.at(-1),{action:'inspect_material',...subject});
 await row(1).getByRole('button',{name:'Ingrandisci Logo'}).click();
 await page.keyboard.press('Escape');
 await button('Autorizza uso').click();
 const dialog=page.getByRole('dialog');
 assert.equal(await dialog.getByRole('checkbox',{checked:true}).count(),0);
 assert.equal(await dialog.getByRole('checkbox').count(),3);
 const codexPermission=dialog.getByRole('checkbox',{name:/I diritti comprendono/});
 assert.equal(await codexPermission.isChecked(),false);
 await page.getByLabel('Identificativo').fill('logo-stampa');
 await page.getByLabel('Luogo e soggetto').fill('Marchio della stamperia');
 await page.getByLabel('Licenza o permesso').fill('Permesso scritto');
 await button('Rileggi e importa').click();
 assert.equal(online.length,4);
 for(const c of await dialog.getByRole('checkbox').all())await c.check();
 await button('Rileggi e importa').click();
 await page.getByText('L’immagine è cambiata. Richiedi una nuova anteprima.').waitFor();
 await button('Annulla').click();
 assert.equal(await page.locator('.material-sheet img').count(),0);
 await preview.click();
 await button('Autorizza uso').click();
 await page.getByLabel('Identificativo').fill('logo-stampa');
 await page.getByLabel('Luogo e soggetto').fill('Marchio della stamperia');
 await page.getByLabel('Licenza o permesso').fill('Permesso scritto');
 for(const c of await dialog.getByRole('checkbox').all())await c.check();
 await codexPermission.uncheck();
 await button('Rileggi e importa').click();
 await dialog.waitFor({state:'hidden'});
 assert.deepEqual(online.at(-1),{action:'accept_material',...subject,sha256:'f'.repeat(64),material:{
  id:'logo-stampa',kind:'logo',identification:'Marchio della stamperia',license:'Permesso scritto',modify:false
 }});
 await page.getByText('Da autorizzare · Foto reale',{exact:true}).waitFor();
 assert.ok(await button('Prova regia locale').isDisabled());
 await page.setViewportSize({width:1440,height:900});
 await page.getByText('Altri riferimenti · 4').click();
 await row(5).getByRole('button',{name:'Richiedi anteprima'}).click();
 await button('Autorizza uso').click();
 const kind=page.getByLabel('Tipo verificato'),modify=page.getByLabel('Il permesso comprende modifiche locali alla foto');
 assert.equal(await kind.inputValue(),'');
 await kind.selectOption('photo');await modify.check();
 await kind.selectOption('logo');
 assert.ok(await modify.isHidden());
 await kind.selectOption('photo');
 assert.equal(await modify.isChecked(),false);
 await modify.check();
 await page.getByLabel('Identificativo').fill('ingresso');
 await page.getByLabel('Luogo e soggetto').fill('Ingresso della stamperia');
 await page.getByLabel('Licenza o permesso').fill('Autorizzazione del fotografo');
 assert.equal(await codexPermission.isChecked(),false);
 for(const c of await dialog.getByRole('checkbox').all())await c.check();
 await button('Rileggi e importa').click();await dialog.waitFor({state:'hidden'});
 assert.deepEqual(online.at(-1).material,{id:'ingresso',kind:'photo',identification:'Ingresso della stamperia',license:'Autorizzazione del fotografo',modify:true,codex_vision:true});
 await page.getByText('Materiali disponibili per lo studio locale',{exact:true}).waitFor();
 assert.ok(await button('Prova regia locale').isEnabled());
 report.items.push({kind:'unverified',url:'https://third.invalid/other.jpg',via:'social'},
  {kind:'unverified',url:'https://third.invalid/another.jpg',via:'review'});
 await page.reload();
 assert.equal(await page.getByText('Immagine da post social · Da verificare',{exact:true}).count(),1);
 assert.equal(await page.getByText('Immagine da recensione · Da verificare',{exact:true}).count(),1);
 const previewStart=online.length;
 await button('Mostra 3 anteprime dal sito').click();
 await page.getByText('3 anteprime caricate',{exact:true}).waitFor();
 assert.equal(online.length-previewStart,3);
 assert.ok(online.slice(previewStart).every(c=>c.action==='inspect_material'&&c.confirm&&new URL(c.url).origin===new URL(website).origin));
 assert.deepEqual(online.slice(previewStart).map(c=>c.url).sort(),[1,4,5].map(i=>report.items[i].url).sort());
 assert.equal(await button('Autorizza uso').count(),3);
 await button('Mostra 2 anteprime da third.invalid').click();
 await page.getByText('2 anteprime caricate',{exact:true}).waitFor();
 assert.equal(online.length-previewStart,5);
 assert.ok(online.slice(-2).every(c=>c.action==='inspect_material'&&new URL(c.url).origin==='https://third.invalid'));
 assert.equal(await button('Autorizza uso').count(),5);
 const sheet=page.getByRole('region',{name:'Anteprime da verificare'});
 assert.equal(await sheet.locator('img').count(),5);
 await sheet.getByRole('button',{name:/Vai alla fonte · Immagine da recensione/}).click();
 assert.ok(await row(7).getByRole('button',{name:/Ingrandisci/}).evaluate(el=>document.activeElement===el));
 assert.equal(online.length-previewStart,5);
 for(const w of [390,320,1440]){
  await page.setViewportSize({width:w,height:820});
  assert.ok(await page.locator('#directions').evaluate(root=>root.scrollWidth<=root.clientWidth));
 }
 const secondStart=online.length;
 await button('Cerca sul sito').click();
 await address.fill(website+'/nuova');
 await site.check();
 await previews.check();
 await page.getByLabel('Autorizzo la lettura di questa pagina').check();
 await button('Cerca metadati').click();
 await page.getByText('6 anteprime caricate',{exact:true}).waitFor();
 const automatic=online.slice(secondStart+1);
 assert.equal(automatic.length,6);
 assert.equal(new Set(automatic.map(c=>c.url)).size,6);
 assert.ok(automatic.every(c=>c.action==='inspect_material'&&c.confirm&&new URL(c.url).origin===new URL(website).origin));
 assert.equal(automatic[0].url,website+'/header.png');
 assert.equal(automatic[1].url,website+'/logo.png');
 assert.equal(await sheet.locator('img').count(),6);
 assert.deepEqual(new Set(automatic.map(c=>c.report)),new Set(['4'.repeat(64),'5'.repeat(64)]));
 await page.reload();
 await page.getByRole('heading',{name:'Ricerca visiva'}).waitFor();
 assert.equal(online.length,secondStart+7);
 assert.equal(await sheet.locator('img').count(),0);
 workspace.settings.offline=true;
 await page.reload();await button('Cerca sul sito').click();
 assert.equal(await button('Cerca metadati').count(),0);
 assert.ok(await page.getByLabel('Consenti la ricerca online di riferimenti pubblici').evaluate(e=>e===document.activeElement));
 await button('Annulla').click();
 const start=button('Prova regia locale');
 await start.click();
 await dialog.locator('p').filter({hasText:/Qwen2.5-Coder-0.5B e SmolVLM-256M/}).waitFor();
 const engine=page.getByLabel('Modello locale',{exact:true});
 await engine.selectOption('qwen3_vl');
 assert.equal(await page.getByLabel('Token per risposta').inputValue(),'1536');
 assert.equal(await page.getByLabel('Token per risposta').getAttribute('max'),'2048');
 await engine.selectOption('compact');
 assert.equal(await page.getByLabel('Token per risposta').inputValue(),'512');
 const studies=page.getByLabel('Proposte massime');
 await studies.fill('6');
 await button('Avvia prova').click();
 assert.equal(local.length,0);
 await button('Annulla').click();
 await start.click();
 const revision=workspace.studio.revision;
 await engine.selectOption('qwen3_vl');
 await button('Avvia prova').click();
 await page.getByText('Regia locale · Prova incompleta',{exact:true}).waitFor();
 await page.getByText(/Il modello non ha prodotto una direzione valida/).waitFor();
 assert.deepEqual(local,[{action:'explore',revision,engine:'qwen3_vl',max_studies:2,max_calls:3,max_seconds:600,max_new_tokens:1536}]);
 assert.equal(await page.locator('.folio-grid article').count(),0);
 await page.setViewportSize({width:320,height:720});await start.click();
 await engine.selectOption('compact');
 await studies.fill('3');
 await page.getByLabel('Tempo massimo in secondi').fill('140');
 await page.getByLabel('Token per risposta').fill('234');
 await button('Avvia prova').click();
 const stop=button('Ferma prova');
 await stop.waitFor({timeout:5500});
 await page.locator('.folio-grid article img').first().waitFor();
 await page.getByText(/SmolVLM-256M-Instruct.*1 immagine/).waitFor();
 assert.equal(local.length,2);
 assert.deepEqual(local.at(-1),{action:'explore',revision:revision+1,max_studies:3,max_calls:4,max_seconds:140,max_new_tokens:234});
 assert.equal(await stop.isEnabled(),true);
 assert.equal(await page.locator('#directions').evaluate(e=>e.scrollWidth<=e.clientWidth),true);
 await page.reload();await stop.waitFor();
 await stop.click();
 await page.getByText('Regia locale · Prova fermata').waitFor();
 assert.deepEqual(local.slice(2),[{action:'stop_exploration',id:'second'}]);
 assert.equal(await stop.count(),0);
 workspace.studio.studies=[{id:'a',question:'Già composta',sources:[]},{id:'rest',question:'Studio aperto',sources:[]}];
 await page.reload();await button('Brief e ricerca').click();
 const resume=button('Componi questo studio');
 assert.equal(await resume.count(),1);
 await resume.click();
 await page.getByText('Una chiamata per lo studio salvato. Fonti e ipotesi restano invariate.').waitFor();
 assert.equal(await page.getByLabel('Proposte massime').count(),0);
 await button('Avvia prova').click();
 await page.getByText('Regia locale · In corso',{exact:true}).waitFor();
 assert.equal(local.at(-1).study_id,'rest');
 assert.equal(local.at(-1).max_calls,1);
 assert.equal(local.at(-1).max_studies,1);
 assert.deepEqual(errors,[]);
}finally{stopped.resolve();await browser.close();await bridge.close();}
