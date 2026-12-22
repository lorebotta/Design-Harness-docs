import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile,mkdtemp,mkdir,copyFile,writeFile,symlink,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import http from 'node:http';
import {captures,captureFiles} from '../public/published/catalog.js';
import {publishedSection} from '../public/published/view.js';
import {startBridge,matchesCapture} from '../server.mjs';
const hash=b=>createHash('sha256').update(b).digest('hex');
test('curated records carry scoped rights, source and useful descriptions; corrupt or ambiguous records fail closed',()=>{
 const checked=captureFiles(captures);assert.equal(checked.size,10);
 const approved=new Map([['pdr-masthead-2012','CC BY-SA 3.0 Unported'],['godot-empty-editor','CC BY 3.0'],['kolesidis-portfolio-about','CC BY-SA 4.0'],['lumen-raw-2-1-0-object-mask','CC BY-SA 4.0'],['ocenfin-series-next-episode','CC BY-SA 3.0 Unported'],['odoo-tennis-resource-slot','CC BY-SA 4.0']]);
 for(const e of checked.values()){assert.notEqual(e.alt,e.title);assert.ok(e.alt.length>35);assert.ok(e.observation.length>55);assert.equal(e.license,approved.get(e.id)??'CC0 1.0');assert.equal(Boolean(e.treatment),approved.has(e.id));assert.notEqual(e.source,e.published);assert.ok(e.credit.includes(e.author)||e.credit.includes('18F'));}
 for(const patch of [{treatment:''},{treatment:51},{id:undefined},{file:'../unsafe.png'},{id:''},{file:'https://remote.test/a.png'},{category:'toString'},{bytes:99.1},{sha256:''},{alt:''},{credit:''},{policy:'https://a@b.invalid/c'},{source:'http://bad.invalid/'},{licenseUrl:'javascript:void(0)'}]){
  assert.throws(()=>captureFiles([{...captures[0],...patch}]));}
 assert.throws(()=>captureFiles([...captures,captures[0]]));
});
test('ten finite offline routes serve exact approved bytes & sizes; private sources and engine unavailable from this feature',async t=>{
 let calls=0;const b=await startBridge({invoke:()=>{calls++;throw Error('unexpected RPC');}});t.after(()=>b.close());
 for(const e of captures){const r=await fetch(b.origin+'/published/'+e.file);assert.equal(r.status,200);assert.equal(r.headers.get('content-type'),'image/png');assert.equal(r.headers.get('cross-origin-resource-policy'),'same-origin');
 const bytes=Buffer.from(await r.arrayBuffer());assert.equal(bytes.subarray(0,8).toString('hex'),'89504e470d0a1a0a');assert.equal(bytes.length,e.bytes);assert.equal(hash(bytes),e.sha256);assert.deepEqual([bytes.readUInt32BE(16),bytes.readUInt32BE(20)],[e.width,e.height]);assert.equal(matchesCapture(bytes,e),true);
 bytes[30]^=1;assert.equal(matchesCapture(bytes,e),false);assert.equal(matchesCapture(bytes.subarray(1),e),false);}
 for(const file of ['not-reviewed.png','odoo18-pos-patio-order-state.png','ocenfin-series-next-episode.webp','ocenfin-series-next-episode.rights.json','lumen-raw-2-1-0-object-mask.rights.json','kolesidis-portfolio-about.rights.json','behold-title.jpg','folder/pulse-agencies.png','%2e%2e%2fserver.mjs','NOTICE.md','../server.mjs'])assert.equal((await fetch(b.origin+'/published/'+file)).status,404);
 for(const file of ['catalog.js','view.js','query.js','published.css'])assert.equal((await fetch(b.origin+'/published/'+file)).status,200);
 assert.equal((await fetch(b.origin+'/published/pulse-agencies.png?other')).status,400);
 const raw='/published/x/../behold-title.png';
 assert.equal(await new Promise((ok,no)=>{const u=new URL(b.origin);const request=http.get({hostname:u.hostname,port:u.port,path:raw},r=>{r.resume();ok(r.statusCode);});request.on('error',no);}),400);
 assert.equal(calls,0);
 const old=await readFile(new URL('../../../knowledge/studies/catalog.json',import.meta.url));assert.equal(hash(old),'7644c671a87b6d283c25ec00ed23a443ae594702e2c28671c2fd6126da0b3be0');
});
class Elem {
 constructor(tag){this.tag=tag;this.className='';this.textContent='';this.children=[];this.handlers=new Map();this.attrs={};this.open=false;this.value='';}
 append(...n){this.children.push(...n);}replaceChildren(...n){this.children=n;}setAttribute(k,v){this.attrs[k]=v;}removeAttribute(k){delete this.attrs[k];}focus(){globalThis.document.activeElement=this;}
 addEventListener(k,f){this.handlers.set(k,f);}dispatch(k){return this.handlers.get(k)?.();}
 get options(){return [...this.tree()].filter(c=>c.tag==='option');}
 *tree(){yield this;for(const c of this.children)yield* c.tree();}
}
test('view unit: only local images on explicit opening, filters, keyboard-native disclosures, real credits, no textual fake on decode failure',async t=>{
 const prev=globalThis.document;globalThis.document={head:new Elem('head'),getElementById:()=>null,createElement:n=>new Elem(n)};
 t.after(()=>{if(prev)globalThis.document=prev;else delete globalThis.document;});let broken=false;const requests=[];
 const {section:view}=publishedSection({image:()=>{const img=new Elem('img');img.decode=async()=>{requests.push(img.src);const e=captures.find(e=>'/published/'+e.file===img.src);assert.ok(e);if(broken&&e.id==='evolution-of-trust')throw Error('unreadable');img.naturalWidth=e.width;img.naturalHeight=e.height;};return img;}});
 const find=(tag,container=view)=>[...container.tree()].filter(e=>e.tag===tag);assert.equal(requests.length,0);assert.equal(view.tag,'details');assert.equal(find('a').length,0);
 const tick=()=>new Promise(ok=>setImmediate(ok));view.open=true;view.dispatch('toggle');await tick();
 assert.equal(find('figure').length,10);assert.equal(requests.length,10);assert.equal(find('a').length,0);assert.deepEqual(find('span').map(el=>el.textContent),captures.map(e=>' di '+e.title));
 assert.equal(find('div').filter(e=>e.className==='pc-frame').length,10);
 const credits=find('details').find(el=>el.className==='pc-credit');credits.open=true;credits.dispatch('toggle');assert.equal(find('a',credits).length,4);assert.ok(find('a',credits).every(a=>a.rel==='noopener noreferrer'&&a.href.startsWith('https:')));
 const filter=find('select')[0];
 for(const [category,license,changes] of [['editorial','CC BY-SA 3.0','Ritaglio'],['portfolio','CC BY-SA 4.0','PNG originale, non modificato'],['audiovisual','CC BY-SA 3.0 Unported','Ricodifica del WebP originale']]){
  filter.value=category;filter.dispatch('change');await tick();assert.equal(find('figure').length,1);
  const c=find('details').find(el=>el.className==='pc-credit');c.open=true;c.dispatch('toggle');assert.ok(find('p',c).some(p=>p.textContent.includes(license)&&p.textContent.includes(changes)));assert.ok(!find('p',c).some(p=>p.textContent.includes('Immagine originale non modificata.')));assert.equal(find('a',c).length,4);
 }
 filter.value='creativeTool';filter.dispatch('change');await tick();
 assert.deepEqual(find('h3').map(el=>el.textContent),['Godot Engine','LUMEN RAW']);
 const creativeCredits=find('details').filter(el=>el.className==='pc-credit');
 assert.ok(find('p',creativeCredits[0]).some(p=>p.textContent.includes('CC BY 3.0')&&p.textContent.includes('formato PNG')));
 assert.ok(find('p',creativeCredits[1]).some(p=>p.textContent.includes('CC BY-SA 4.0')&&p.textContent.includes('PNG originale, non modificato')));
 const search=find('input')[0],form=find('form')[0],sector=find('select')[1],detail=find('select')[4];
 filter.value='';sector.value='sector.civic';detail.value='layout.table';detail.dispatch('change');await tick();assert.deepEqual(find('h3').map(el=>el.textContent),['Pulse']);
 const submit=()=>form.handlers.get('submit')({preventDefault(){}});
 const before=requests.length;search.value='Fitness';submit();await tick();assert.equal(find('figure').length,0);assert.equal(requests.length,before);assert.ok(find('p').some(p=>p.textContent.includes('Nessuna schermata corrisponde')));
 find('button').find(el=>el.textContent==='Azzera filtri').dispatch('click');await tick();assert.equal(globalThis.document.activeElement,search);assert.equal(find('figure').length,10);
 filter.value='narrative';broken=true;filter.dispatch('change');await tick();assert.equal(find('figure').length,1);assert.equal(find('button').find(b=>b.className==='pc-retry').hidden,false);assert.ok(find('p').some(p=>p.textContent.includes('Non caricate: 1.')));
 broken=false;const retry=find('button').find(b=>b.className==='pc-retry');retry.focus();retry.dispatch('click');retry.dispatch('click');
 assert.equal(retry.attrs['aria-disabled'],'true');assert.equal(retry.hidden,false);
 await tick();assert.equal(find('figure').length,2);assert.equal(retry.hidden,true);
 assert.equal(retry.attrs['aria-disabled'],undefined);
 assert.equal(globalThis.document.activeElement,find('p').find(el=>el.attrs.role==='status'));
 assert.equal(find('p').find(el=>el.attrs.role==='status').tabIndex,-1);
});

test('real bridge on a corrupted private copy refuses bytes and emits no picture',async t=>{
 const temp=await mkdtemp(join(tmpdir(),'dh-capture-'));t.after(()=>rm(temp,{recursive:true,force:true}));
 const app=fileURLToPath(new URL('../',import.meta.url));
 await mkdir(join(temp,'public/published'),{recursive:true});
 for(const name of ['server.mjs','preview.mjs','package.json','public/published/catalog.js','public/studio-plan.js','draft-pair.mjs'])await copyFile(join(app,name),join(temp,name));
 await symlink(join(app,'node_modules'),join(temp,'node_modules'),process.platform==='win32'?'junction':'dir');
 const original=captures[0],bytes=await readFile(join(app,'public/published',original.file));bytes[30]^=1;
 await writeFile(join(temp,'public/published',original.file),bytes);
 const copy=await import(pathToFileURL(join(temp,'server.mjs')).href);
 const b=await copy.startBridge({invoke:()=>assert.fail('unexpected RPC')});
 try{const response=await fetch(b.origin+'/published/'+original.file);assert.equal(response.status,503);assert.equal((await response.json()).error.code,'PUBLISHED_CAPTURE');}finally{await b.close();}
});

test('portfolio is a section by its author, not a reconstruction; package mirrors exact application record',async()=>{
 const entry=captures.find(row=>row.id==='kolesidis-portfolio-about');
 assert.ok(entry,'the reviewed single reference has not been admitted');
 const {captures:inventory}=JSON.parse(await readFile(new URL('../../../packaging/published-captures.json',import.meta.url)));
 const fields=['file','id','title','author','credit','state','source','published','policy','license','licenseUrl','width','height','bytes','sha256','treatment'];
 assert.deepEqual(inventory, captures.map(row=>Object.fromEntries(fields.filter(key=>Object.hasOwn(row,key)).map(key=>[key,row[key]]))));
 assert.equal(entry.author,'Michael Kolesidis');assert.equal(entry.published,'https://michaelkolesidis.com/');
 assert.equal(entry.source,'https://github.com/michaelkolesidis/michaelkolesidis.com/blob/604d68c3558624893d7897ad62bd881d0f041a1a/screenshots/about.png');
 assert.ok(entry.policy.startsWith(entry.source.slice(0,entry.source.lastIndexOf('/screenshots/'))+'/README.md#'));
 assert.deepEqual([entry.width,entry.height,entry.bytes,entry.sha256],[988,859,65752,'ccb0105f38b58cbaa9943ee4812b63d8cc9d568e7f5d9bca4f87bf56b04cda5a']);
 assert.match(entry.state,/Porzione visibile.*About/);assert.match(entry.limits,/tastiera/);assert.match(entry.credit,/Michael Kolesidis/);
 assert.equal(entry.license,'CC BY-SA 4.0');assert.equal(entry.licenseUrl,'https://creativecommons.org/licenses/by-sa/4.0/');
});

test('two actual H8 captures keep creators, nested work credits and exact original/converted scopes',async()=>{
 const lumen=captures.find(row=>row.id==='lumen-raw-2-1-0-object-mask');
 const tv=captures.find(row=>row.id==='ocenfin-series-next-episode');
 assert.ok(lumen&&tv,'the two reviewed H8 records have not been admitted');
 const {captures:inventory}=JSON.parse(await readFile(new URL('../../../packaging/published-captures.json',import.meta.url)));
 const fields=['file','id','title','author','credit','state','source','published','policy','license','licenseUrl','width','height','bytes','sha256','treatment'];
 assert.deepEqual(inventory,captures.map(row=>Object.fromEntries(fields.filter(key=>Object.hasOwn(row,key)).map(key=>[key,row[key]]))));
 assert.deepEqual([lumen.category,lumen.license,lumen.width,lumen.height,lumen.bytes,lumen.sha256],['creativeTool','CC BY-SA 4.0',1600,1000,871293,'d8e444919a2cddeb7eb8426f23a174c86da2336862ea59dca9666806e58be5ac']);
 assert.deepEqual([tv.category,tv.license,tv.width,tv.height,tv.bytes,tv.sha256],['audiovisual','CC BY-SA 3.0 Unported',1600,900,663718,'ba69c466075d6cf3cef911e747f4f18758a2a11b741cba669260555b18c4ad9b']);
 assert.match(lumen.treatment,/PNG originale, non modificato/);
 assert.match(tv.treatment,/WebP originale/);assert.match(tv.treatment,/634a8c585a0fb0a3670b7356bbb6856926fb5f2c61d739f1438a492cfdca5fab/);
 assert.match(lumen.limits,/tastiera/);assert.match(tv.limits,/telecomando/);
 const notice=await readFile(new URL('../public/published/NOTICE.md',import.meta.url),'utf8');
 for(const item of ['hety0211','bestman8','wrjfoto','mino','LaurentFromSF'])assert.ok(lumen.credit.includes(item)&&notice.includes(item),item);
 for(const item of ['seluce','Blender Foundation','Llama Drama','Gran Dillama','Llamigos','Pablo Vazquez','Beorn Leonard','Francesco Siddi','Ton Roosendaal'])assert.ok(tv.credit.includes(item)&&notice.includes(item),item);
 for(const source of [
  'https://discuss.pixls.us/t/cute-kitten-between-some-plants/59499',
  'https://discuss.pixls.us/t/skagen-lighthouse/46318',
  'https://discuss.pixls.us/t/old-mt-cook-nz/59212',
  'https://discuss.pixls.us/t/sunset-and-dark-skies-over-grand-canyon-arizona-usa/60415',
  'https://commons.wikimedia.org/wiki/File:Caminandes-_Llama_Drama_-_Short_Movie.ogv',
  'https://commons.wikimedia.org/wiki/File:Caminandes_-_Gran_Dillama_-_Blender_Foundation%27s_new_Open_Movie.webm',
  'https://commons.wikimedia.org/wiki/File:Caminandes_3_-_Llamigos_-_Blender_Animated_Short.webm',
 ])assert.ok(notice.includes(source),source);
});

test('inspection uses the intact local image, preserves focus and tears down on close, rerender or navigation',async t=>{
 const prev=globalThis.document;let modalBlocked=false, decodes=0,writes=0;
 class Connected extends Elem {
  constructor(tag){super(tag);this.parent=null;this.scrollLeft=0;this.scrollTop=0;}
  get isConnected(){return this.tag==='body'||!!this.parent?.isConnected;}
  append(...children){for(const c of children){c.remove();c.parent=this;this.children.push(c);}}
  replaceChildren(...children){for(const c of [...this.children])c.remove();this.append(...children);}
  remove(){if(!this.parent)return;const p=this.parent;p.children=p.children.filter(c=>c!==this);this.parent=null;}
  dispatch(k,e){return this.handlers.get(k)?.(e);}
  showModal(){if(modalBlocked)throw Error('refused');this.open=true;}
  close(){this.open=false;this.dispatch('close');}
  set src(value){this.asset=value;writes++;}
  get src(){return this.asset;}
 }
 const body=new Connected('body');
 globalThis.document={head:new Connected('head'),getElementById:()=>null,createElement:n=>new Connected(n)};
 t.after(()=>{if(prev)globalThis.document=prev;else delete globalThis.document;});
 const panel=publishedSection({image:()=>{const img=new Connected('img');img.decode=async()=>{
  decodes++;const e=captures.find(e=>'/published/'+e.file===img.src);assert.ok(e);img.naturalWidth=e.width;img.naturalHeight=e.height;
 };return img;}});
 const view=panel.section;
 body.append(view);
 const nodes=(tag,container=view)=>[...container.tree()].filter(e=>e.tag===tag);
 const button=(container,label)=>nodes('button',container).find(e=>e.textContent===label);
 const tick=()=>new Promise(ok=>setImmediate(ok));
 view.open=true;view.dispatch('toggle');await tick();
 const find=()=>button(view,'Esamina schermata');
 const trigger=find();assert.ok(trigger,'no local inspection action on the decoded card');
 const [original]=nodes('img');const initialFrame=original.parent;
 trigger.focus();trigger.dispatch('click');let [dialog]=nodes('dialog');assert.ok(dialog?.open);
 assert.match(dialog.attrs['aria-label'],/Esamina schermata/);
 const [now]=nodes('img',dialog);assert.equal(now,original);assert.equal(nodes('img').length,captures.length);
 assert.equal(now.alt,captures[0].alt);assert.equal(writes,captures.length);assert.equal(decodes,captures.length);
 assert.equal(button(dialog,'Adatta').attrs['aria-pressed'],'true');
 assert.equal(globalThis.document.activeElement,button(dialog,'Chiudi'));
 assert.ok(nodes('p',dialog).some(e=>e.textContent.includes(captures[0].credit)));
 const scroll=now.parent;
 button(dialog,'Dimensione originale').dispatch('click');
 assert.equal(scroll.attrs['data-scale'],'original');assert.equal(scroll.tabIndex,0);
 assert.equal(button(dialog,'Dimensione originale').attrs['aria-pressed'],'true');
 scroll.scrollLeft=75;scroll.scrollTop=60;
 button(dialog,'Adatta').dispatch('click');assert.equal(scroll.attrs['data-scale'],'fit');
 assert.deepEqual([scroll.scrollLeft,scroll.scrollTop],[0,0]);
 let prevented=false;
 dialog.dispatch('cancel',{preventDefault(){prevented=true;}});assert.ok(prevented);
 assert.equal(nodes('dialog').length,0);assert.equal(original.parent,initialFrame);assert.equal(globalThis.document.activeElement,trigger);
 modalBlocked=true;trigger.dispatch('click');modalBlocked=false;
 assert.equal(nodes('dialog').length,0);assert.equal(original.parent,initialFrame);assert.equal(globalThis.document.activeElement,trigger);
 const status=nodes('p').find(e=>e.attrs.role==='status');
 assert.match(status.textContent,/Impossibile aprire/);
 trigger.dispatch('click');[dialog]=nodes('dialog');assert.ok(dialog?.open);
 button(dialog,'Chiudi').dispatch('click');
 assert.equal(nodes('dialog').length,0);assert.equal(original.parent,initialFrame);assert.equal(globalThis.document.activeElement,trigger);
 trigger.dispatch('click');assert.ok(nodes('dialog')[0]?.open);
 const category=nodes('select')[0];category.value='narrative';category.dispatch('change');await tick();
 assert.equal(nodes('dialog').length,0);assert.equal(globalThis.document.activeElement,status);
 assert.equal(trigger.isConnected,false);assert.equal(nodes('figure').length,2);
 find().dispatch('click');view.open=false;view.dispatch('toggle');
 assert.equal(nodes('dialog').length,0);assert.equal(globalThis.document.activeElement,nodes('summary')[0]);
 view.open=true;view.dispatch('toggle');await tick();find().dispatch('click');assert.ok(nodes('dialog')[0]?.open);
 panel.dispose(body);assert.equal(nodes('dialog').length,0);
 assert.equal(globalThis.document.activeElement,body);
 const saved=writes;
 view.open=false;view.dispatch('toggle');view.open=true;view.dispatch('toggle');find().dispatch('click');await tick();
 assert.equal(nodes('dialog').length,0);assert.equal(writes,saved);
 assert.equal(globalThis.document.activeElement,body);
});
