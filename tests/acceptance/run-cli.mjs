// Run from a native build or installed archives with a fresh throwaway data directory.
import assert from 'node:assert/strict';
import path from 'node:path';import os from 'node:os';
import {fileURLToPath} from 'node:url';import {spawnSync} from 'node:child_process';
import fs from 'node:fs/promises';import {cases} from './flows.mjs';
const binary=process.env.DESIGN_HARNESS_BIN;if(!binary||!path.isAbsolute(binary))throw Error('Set DESIGN_HARNESS_BIN to the trusted native build');
const tmp=await fs.mkdtemp(path.join(os.tmpdir(),'design-harness accettazione è '));
const dir=fileURLToPath(new URL('./facts/',import.meta.url));
const env={...process.env,DESIGN_HARNESS_HOME:path.join(tmp,'dati'),PATH:path.dirname(process.execPath)+path.delimiter+process.env.PATH};
const keep=!!process.env.DESIGN_HARNESS_KEEP_TESTS;
const external=process.argv.includes('--external-assets');
const records=[];function run(args,input,expected=0){
 const r=spawnSync(binary,args,{encoding:'utf8',input,env,timeout:180000,maxBuffer:2*1024*1024});
 if(r.error)throw r.error;const j=JSON.parse(r.stdout);
 if(r.status!==expected)throw Error('Unexpected outcome for '+args[0]+': '+JSON.stringify(j).slice(0,1200)+'; code='+r.status);
 return j;
}
function ui(op,input={}){const j=run(['ui'],JSON.stringify({v:1,id:'qa',op,input}));assert.equal(j.ok,true,JSON.stringify(j));return j.output;}
try{
 const doc=run(['doctor','--json']);assert.equal(doc.metered_calls,0);assert.equal(doc.worker_compiled,true);assert.equal(doc.seed_records,90);
 assert.equal(ui('workspace.get').projects.length,0);
 const pr=ui('project.create',{name:'Progetto prova'}),sid=ui('session.create',{project_id:pr.project_id,title:'Sessione prova'});
 const w=ui('workspace.get',{project_id:pr.project_id,session_id:sid.session_id});assert.equal(w.session_id,sid.session_id);assert.equal(w.projects.length,1);
 const researchProject=path.join(tmp,'Ricerca');await fs.mkdir(researchProject);
 const research=run(['research','--project',researchProject,'--text','Trovare il prossimo servizio fotografico sul telefono','--offline','--json']);assert.equal(research.verdict,'INFO');
 const css=await fs.readFile(path.join(dir,'style.css'),'utf8');
 for(const [id,file,steps] of cases){
  const proj=path.join(tmp,id);await fs.mkdir(proj);
  let html=await fs.readFile(path.join(dir,file.split('#')[0]),'utf8'),js='';
  if(external){
   await fs.writeFile(path.join(proj,'style.css'),css);
   html=html.replace(/<script>([\s\S]+?)<\/script>/,(_,source)=>{js=source;return '<script src="flow.js"></script>';});
   if(js)await fs.writeFile(path.join(proj,'flow.js'),js);
  }else{html=html.replace('<link rel="stylesheet" href="style.css">','<style>'+css+'</style>');}
  await fs.writeFile(path.join(proj,'index.html'),html);
  const local=steps.map(s=>s.action==='expectURL'?{...s,value:s.value.replace('/'+file.split('#')[0],'/')}:s);
  if(id==='T5')local.unshift({action:'click',role:'link',name:'Dettaglio edizione verde'});
  const flow=path.join(tmp,id+'-flow.json');await fs.writeFile(flow,JSON.stringify({steps:local}));
  const args=['verify','--project',proj,'--flow',flow,'--json'];const r=run(args);assert.equal(r.verdict,'PASS',JSON.stringify(r));
  const evidence=run(['report','--run',r.run_id,'--project',proj,'--json']);assert.ok(evidence.decision||evidence.verdict||evidence.result,JSON.stringify(evidence));
  const status=run(['status','--run',r.run_id,'--project',proj,'--json']);assert.equal(status.calls,0);assert.equal(status.verdict,'PASS');assert.equal(await fs.readFile(path.join(proj,'index.html'),'utf8'),html);
  records.push({case:id,passed:true,verdict:r.verdict,provider_calls:status.calls});
  if(id==='T5'){
   const filename=external?'flow.js':'index.html',good=external?js:html,bad=good.replace('SKU P14','SKU ERRATO');assert.notEqual(bad,good);
   await fs.writeFile(path.join(proj,filename),bad);
   const broken=run(args,undefined,1);assert.equal(broken.verdict,'FAIL');
   assert.equal(await fs.readFile(path.join(proj,filename),'utf8'),bad);
   await fs.writeFile(path.join(proj,filename),good);assert.equal(run(args).verdict,'PASS');
   records.push({case:'T5-broken-and-corrected',failedThenPassed:true,scope:'read-only verify; independent restore exercised in store tests'});
  }
  console.log(id+' browser and CLI PASS');
 }
 console.log(JSON.stringify({version:doc.version,node:process.version,platform:process.platform,arch:process.arch,externalAssets:external,records,scope:'native verify/doctor/research/UI IPC, local fixtures, no provider generation or account used'},null,2));
}finally{if(!keep)await fs.rm(tmp,{recursive:true,force:true});else console.log('Private local evidence retained: '+tmp);}
