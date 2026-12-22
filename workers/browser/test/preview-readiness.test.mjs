import test from 'node:test';
import assert from 'node:assert/strict';
import {runInNewContext} from 'node:vm';
import {previewReady} from '../dist/preview-readiness.js';

const deferred=()=>{let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no;});return {promise,resolve,reject};};
function image({loading='eager',currentSrc='/hero.png',src=null,srcset=null,decode=()=>Promise.resolve()}={}){
 let count=0;
 return {
  element:Object.freeze({loading,currentSrc,getAttribute:key=>({src,srcset})[key],decode(){count++;return decode();}}),
  calls:()=>count,
 };
}
function evaluate({images=[],faces=[],ready=Promise.resolve()}={}){
 const timers=new Map();let id=0;
 const setTimeout=(fn,ms)=>{assert.equal(ms,3000);timers.set(++id,fn);return id;};
 const clearTimeout=handle=>timers.delete(handle);
 const fonts=Object.freeze({
  ready,
  *[Symbol.iterator](){yield* faces;},
 });
 const document=Object.freeze({fonts,images:Object.freeze(images.map(i=>i.element))});
 // As in page.evaluate, the function runs with a page document and no closure.
 const result=runInNewContext('('+previewReady.toString()+')()', {document,setTimeout,clearTimeout});
 return {result, timerCount:()=>timers.size, expire(){const [handle,fn]=timers.entries().next().value;timers.delete(handle);fn();}};
}
test('loaded font and eager decode make the preview ready; dormant font stays non-blocking',async()=>{
 const selected=image();
 const p=evaluate({images:[selected],faces:[{status:'loaded'},{status:'unloaded'}]});
 assert.equal(await p.result,true);
 assert.equal(selected.calls(),1);
});
test('failed decoding of a selected eager image cannot be ready',async()=>{
 const selected=image({decode:async()=>{throw new Error('incomplete pixels');}});
 const p=evaluate({images:[selected],faces:[{status:'loaded'}]});
 assert.equal(await p.result,false);
 assert.equal(selected.calls(),1);
});
test('srcset pending selection still gates readiness, unlike lazy and genuinely empty img',async()=>{
 const selected=image({currentSrc:'',srcset:'/hero-2x.png 2x'});
 const lazy=image({loading:'lazy',decode:async()=>{throw new Error('not in this readiness gate');}});
 const empty=image({currentSrc:'',src:'  ',decode:async()=>{throw new Error('no source');}});
 const p=evaluate({images:[selected,lazy,empty]});
 assert.equal(await p.result,true);
 assert.deepEqual([selected.calls(),lazy.calls(),empty.calls()],[1,0,0]);
});
test('a fulfilled FontFaceSet.ready does not hide an errored registered face',async()=>{
 const p=evaluate({faces:[{status:'loaded'},{status:'error'},{status:'unloaded'}]});
 assert.equal(await p.result,false);
});
test('a pending FontFaceSet keeps readiness pending until the current fonts settle',async()=>{
 const fonts=deferred(), face={status:'loading'};
 const p=evaluate({ready:fonts.promise,faces:[face]});
 let completed=false;
 void p.result.then(()=>{completed=true;});
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(completed,false);
 face.status='loaded';
 fonts.resolve();
 assert.equal(await p.result,true);
});
test('font readiness rejection denies readiness and clears the deadline',async()=>{
 const fonts=deferred();
 const p=evaluate({ready:fonts.promise});
 fonts.reject(new Error('font readiness rejected'));
 assert.equal(await p.result,false);
 assert.equal(p.timerCount(),0);
});
test('deadline is disposed after decoding succeeds or rejects',async()=>{
 const ok=evaluate({images:[image()]});
 assert.equal(await ok.result,true);
 assert.equal(ok.timerCount(),0);
 const no=evaluate({images:[image({decode:async()=>{throw new Error('decode bad');}})]});
 assert.equal(await no.result,false);
 assert.equal(no.timerCount(),0);
});
test('a slow image or font cannot bypass the 3s deadline or generate a late ready result',async()=>{
 for(const kind of ['image','font']){
  const late=deferred();
  const p=evaluate(kind==='image'?{images:[image({decode:()=>late.promise})]}:{ready:late.promise});
  assert.equal(p.timerCount(),1);
  p.expire();
  assert.equal(await p.result,false);
  late.resolve();
  assert.equal(await p.result,false);
  assert.equal(p.timerCount(),0);
 }
});
test('the existing eager ceiling applies after lazy and empty-image filtering',async()=>{
 const eager=Array.from({length:41},()=>image());
 const p=evaluate({images:[image({loading:'lazy'}),image({currentSrc:''}),...eager]});
 assert.equal(await p.result,true);
 assert.deepEqual(eager.map(i=>i.calls()),[...Array(40).fill(1),0]);
});
