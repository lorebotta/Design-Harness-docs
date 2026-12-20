// Real CLI, Chromium, SQLite and export, with a first-party inference-wire fixture.
// No account, external provider, network listener, Work/Codex or Ollama port use.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import fs from 'node:fs/promises';
import {createHash} from 'node:crypto';
import os from 'node:os';
import path from 'node:path';

const binary=process.env.DESIGN_HARNESS_BIN;
if(process.platform!=='linux'||!binary||!path.isAbsolute(binary)||!process.env.DESIGN_HARNESS_CHROMIUM)throw Error('Use the native Linux CLI and the exact installed Chromium.');
assert.match(process.execPath,/^\S+$/,'Fixture interpreter path cannot contain whitespace');
const root=await fs.mkdtemp(path.join(os.tmpdir(),'dh-review-ledger-'));
const sha=data=>createHash('sha256').update(data).digest('hex');
const steps=[{action:'click',role:'button',name:'Apri'},{action:'expectText',role:'status',name:'Riepilogo',value:'Carrello aperto'}];
const page=i=>{
 const body='<h1>Ordini</h1><p>Apri il riepilogo del carrello.</p><button onclick="document.getElementById(\'esito\').hidden=false">Apri</button><p id="esito" role="status" aria-label="Riepilogo" hidden>Carrello aperto</p>';
 return '<!doctype html><html lang="it"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Ordini</title><style>body{margin:0;color:#171c20;background:#fff;font:18px/1.5 system-ui}main,nav{max-width:65rem;margin:auto;padding:1rem}button{padding:1rem;font:inherit}a{color:#19344f}.hero{background:#e8f4fa}</style></head><body>'+
 (i?'<header><nav aria-label="Principale"><a href="#contenuto">Catalogo</a></nav></header><main id="contenuto"><section class="hero">'+body+'</section></main>':'<main>'+body+'</main>')+'</body></html>';
};

function wireFixture({mode,steps,pages,log}){
 const assert=require('node:assert/strict'),fs=require('node:fs'),args=process.argv.slice(2);
 if(args[0]==='auth'){assert.deepEqual(args,['auth','status']);console.log(JSON.stringify({loggedIn:true,authMethod:'claude.ai'}));return;}
 assert.equal(args[0],'-p');
 const props=JSON.parse(args[args.indexOf('--json-schema')+1]).properties;
 const prompt=fs.readFileSync(0,'utf8');
 // This qualifier is intentionally absent from the model's frozen task summary.
 const qualifier='edizione-del-portico';
 if(props.directions||props.candidates)assert(prompt.includes(qualifier),'lost original art direction');
 if(props.choice)assert(!prompt.includes(qualifier),'blind critic received author text');
 let kind,val;
 if(props.steps){
   kind='brief';val={goal:'Aprire il carrello',task:'Aprire il riepilogo',facts:['Il pulsante si chiama Apri'],unknowns:[],steps};
 }else if(props.directions){
   kind='concepts';val={directions:[0,1].map(i=>({id:'i'+i,thesis:'Ordini '+i,hierarchy:'Azione '+i,navigation:'Percorso '+i,space:'Area '+i,interaction:'Compito '+i,tradeoff:'Rischio '+i})),shortlist:['i0','i1']};
 }else if(props.candidates){
   kind='generate';val={candidates:pages.map((html,i)=>({title:'Opzione '+i,thesis:'Ordini '+i,hierarchy:i?'azioni prima':'compiti prima',navigation:i?'menu visibile':'azione diretta',space:i?'contenuto a regioni':'sequenza lineare',interaction:i?'vai al contenuto':'apri dal compito',html}))};
 }else if(props.choice){
   kind='review';const blocks=JSON.parse(prompt).message.content;
   assert.deepEqual(blocks.map(x=>x.type).sort(),['image','image','image','image','text'],
     'blind review must not attach an extra document, message or embedding of the request');
   for(const image of blocks.filter(x=>x.type==='image')){
     assert.equal(image.source.media_type,'image/png');
     const png=Buffer.from(image.source.data,'base64');
     assert.equal(png.readUInt32BE(0),0x89504e47);
     assert(!png.includes(Buffer.from(qualifier)),'appended raw request metadata inside screenshot');
   }
   const p=blocks.find(x=>x.type==='text').text;
   const sentinel='Exact public pair and frozen goal: ';
   const {pair,product_goal,goal}=JSON.parse(p.slice(p.indexOf(sentinel)+sentinel.length));
   assert.equal(product_goal,'Aprire il carrello');assert.equal(goal,'Aprire il riepilogo');
   const previous=fs.readFileSync(log,'utf8').trim().split('\n').filter(k=>k==='review').length;
   const side=previous?'right':'left';
   const [l,r]=[pair.left.find(x=>x.viewport[0]===390).alias,pair.right.find(x=>x.viewport[0]===390).alias];
   const sameSide=side==='left'?l:r;
   const risk= mode==='legacy'?'Fixture legacy: nessuna nota strutturata.':{summary:'Controllo qualitativo del candidato, senza punteggio.',comparison:{visual_character:{leans:side==='left'?'right':'left',observation:'Il titolo occupa una fascia di colore.'},task_affordance:null},findings:[
      {side,dimension:'composition',status:'observed',severity:'advisory',proof:sameSide,observation:'Il titolo e il pulsante occupano la stessa regione di contenuto.',impact:'La priorità di azione va confrontata da tastiera.',change:'Rendere il raggruppamento del riepilogo più esplicito.',retest:'A 390 px, aprire Apri il carrello e verificare che compaia Carrello aperto in Riepilogo.'},
      {side,dimension:'interaction',status:'not_observable',severity:'not_applicable',proof:null,observation:'Gli appunti visivi non provano il ritorno del focus.',impact:'',change:'',retest:'Provare con tastiera, richiudere e osservare il ritorno del focus.'},
      {side,dimension:'identity',status:'observed',severity:'minor',proof:'unknown-alias',observation:'Osservazione da scartare.',impact:'Ipotesi.',change:'Non applicare.',retest:'Verifica.'}
   ]};
   val={pair:pair.pair,choice:side,criterion:'Azione del carrello visibile a 390 px.',proof:[l,r],risk,confidence:'medium'};
 }else throw Error('Unexpected schema');
 fs.appendFileSync(log,kind+'\n');
 console.log(JSON.stringify({type:'result',subtype:'success',is_error:false,structured_output:val,usage:{input_tokens:17,output_tokens:9}}));
}

async function runCase(mode){
 const base=path.join(root,mode),project=path.join(base,'source'),home=path.join(base,'state'),profile=path.join(base,'no-account'),exec=path.join(base,'bin'),log=path.join(base,'calls.txt');
 await Promise.all([project,home,profile,exec].map(p=>fs.mkdir(p,{recursive:true})));
 const simulated=path.join(exec,'claude');
 const source='#!'+process.execPath+'\n('+wireFixture.toString()+')('+JSON.stringify({mode,log,steps,pages:[page(0),page(1)]})+');\n';
 await fs.writeFile(simulated,source,{mode:0o700});
 const env={...process.env,PATH:[exec,path.dirname(process.execPath),process.env.PATH].join(path.delimiter),
   DESIGN_HARNESS_HOME:home,HOME:profile};
 const command=(args)=>new Promise((res,rej)=>{
   const child=spawn(binary,args,{cwd:project,env,stdio:['ignore','pipe','pipe']});
   let out='',err='';child.stdout.on('data',d=>out+=d);child.stderr.on('data',d=>err+=d);
   child.once('error',rej);child.once('close',code=>{try{res({code,value:JSON.parse(out)})}catch(e){rej(new Error(out+' | '+err+' | '+e.message));}});
 });
 const result=await command(['create','--pr1','--profile','fast','--provider','claude','--allow-remote','--offline','--max-calls','7','--max-minutes','4','--text','Apri il carrello e controlla il suo riepilogo. Conserva edizione-del-portico.','--json']);
 assert.equal(result.code,0,JSON.stringify(result));assert.equal(result.value.verdict,'PASS');
 const {report,run_id}=result.value,findings=report.design_findings;
 assert.deepEqual((await fs.readFile(log,'utf8')).trim().split('\n'),['brief','concepts','generate','review','review']);
 assert.equal(findings.ballots,2);assert.equal(findings.technical_gates_changed,false);
 if(mode==='legacy'){
    assert.equal(findings.coverage,'legacy_ballot_without_findings');
    assert.deepEqual(findings.findings,[]);assert.deepEqual(findings.visual_comparisons,[]);
 }else{
    assert.equal(findings.coverage,'structured_findings_returned');
    assert.equal(findings.visual_comparisons.length,2);
    for(const c of findings.visual_comparisons){
      assert.deepEqual(c.viewport,[390,844]);assert(c.readings.task_affordance===null);
      assert.notEqual(c.left.sha256,c.right.sha256);
      assert.notEqual(c[c.readings.visual_character.leans].snapshot,report.snapshot,'aesthetic lean cannot overwrite the frozen vote');
    }
    const observed=findings.findings.filter(x=>x.status==='observed');
    assert.equal(observed.length,2);
    for(const f of observed){
      assert.equal(f.snapshot,report.snapshot);assert.equal(f.disposition,'selected_snapshot');
      assert.deepEqual(f.viewport,[390,844]);assert.equal(f.region,null);assert.equal(f.measurement,'qualitative_not_measured');
      assert.match(f.evidence.sha256,/^[a-f0-9]{64}$/);assert.match(f.evidence.artifact_id,/^c.+-shot-/);
    }
    assert.equal(findings.findings.filter(x=>x.status==='not_observable'&&x.severity===null&&x.region===null).length,2);
    assert.equal(findings.discarded.CRITIQUE_UNKNOWN_PROOF,2);
 }
 const dest=path.join(base,'review');
 const exported=await command(['export','--run',run_id,'--out',dest,'--json']);
 assert.equal(exported.code,0,JSON.stringify(exported));
 const parsed=JSON.parse(await fs.readFile(path.join(dest,'export-receipt.json'),'utf8'));
 assert.equal(Object.keys(parsed.files).length,10);
 const raw=await fs.readFile(path.join(dest,'design-critique.json'));
 assert.deepEqual(JSON.parse(raw),findings);assert.equal(parsed.files['design-critique.json'].sha256,sha(raw));
 const prose=await fs.readFile(path.join(dest,'DESIGN-CRITIQUE.md'),'utf8');
 assert(prose.includes(mode==='legacy'?'Nessun rilievo strutturato':'Rendere il raggruppamento del riepilogo'));
 await assert.rejects(fs.access(path.join(project,'index.html')),{code:'ENOENT'});
 return {mode,calls:5,ballots:findings.ballots,findings:findings.findings.length,hashed_files:Object.keys(parsed.files).length,source_unchanged:true};
}
try{
 console.log(JSON.stringify({scope:'scripted inference wire + real Chromium/CLI/SQLite/export',results:[await runCase('structured'),await runCase('legacy')]}));
}finally{await fs.rm(root,{recursive:true,force:true})}
