import test from 'node:test';
import assert from 'node:assert/strict';
import {createGallery} from '../public/gallery.js';

// Real gallery event handlers, fake DOM/image decode and private RPC. This does
// not test Chromium pixels, a human's inspection, or the Rust delegation path.
const tick=()=>new Promise(ok=>setImmediate(ok));
const evidence={verdict:'distinct',evidence:'Il bordo cambia',effect:'Il contenuto risalta',next_question:''};
class Element {
 constructor(tag,cls='',str=''){Object.assign(this,{tag,cls,textContent:str,dataset:{},attrs:{},children:[],parent:null,open:false,disabled:false});}
 append(...list){for(const x of list)if(x instanceof Element)x.parent=this;this.children.push(...list);}
 prepend(...list){for(const x of list)if(x instanceof Element)x.parent=this;this.children.unshift(...list);}
 replaceChildren(...list){for(const x of this.children)if(x instanceof Element)x.parent=null;this.children=[];this.append(...list);}
 *walk(){yield this;for(const x of this.children)if(x instanceof Element)yield* x.walk();}
 contains(n){return [...this.walk()].includes(n);}
 get lastChild(){return this.children.at(-1);}
 get isConnected(){return this.tag==='body'||!!this.parent?.isConnected;}
 setAttribute(k,v){this.attrs[k]=v;}
 getAttribute(k){return this.attrs[k];}
 addEventListener(){}
 querySelectorAll(sel){return [...this.walk()].slice(1).filter(x=>x.tag===sel);}
 querySelector(sel){return this.querySelectorAll(sel)[0];}
 focus(){document.activeElement=this;}
 matches(sel){return this.tag===sel;}
 closest(){return null;}
 cloneNode(){return Object.assign(new Element(this.tag),{src:this.src,isClone:true,cloneDecode:this.cloneDecode});}
 async decode(){
  await Promise.resolve();
  if(this.src.endsWith(',bad'))throw Error('decode failed in fixture');
  const [naturalWidth,naturalHeight]=this.src.split(',')[1].split('x').map(Number);
  const decoded={complete:true,naturalWidth,naturalHeight};
  Object.assign(this,this.isClone?(await this.cloneDecode?.(this,decoded)??decoded):decoded);
 }
}
function fixture(t,picture,options={}){
 const old=globalThis.document;globalThis.document={activeElement:null};t.after(()=>{globalThis.document=old;});
 const el=(...args)=>Object.assign(new Element(...args),{cloneDecode:options.cloneDecode}),body=el('body'),root=el('main');body.append(root);
 const btn=(text,click,cls)=>Object.assign(el('button',cls,text),{click});
 const field=(_label,name,type)=>{const a=el('label');a.append(el(type));return a;};
 const h={writes:[],reads:[],warnings:[]},g=createGallery(root,{el,btn,field,action:f=>f(),
  toast:text=>h.warnings.push(text),show:(title,fields,submit,accept)=>{h.form={title,fields,submit,accept};}});
 const frames=i=>({desktop:{width:120,height:80,sha256:String(i+1).repeat(64)},...(i===1?{}:{
  mobile:{width:39,height:84,sha256:String(i+4).repeat(64)}})});
 const boards=['uno','due','tre'].map((id,i)=>({id,title:id,frames:frames(i),notes:[],observations:[]}));
 options.boards?.(boards);
 let doc={project_id:'p',session_id:'s',round:1,revision:7,library_revision:0,state:'gallery',boards,studies:[],versions:[],explorations:[],contrasts:[]};
 const invoke=async q=>{
  if(q.action!=='picture'){assert.equal(q.action,'contrast');h.writes.push(q);return {};}
  h.reads.push({id:q.id,frame:q.frame});
  const m=boards.find(b=>b.id===q.id).frames[q.frame];assert.ok(m);
  const bytes={...m,png:m.width+'x'+m.height};return picture?picture(q,bytes):bytes;
 };
 h.update=(patch={})=>{doc={...doc,...patch};g.render(doc.project_id+'/'+doc.session_id,doc,invoke,()=>{},()=>{},()=>true);};
 h.button=label=>root.querySelectorAll('button').find(n=>n.getAttribute('aria-label')===label);
 h.byText=text=>[...root.walk()].find(n=>n.textContent===text);
 h.controls=()=>root.querySelectorAll('select');
 h.boards=boards;h.update();h.button('Confronta').click();return h;
}
test('mobile can still show notes and agent opinion; only both desktop images allow a human comparison',async t=>{
 const h=fixture(t),[a,b]=h.boards;
 h.update({revision:8,contrasts:[{first:b.id,second:a.id,first_sha256:b.frames.desktop.sha256,second_sha256:a.frames.desktop.sha256,
  author:'agent',verdict:'variant',evidence:'solo aperture',effect:'analoga gerarchia',next_question:'Altro ritmo?'}]});
 h.button('Mobile').click();await tick();
 assert.ok(h.byText('Mobile non disponibile'));assert.ok(h.button('Aggiungi nota · uno'));
 assert.equal(h.button('Valuta la coppia'),undefined);
 assert.ok(h.byText('Il parere riguarda soltanto le due tavole desktop.'));assert.equal(h.form,undefined);assert.deepEqual(h.writes,[]);
 h.button('Apri le tavole desktop').click();const assess=h.button('Valuta la coppia');assert.equal(assess.disabled,true);
 await tick();assert.equal(assess.disabled,false);assess.click();await h.form.accept(evidence);
 assert.deepEqual(h.writes,[{action:'contrast',revision:8,assessment:{first:'uno',second:'due',first_sha256:a.frames.desktop.sha256,
  second_sha256:b.frames.desktop.sha256,author:'user',...evidence}}]);
 h.update({revision:9,contrasts:[{...h.writes[0].assessment}]});await tick();assert.ok(h.byText('Il giudizio salvato è associato alle due tavole desktop.'));
 assert.ok(h.button('Modifica confronto'));assert.equal(h.writes.length,1);
});
test('a late second image does not qualify its replacement pair',async t=>{
 let finish,waiting=false;const delayed=new Promise(r=>{finish=r;});
 const h=fixture(t,async(q,p)=>{if(q.id==='due'){waiting=true;await delayed;}return p;});
 await tick();assert.equal(waiting,true);const old=h.button('Valuta la coppia');assert.equal(old.disabled,true);
 old.click();assert.equal(h.form,undefined);
 const right=h.controls()[1];right.value='2';right.onchange();const fresh=h.button('Valuta la coppia');assert.equal(fresh.disabled,true);
 finish();await tick();assert.equal(fresh.disabled,false);old.click();assert.equal(h.form,undefined);
 fresh.click();await h.form.accept(evidence);assert.equal(h.writes.length,1);assert.equal(h.writes[0].assessment.second,'tre');
});
for(const error of ['missing hash','wrong hash','decode error','wrong dimensions'])test(error+' cannot attest presentation of both desktop boards',async t=>{
 const h=fixture(t,(q,p)=>{if(q.id!=='due')return p;
  if(error==='missing hash')return {...p,sha256:undefined};if(error==='wrong hash')return {...p,sha256:'a'.repeat(64)};
  return {...p,png:error==='decode error'?'bad':'119x80'};
 });
 await tick();const b=h.button('Valuta la coppia');assert.equal(b.disabled,true);b.click();assert.equal(h.form,undefined);assert.equal(h.writes.length,0);
});
for(const [name,change] of Object.entries({
 revision:h=>h.update({revision:8}),round:h=>h.update({round:2}),project:h=>h.update({project_id:'other'}),session:h=>h.update({session_id:'other'}),
 chosen:h=>h.update({chosen:'uno',state:'selected',revision:8}),
 frame:h=>h.button('Mobile').click(),pair:h=>{const s=h.controls()[1];s.value='2';s.onchange();},
 'changed hash':h=>{h.boards[1].frames.desktop.sha256='f'.repeat(64);}
}))test('revalidate '+name+' when the human actually submits',async t=>{
 const h=fixture(t);await tick();const b=h.button('Valuta la coppia');assert.equal(b.disabled,false);b.click();const form=h.form;assert.ok(form);change(h);
 assert.throws(()=>form.accept(evidence),/coppia desktop è cambiata/);assert.equal(h.writes.length,0);await tick();
});

test('a failed decoder can be retried on the same pair; an actual successful reply unblocks it',async t=>{
 let fail=true;const h=fixture(t,(q,p)=>q.id==='due'&&fail?{...p,png:'bad'}:p);
 await tick();const b=h.button('Valuta la coppia');assert.equal(b.disabled,true);
 const retry=h.button('Riprova il caricamento · due · Desktop');assert.ok(retry);
 fail=false;retry.click();await tick();assert.equal(b.disabled,false);b.click();await h.form.accept(evidence);
 assert.equal(h.writes.length,1);assert.equal(h.writes[0].assessment.second_sha256,'2'.repeat(64));
});
test('an image reply without identity cannot seed the verified image cache',async t=>{
 let missing=true;const h=fixture(t,(q,p)=>q.id==='due'&&missing?{...p,sha256:undefined}:p);
 await tick();assert.equal(h.button('Valuta la coppia').disabled,true);
 const reads=()=>h.reads.filter(r=>r.id==='due'&&r.frame==='desktop').length;const prior=reads();
 h.button('Mobile').click();await tick();
 h.button('Apri le tavole desktop').click();await tick();assert.ok(reads()>prior);assert.equal(h.button('Valuta la coppia').disabled,true);
 missing=false;h.button('Mobile').click();await tick();h.button('Apri le tavole desktop').click();await tick();
 assert.equal(h.button('Valuta la coppia').disabled,false);const after=reads();
 h.button('Mobile').click();await tick();h.button('Apri le tavole desktop').click();await tick();
 assert.equal(h.button('Valuta la coppia').disabled,false);assert.equal(reads(),after);assert.deepEqual(h.writes,[]);
});

for(const fault of ['decode rejected','wrong dimensions','incomplete image'])test('cached image: '+fault+' offers a single exact retry instead of enabling Zoom',async t=>{
 let finish,waiting=false;const delayed=new Promise(r=>{finish=r;});
 const h=fixture(t,undefined,{cloneDecode:async(img,decoded)=>{
  if(img.alt!=='due · Desktop')return decoded;
  waiting=true;await delayed;
  if(fault==='decode rejected')throw Error('cache clone decoder lost data in test');
  return fault==='wrong dimensions'?{...decoded,naturalHeight:decoded.naturalHeight-1}:{...decoded,complete:false};
 }});
 await tick();const before=h.reads.length;
 assert.equal(h.button('Ingrandisci due · Desktop').disabled,false);
 assert.equal(h.button('Valuta la coppia').disabled,false);
 h.update({revision:8});await tick();assert.equal(waiting,true);
 const zoom=h.button('Ingrandisci due · Desktop'),assessment=h.button('Valuta la coppia');
 assert.equal(zoom.disabled,true);assert.equal(assessment.disabled,true);
 const retryName='Riprova il caricamento · due · Desktop';
 assert.equal(h.button(retryName),undefined);assert.equal(h.reads.length,before);
 finish();await tick();
 assert.equal(h.button('Ingrandisci due · Desktop'),undefined);assert.equal(assessment.disabled,true);
 const retry=h.button(retryName);assert.ok(retry);assert.equal(h.reads.length,before);assert.equal(h.writes.length,0);
 retry.click();retry.click();
 assert.equal(h.button('Ingrandisci due · Desktop').disabled,true);
 await tick();
 assert.deepEqual(h.reads.slice(before),[{id:'due',frame:'desktop'}]);
 assert.equal(h.button('Ingrandisci due · Desktop').disabled,false);
 assert.equal(assessment.disabled,false);
 assert.equal(h.form,undefined);assert.equal(h.writes.length,0);
 assessment.click();await h.form.accept(evidence);assert.equal(h.writes.length,1);
});
test('cached image: a late decode rejection cannot repaint or invalidate a later pair',async t=>{
 let finish,waiting=false,one=true;const delayed=new Promise(r=>{finish=r;});
 const h=fixture(t,undefined,{cloneDecode:async(img,decoded)=>{
  if(img.alt!=='due · Desktop'||!one)return decoded;
  one=false;waiting=true;await delayed;throw Error('old clone rejected');
 }});
 await tick();h.update({revision:8});await tick();assert.equal(waiting,true);
 const old=h.button('Ingrandisci due · Desktop');assert.equal(old.disabled,true);
 const right=h.controls()[1];right.value='2';right.onchange();await tick();
 const assessment=h.button('Valuta la coppia');assert.equal(assessment.disabled,false);
 finish();await tick();assert.equal(old.disabled,true);assert.equal(assessment.disabled,false);
 assert.equal(h.button('Riprova il caricamento · due · Desktop'),undefined);
 const count=h.reads.length;const next=h.controls()[1];next.value='1';next.onchange();await tick();
 assert.equal(h.reads.length,count,'the already-verified image was not evicted by the detached clone');
 assert.equal(h.button('Ingrandisci due · Desktop').disabled,false);
 assert.equal(h.button('Valuta la coppia').disabled,false);assert.equal(h.writes.length,0);
});
test('first read: a mismatched reply cannot enable Zoom or assessment; retry requests just that image',async t=>{
 let verify=false;const h=fixture(t,(q,p)=>q.id==='due'&&!verify?{...p,sha256:'f'.repeat(64)}:p);
 await tick();const before=h.reads.length;
 assert.equal(h.button('Ingrandisci due · Desktop'),undefined);
 assert.equal(h.button('Valuta la coppia').disabled,true);
 const retry=h.button('Riprova il caricamento · due · Desktop')??h.button('Riprova il caricamento');assert.ok(retry);verify=true;
 retry.click();await tick();assert.deepEqual(h.reads.slice(before),[{id:'due',frame:'desktop'}]);
 assert.equal(h.button('Ingrandisci due · Desktop').disabled,false);assert.equal(h.button('Valuta la coppia').disabled,false);
});
test('first read: missing identity never enables Zoom or assessment',async t=>{
 const h=fixture(t,(q,p)=>q.id==='due'?{...p,sha256:null}:p);await tick();
 assert.equal(h.button('Ingrandisci due · Desktop'),undefined);
 assert.ok(h.button('Riprova il caricamento · due · Desktop'));assert.equal(h.button('Valuta la coppia').disabled,true);
});
test('first read: nonpositive expected dimensions fail before contacting the bridge',async t=>{
 const h=fixture(t,undefined,{boards:boards=>{boards[1].frames.desktop.width=0;}});await tick();
 assert.ok(!h.reads.some(q=>q.id==='due'));assert.equal(h.button('Ingrandisci due · Desktop'),undefined);
 assert.ok(h.button('Riprova il caricamento · due · Desktop'));assert.equal(h.button('Valuta la coppia').disabled,true);
});
test('a desktop-less snapshot preserves comparison layout without offering or saving a judgment',async t=>{
 const h=fixture(t,undefined,{boards:boards=>{delete boards[1].frames.desktop;}});await tick();
 const right=h.controls()[1];right.value='1';right.onchange();await tick();
 assert.ok(h.byText('Desktop non disponibile'));
 assert.ok(h.byText('Il giudizio sulla coppia non è disponibile: manca una tavola desktop.'));
 assert.equal(h.controls().length,2);
 assert.equal(h.button('Chiedi un parere locale'),undefined);assert.equal(h.button('Valuta la coppia'),undefined);
 assert.deepEqual(h.writes,[]);
});
