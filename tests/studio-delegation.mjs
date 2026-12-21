// Real Rust/SQLite and, only for the explicit slow cases, its bundled static browser worker.
import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdtempSync,mkdirSync,readFileSync,readdirSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {setTimeout as sleep} from 'node:timers/promises';

const phase=process.argv[2]||'quick';
assert.ok(['quick','positive','reached-positive','tie','open','inconclusive-contrast','missing-worker','revoke-race'].includes(phase));
const bin=process.env.DESIGN_HARNESS_BIN,resources=process.env.DESIGN_HARNESS_RESOURCES;
assert.ok(bin&&resources&&process.env.DELEGATION_TEST_PARENT,'CLI, trusted installed resources and explicit scratch directory required');
const temp=mkdtempSync(join(resolve(process.env.DELEGATION_TEST_PARENT),'a04-'+phase+'-'));
const env={PATH:process.env.PATH,LANG:'C.UTF-8',TZ:'UTC',DESIGN_HARNESS_HOME:join(temp,'app'),DESIGN_HARNESS_RESOURCES:resources};
for(const key of ['DESIGN_HARNESS_CHROMIUM','PLAYWRIGHT_BROWSERS_PATH','SYSTEMROOT','LOCALAPPDATA'])if(process.env[key])env[key]=process.env[key];
for(const d of ['home','tmp'])mkdirSync(join(temp,d),{mode:0o700});
env.HOME=join(temp,'home');env.TMPDIR=join(temp,'tmp');
const sha=b=>createHash('sha256').update(b).digest('hex');
const ops=[];
let idx=0;
function envelope(op,input){return JSON.stringify({v:1,id:'a04-'+(++idx),op,input});}
function decode(op,input,expected,x){assert.equal(x.status,0,x.stderr??''); const r=JSON.parse(x.stdout);
 ops.push({op,action:input.command?.action??null,ok:r.ok,error:r.error?.code??null});
 if(expected==='parse'){assert.equal(r.ok,false);assert.match(r.error.detail,/unknown field/i);return;}
 if(expected){assert.equal(r.ok,false,JSON.stringify(r));assert.equal(r.error.code,expected);return;}
 assert.equal(r.ok,true,JSON.stringify(r));return r.output;
}
function rpc(op,input,expected,extra={}){return decode(op,input,expected,spawnSync(bin,['ui'],{cwd:temp,env:{...env,...extra},encoding:'utf8',input:envelope(op,input),timeout:280000,maxBuffer:40<<20}));}
function asyncRpc(op,input){const child=spawn(bin,['ui'],{cwd:temp,env,stdio:['pipe','pipe','pipe']});const stdout=[],stderr=[];
 child.stdout.on('data',x=>stdout.push(x));child.stderr.on('data',x=>stderr.push(x));child.stdin.end(envelope(op,input));
 const promise=new Promise((res,rej)=>{child.on('error',rej);child.on('close',status=>{try {res(decode(op,input,null,{status,stdout:Buffer.concat(stdout).toString(),stderr:Buffer.concat(stderr).toString()}));}catch(e){rej(e);}});});
 promise.catch(()=>{});return promise;
}
const fnv=given=>({width:given[0],height:given[1]});
const screens=[[1440,900],[390,844],[900,670],[970,690]];
const frames=['desktop','mobile','interior','interaction'];
function layout(side,i){const [w,h]=screens[i];return {...fnv(screens[i]),layers:[
 {type:'rect',x:0,y:0,width:w,height:h,fill:side?'#efe2c7':'#eadedf'},
 {type:'rect',x:20+side*87,y:30+i*15,width:134+i*8,height:60+i*6,fill:'#164b42'},
 {type:'rect',x:35+side*69,y:104+i*69,width:201-i*7,height:45+i*25,fill:side?'#563019':'#4e3659'},
 ]};}
const plan=[{action:'click',role:'link',name:'Apri la scheda'},{action:'expectURL',value:'/#scheda'},
 {action:'expectVisible',role:'heading',name:'Scheda tecnica'}];
function setup(alias,cliOptions=[]){
 const project=join(temp,alias);mkdirSync(project,{mode:0o700});writeFileSync(join(project,'local-source.txt'),'sorgente fixture; invariata\n');
 let ids,d;
 if(cliOptions.length){
  const cli=spawnSync(bin,['create','--project',project,'--text','Archivio immaginario.','--offline',...cliOptions,'--json'],{cwd:temp,env,encoding:'utf8'});
  assert.equal(cli.status,3,cli.stdout);d=JSON.parse(cli.stdout);ids={project_id:d.project_id,session_id:d.session_id};
 }else{
  const p=rpc('project.create',{name:alias,path:project});rpc('settings.update',{...p,offline:true,allow_remote:false,online_research:false});
  ids=rpc('session.create',{...p,title:'Doppia direzione sintetica'});d=rpc('message.send',{...ids,text:'Scegli una scheda in un archivio di stampe immaginario.'});
 }
 const call=(command,expected,extra)=>rpc('studio',{...ids,command},expected,extra);
 const live=()=>call({action:'get'});
 for(let k=0;k<2;k++){
  const key=k?'stampa a elenco':'stampa con indice';
  d=call({action:'research',revision:d.revision,question:`Come recuperare ${key}?`,query:{task:key},source_ids:[]});
  const study=d.studies.at(-1);
  d=call({action:'compose',revision:d.revision,study_id:study.id,title:'Banco '+k,concept:'Criterio '+key,
   preserve:'Carattere leggibile nella scheda',behavior:'Apri la scheda dal riquadro',observations:[],layout:layout(k,0)});
  const id=d.boards.at(-1).id;
  for(let i=1;i<4;i++)d=call({action:'extend',revision:d.revision,id,frame:frames[i],layout:layout(k,i)});
 }
 const [a,b]=d.boards;
 d=call({action:'contrast',revision:d.revision,assessment:{first:a.id,second:b.id,first_sha256:a.frames.desktop.sha256,second_sha256:b.frames.desktop.sha256,
  author:'user',verdict:'distinct',evidence:'Indice a sinistra a fronte dell’elenco sulla destra.',effect:'Il gesto trova prima il pannello nel primo trattamento.'}});
 d=call({action:'plan',revision:d.revision,steps:plan});
 return {call,live,ids,project,boards:[a,b],d};
}
function draft(id,kind){
 if(phase==='reached-positive'){
  const fixture=readFileSync(new URL('../workers/browser/test/fixtures/reached-panel.html',import.meta.url),'utf8');
  const styles=fixture.match(/<style>([\s\S]*?)<\/style>/)?.[1];
  assert.ok(styles);
  const html=fixture.replace(/<style>[\s\S]*?<\/style>/,'<link rel="stylesheet" href="styles.css">');
  return {board_id:id,html:kind==='fail'?html:html.replace('<button type="button"></button>','<button type="button">Stampa la scheda</button>'),styles};
 }
 const go=kind==='open'?'Apri più tardi':'Apri la scheda';
 // The confirmed locator is identical for the passing flow and the blocked-a11y variant.
 const blocker=kind==='fail'?'<a class="slot" href="#scheda"></a>':'<a class="slot" href="#scheda">Nota per la scheda</a>';
 const word=kind==='alternate'?'Carta e laboratorio':'Stampe e misure';
 const html=`<!doctype html><html lang="it"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Archivio stampe</title><link rel="stylesheet" href="styles.css"><main><h1>${word}</h1><p>Elenco di verifica fittizio.</p><a href="#scheda">${go}</a>${blocker}<section id="scheda"><h2>Scheda tecnica</h2><p>Carta opaca.</p></section></main></html>`;
 // Preserve the original unresolved comparison verbatim as a negative control.
 // Both contenders always receive the same CSS; the positive link may wrap without clipping.
 const slot=phase==='inconclusive-contrast'?'display:block;width:8em;height:2em;margin-top:8px':'display:block;min-height:44px;line-height:1.5;margin-block:12px';
 return {board_id:id,html,styles:`body{background:#fffaf0;color:#181917;font:18px system-ui}main{max-width:45em;margin:2em auto;padding:1em}.slot{${slot}}a{color:#192263}section{display:none}section:target{display:block}`};
}
function pins(ds){return ds.map(({board_id,html,styles})=>({board_id,html_sha256:sha(html),styles_sha256:sha(styles)}));}
function arm(c,drafts){const result=c.call({action:'arm_delegation',revision:c.live().revision,confirm:true,drafts:pins(drafts)});assert.equal(result.delegation_armed,true);assert.equal(result.chosen,null);return result;}
function develop(c,grant,ds,opts){return c.call({action:'develop_delegated',revision:grant.revision,drafts:ds},undefined,opts);}
function db(c,count){
 const db=new DatabaseSync(join(env.DESIGN_HARNESS_HOME,'vaults',sha(c.project),'project.sqlite'),{readOnly:true});
 try{
  const r=db.prepare('SELECT id,cfg,deadline,mode,state FROM runs WHERE session_id=?').all(c.ids.session_id);
  assert.equal(r.length,count);const doc=JSON.parse(db.prepare('SELECT document FROM studios WHERE session_id=?').get(c.ids.session_id).document);
  assert.equal(doc.versions.length,count);
  assert.deepEqual(readdirSync(c.project),['local-source.txt']);assert.equal(readFileSync(join(c.project,'local-source.txt'),'utf8'),'sorgente fixture; invariata\n');
  return {runs:r,doc};
 }finally{db.close();}
}
const c=setup('progetto');
const ds=[draft(c.boards[0].id,'pass'),draft(c.boards[1].id,phase==='tie'?'alternate':phase==='open'?'open':'fail')];
let result={phase};
if(phase==='quick'){
 c.call({action:'develop_delegated',revision:c.d.revision,drafts:ds},'DELEGATION_NOT_ARMED');
 c.call({action:'arm_delegation',revision:c.d.revision,confirm:false,drafts:pins(ds)},'DELEGATION_CONFIRM_REQUIRED');
 c.call({action:'arm_delegation',revision:c.d.revision,confirm:true,drafts:pins(ds),selected_by:'system'},'parse');
 let g=arm(c,ds);
 c.call({action:'develop_delegated',revision:g.revision,drafts:[ds[0],{...ds[1],styles:ds[1].styles+'/*different CSS*/'}]},'DELEGATION_CONSENT_STALE');
 c.call({action:'note',revision:g.revision,id:c.boards[0].id,frame:'desktop',text:'Annotazione dopo il consenso.'});
 c.call({action:'develop_delegated',revision:g.revision,drafts:ds},'STALE_STUDIO');
 c.call({action:'develop_delegated',revision:c.live().revision,drafts:ds},'DELEGATION_CONSENT_STALE');
 g=arm(c,ds);
 const cancelled=c.call({action:'revoke_delegation',revision:g.revision});assert.equal(cancelled.delegation_armed,false);
 c.call({action:'develop_delegated',revision:cancelled.revision,drafts:ds},'DELEGATION_NOT_ARMED');
 g=arm(c,ds);
 const rejected=c.call({action:'reject_all',revision:g.revision,reason:'Ricerca di una composizione più adatta.'});
 assert.equal(rejected.round,g.round+1);assert.equal(rejected.delegation_armed,false);
 c.call({action:'develop_delegated',revision:rejected.revision,drafts:ds},'DELEGATION_NOT_ARMED');
 assert.equal(db(c,0).doc.delegation_attempt,undefined);
 const manual=setup('decisione-manuale');
 const m=manual.call({action:'choose',revision:manual.d.revision,id:manual.boards[1].id});
 assert.equal(m.chosen,manual.boards[1].id);assert.equal(m.selected_by,'user');assert.equal(db(manual,0).doc.delegation,undefined);
 const strict=setup('strict-network',['--no-network']);
 const strictDrafts=strict.boards.map(b=>draft(b.id,'pass'));
 strict.call({action:'arm_delegation',revision:strict.d.revision,confirm:true,drafts:pins(strictDrafts)},'NETWORK_ISOLATION_UNVERIFIED');
 const strictDb=db(strict,0).doc;assert.equal(strictDb.delegation,undefined);assert.equal(strictDb.delegation_attempt,undefined);
 const short=setup('strict-budget',['--max-minutes','1']);
 const shortDrafts=short.boards.map(b=>draft(b.id,'pass'));
 short.call({action:'arm_delegation',revision:short.d.revision,confirm:true,drafts:pins(shortDrafts)},'DELEGATION_UNSUPPORTED_SCOPE_OR_LIMITS');
 const shortDb=db(short,0).doc;assert.equal(shortDb.delegation,undefined);assert.equal(shortDb.delegation_attempt,undefined);
 const prof=setup('professional-reference',['--require-professional-reference']);
 const profDrafts=prof.boards.map(b=>draft(b.id,'pass'));
 prof.call({action:'arm_delegation',revision:prof.d.revision,confirm:true,drafts:pins(profDrafts)},'DELEGATION_UNSUPPORTED_SCOPE_OR_LIMITS');
 assert.equal(db(prof,0).doc.delegation_attempt,undefined);
 result={...result,manual_default:true,strict_network_denied_without_reservation:true,short_budget_denied_without_reservation:true,professional_reference_guarded:true};
}else if(phase==='revoke-race'){
 const g=arm(c,ds);
 const pending=asyncRpc('studio',{...c.ids,command:{action:'develop_delegated',revision:g.revision,drafts:ds}});
 let row;
 for(let i=0;i<70;i++){row=c.live();if(row.revision===g.revision+1)break;await sleep(50);}
 assert.equal(row.revision,g.revision+1);assert.equal(row.chosen,null);
 c.call({action:'develop_delegated',revision:row.revision,drafts:ds},'DELEGATION_ROUND_ALREADY_ATTEMPTED');
 const revoked=c.call({action:'revoke_delegation',revision:row.revision});assert.equal(revoked.delegation_armed,false);
 const out=await pending;assert.equal(out.state,'decision_required');assert.equal(out.reason,'DELEGATION_CONTEXT_CHANGED');
 const reopened=c.live();assert.equal(reopened.delegation_attempted,true);assert.equal(reopened.delegation_reason,'DELEGATION_REVOKED');
 const state=db(c,0); assert.equal(state.doc.delegation,undefined);assert.equal(state.doc.delegation_attempt.round,g.round);
 result={...result,reason:out.reason,retained_reservation:true};
}else{
 const g=arm(c,ds);
 const chosen=develop(c,g,ds,phase==='missing-worker'?{DESIGN_HARNESS_CHROMIUM:join(temp,'no-browser')}:undefined);
 if(phase==='positive'||phase==='reached-positive'){
  assert.equal(chosen.selected_by,'system',`No private selection: ${chosen.state??'unknown'} (${chosen.reason??'no reason'})`);assert.equal(chosen.chosen,c.boards[0].id);
  assert.equal(chosen.active_version,chosen.versions[0].run_id);assert.equal(chosen.versions[0].sha256,sha(ds[0].html));
  const x=db(c,1);const run=x.runs[0],config=JSON.parse(run.cfg);const evidence=config.studio_snapshot.delegated_evidence;
  assert.equal(config.allow_remote,false);assert.equal(config.offline,true);assert.equal(run.mode,'verify');
  assert.equal(run.deadline,evidence.common_deadline);assert.equal(evidence.common_deadline,x.doc.delegation_attempt.deadline);
  assert.equal(evidence.proof.length,2);assert.equal(evidence.proof.find(x=>x.board_id===c.boards[0].id).checks.every(v=>v.decision==='pass'),true);
  const loser=evidence.proof.find(x=>x.board_id===c.boards[1].id).checks;
  if(phase==='reached-positive'){
   assert.deepEqual(evidence.required_audits,['opening','reached']);
   assert.equal(loser.length,2);
   assert.ok(loser.every(v=>v.checked_steps===plan.length&&v.hard_failure==='serious_or_critical_axe'
    &&v.audit_findings.every(f=>f.phase==='reached')
    &&v.audit_findings.some(f=>f.rule==='button-name'&&f.count===1)));
  }else assert.ok(loser.some(v=>v.hard_failure==='serious_or_critical_axe'&&v.audit_findings.some(f=>f.rule==='link-name'&&f.phase==='opening'&&f.count>0)));
  assert.equal(x.doc.delegation,undefined);assert.equal(chosen.versions[0].technical,'PASS');assert.equal(chosen.versions[0].captures.length,6);
  const vault=join(env.DESIGN_HARNESS_HOME,'vaults',sha(c.project));
  const manifest=JSON.parse(readFileSync(join(vault,'blobs',config.studio_snapshot.digest)));
  assert.deepEqual(manifest.files,{'index.html':sha(ds[0].html),'styles.css':sha(ds[0].styles)});
  const ro=new DatabaseSync(join(vault,'project.sqlite'),{readOnly:true});
  try{const kinds=ro.prepare('SELECT kind FROM events WHERE run_id=?').all(run.id).map(x=>x.kind);
   assert.ok(kinds.length>0);assert.ok(kinds.every(x=>!String(x).startsWith('provider')&&x!=='reserved'));
   if(phase==='reached-positive'){
    const rows=ro.prepare("SELECT id,digest FROM artifacts WHERE run_id=? AND id GLOB '*-flow-*'").all(run.id);
    assert.ok(rows.length>=6);
    for(const row of rows){
     const read=JSON.parse(readFileSync(join(vault,'blobs',row.digest)));
     assert.equal(read.flowPassed,true);
     assert.equal(read.reachedAudit.stepIndex,plan.length-1);
     assert.equal(read.reachedAudit.finalRouteSha256,read.subject.finalRouteSha256);
     assert.deepEqual(read.reachedAudit.report.violations,[]);
     assert.deepEqual(read.reachedAudit.report.incomplete,[]);
     assert.equal(read.network.blocked,0);
    }
   }
  }finally{ro.close();}
  result={...result,receipt:evidence,post_checks:chosen.versions[0].technical,captures:6};
 }else{
  assert.equal(chosen.state,'decision_required');assert.equal(chosen.reason,phase==='tie'?'DELEGATION_NO_UNIQUE_PASS':'DELEGATION_EVIDENCE_INCOMPLETE');
  const reopened=c.live();assert.equal(reopened.delegation_attempted,true);assert.equal(reopened.delegation_reason,chosen.reason);
  assert.equal(reopened.delegation_armed,false);assert.equal(reopened.delegation,undefined);assert.equal(reopened.delegation_attempt,undefined);
  const x=db(c,0);assert.equal(x.doc.chosen,null); assert.equal(x.doc.delegation_attempt.round,g.round);
  c.call({action:'develop_delegated',revision:c.live().revision,drafts:ds},'DELEGATION_ROUND_ALREADY_ATTEMPTED');
  c.call({action:'arm_delegation',revision:c.live().revision,confirm:true,drafts:pins(ds)},'DELEGATION_ROUND_ALREADY_ATTEMPTED');
  result={...result,reason:chosen.reason,retained_reservation:true};
 }
}
writeFileSync(join(temp,'receipt.json'),JSON.stringify({...result,operations:ops,cli_sha256:sha(readFileSync(bin))},null,2)+'\n',{mode:0o600});
console.log(JSON.stringify({ok:true,phase,ops:ops.length,receipt:join(temp,'receipt.json')}));
