import test from 'node:test';
import assert from 'node:assert/strict';
import {captures} from '../public/published/catalog.js';
import {buildPublishedIndex, publishedTaxonomy} from '../public/published/query.js';

import {publishedPage} from '../public/published/view.js';

const ids=rows=>rows.map(row=>row.id);
const make=()=>buildPublishedIndex(captures,publishedTaxonomy);
const filter=(key,...values)=>({facets:{[key]:values}});

test('editorial order and all approved capture objects survive exactly; tags are optional, not new works',()=>{
 const index=make(); assert.deepEqual(index.search({}),captures);
 assert.equal(index.search({})[0],captures[0]);
 const indexWithoutTags=buildPublishedIndex(captures,{...publishedTaxonomy,captures:[]});
 assert.deepEqual(indexWithoutTags.search({}),captures);
 assert.deepEqual(indexWithoutTags.search(filter('task','task.compare')),[]);
 assert.deepEqual(ids(indexWithoutTags.search({text:'godot engine'})),['godot-empty-editor']);
});
test('bilingual evidence and qualified terms, preserving separators/diacritics, do not infer missing activity',()=>{
 const x=make();
 for(const text of ['  DaTi   PÙBBLICI! ','public-data'])assert.deepEqual(ids(x.search({text})),['pulse-agencies','analytics-usa']);
 assert.deepEqual(ids(x.search(filter('sector','sector.culture'))),['we-become-what-we-behold','evolution-of-trust','pdr-masthead-2012']);
 assert.deepEqual(ids(x.search(filter('sector','sector.culture.editorial'))),['pdr-masthead-2012']);
 for(const text of ['studio','mobile checkout','menù di pranzo','animazione','sorting','fitness','---'])assert.deepEqual(x.search({text}),[],text);
 assert.deepEqual(x.search({text:'  '}),captures);
});
test('OR within one facet, AND across facets on one capture only; never join another screen or silently widen',()=>{
 const x=make();
 assert.deepEqual(ids(x.search({facets:{sector:['sector.civic.public-data'],task:['task.scope','task.compare']}})),['pulse-agencies','analytics-usa']);
 assert.deepEqual(ids(x.search({facets:{sector:['sector.civic.public-data'],layout:['layout.table']}})),['pulse-agencies']);
 assert.deepEqual(x.search({facets:{surface:['surface.desktop'],task:['task.compare']}}),[]);
 assert.deepEqual(x.search({category:'narrative',text:'editorial'}),[]);
 assert.deepEqual(x.search(filter('task','task.compare','task.missing')),[]);
 assert.deepEqual(x.search(filter('x','task.compare')),[]);
 assert.deepEqual(x.search(filter('surface','sector.culture')),[]);
 assert.deepEqual(x.search({category:'not-a-group'}),[]);
});
test('annotations bind to exact image and kind, not only title; unobserved, duplicate or unreviewed claims fail closed',()=>{
 const first=publishedTaxonomy.captures[0]; const run=(rec)=>()=>buildPublishedIndex(captures,{...publishedTaxonomy,captures:[rec]});
 for(const patch of [{id:'absent'},{kind:'concept'},{sha256:'f'.repeat(64)},{terms:['motion.reduced']},{terms:[...first.terms,first.terms[0]]}])assert.throws(run({...first,...patch}));
 assert.throws(()=>buildPublishedIndex(captures,{...publishedTaxonomy,version:2}));
 assert.throws(()=>buildPublishedIndex(captures,{...publishedTaxonomy,captures:[first,first]}));
 assert.throws(()=>buildPublishedIndex([{...captures[0],kind:'component'}],{...publishedTaxonomy,captures:[]}));
});
test('ambiguous alias and overlapping product states cannot be converted into a single inferred category or flow',()=>{
 const [a,b]=captures; const fake={version:1,terms:{'surface.mobile':['Mobile','Mobile'], 'surface.desktop':['Desktop','Desktop'], 'flow.order':['Ordinare','Order'], 'task.menu-food':['Menù cucina','Food menu'], 'component.menu-nav':['Menù navigazione','Navigation menu']},captures:[
   {id:a.id,sha256:a.sha256,kind:'published',terms:['surface.mobile','component.menu-nav']},
   {id:b.id,sha256:b.sha256,kind:'published',terms:['surface.desktop','flow.order','task.menu-food']}]};
 const x=buildPublishedIndex([a,b],fake);
 assert.deepEqual(ids(x.search({text:'Menù'})),[a.id,b.id]);
 assert.deepEqual(ids(x.search({text:'menu cucina'})),[b.id]);
 assert.deepEqual(x.search({facets:{surface:['surface.mobile'],flow:['flow.order']}}),[]);
 assert.deepEqual(x.search({text:'mobile order'}),[]);
 assert.deepEqual(x.search(filter('task','menù')),[]);
 assert.throws(()=>buildPublishedIndex([a,b],{...fake,terms:{...fake.terms,'task.x.not-a-sector':['Test','Test']}}));
});

test('paging finite traversal is stable across 59 test tokens, no DOM/image creation; reducing search clamps the cursor',()=>{
 const syntheticRows=Array.from({length:59},(_,i)=>'test-only-'+i);
 const pages=Array.from({length:5},(_,i)=>publishedPage(syntheticRows,i));
 assert.ok(pages.every((p,i)=>p.pages===5&&p.page===i&&p.group.length<=12));
 assert.deepEqual(pages.flatMap(p=>p.group),syntheticRows);
 assert.deepEqual(publishedPage(syntheticRows,500),pages[4]);
 assert.equal(publishedPage(syntheticRows,NaN).page,0);
 assert.deepEqual(publishedPage(syntheticRows.slice(0,3),4),{page:0,pages:1,group:syntheticRows.slice(0,3)});
 assert.deepEqual(publishedPage([],1),{page:0,pages:0,group:[]});
});

test('the authentic portfolio section is discoverable by documented composition, not inferred motion or another sector',()=>{
 const x=make();
 const section=['kolesidis-portfolio-about'];
 assert.deepEqual(ids(x.search({category:'portfolio',text:'michael kolesidis'})),section);
 for(const text of ['Pannelli sovrapposti','overlapping panels'])assert.deepEqual(ids(x.search({text})),section);
 assert.deepEqual(ids(x.search({facets:{layout:['layout.overlapping-panels'],surface:['surface.web'],sector:['sector.creative']}})),section);
 assert.deepEqual(x.search({category:'portfolio',facets:{surface:['surface.desktop']}}),[]);
 for(const text of ['motion','cucina','fitness','prenotazione'])assert.deepEqual(x.search({category:'portfolio',text}),[],text);
});

test('audiovisual TV and creative desktop masks remain distinct; absent media contexts do not broaden',()=>{
 const x=make();
 const tv=['ocenfin-series-next-episode'],lumen=['lumen-raw-2-1-0-object-mask'];
 assert.deepEqual(ids(x.search({category:'audiovisual',text:'FILA DI EPISODI'})),tv);
 assert.deepEqual(ids(x.search({facets:{surface:['surface.tv'],sector:['sector.audiovisual.television'],component:['component.episode-strip']}})),tv);
 assert.deepEqual(ids(x.search({category:'creativeTool',text:'object mask',facets:{surface:['surface.desktop']}})),lumen);
 assert.deepEqual(x.search({facets:{surface:['surface.tv'],component:['component.object-mask']}}),[]);
 assert.deepEqual(x.search({category:'narrative',text:'televisione'}),[]);
 assert.deepEqual(x.search({category:'audiovisual',text:'mobile'}),[]);
 assert.deepEqual(x.search({category:'audiovisual',text:'animazione'}),[]);
 assert.deepEqual(x.search({category:'creativeTool',text:'maschera automatica'}),[]);
});

test('customer availability in the Odoo manual is not a class, staff roster, booking receipt or payment',()=>{
 const x=make(), expected=['odoo-tennis-resource-slot'];
 for(const text of ['campo da tennis','scegliere un orario','tennis court','calendar customer']){
   assert.deepEqual(ids(x.search({text})),expected,text);
 }
 assert.deepEqual(ids(x.search({facets:{sector:['sector.sport.courts'],actor:['actor.customer'],flow:['flow.slot-selection']}})),expected);
 for(const text of ['lezione Pilates','conferma','confirmation','booked','conferma prenotazione','cassa ristorante','riduzione movimento','mobile','posti rimasti','operator calendar']){
   assert.deepEqual(x.search({text}),[],text);
 }
 assert.deepEqual(x.search({facets:{task:['task.choose-slot'],surface:['surface.desktop']}}),[]);
 assert.deepEqual(ids(x.search({text:'scope selector'})),['analytics-usa']);
 assert.deepEqual(ids(x.search({text:'editorial masthead'})),['pdr-masthead-2012']);
});

test('Odoo date-slot capture indexes the visible time-zone control without promising its behavior',()=>{
 const x=make(), expected=['odoo-tennis-resource-slot'];
 for(const text of ['fuso orario','time zone','Timezone','calendar time zone','campo da tennis fuso orario']){
   assert.deepEqual(ids(x.search({text})),expected,text);
 }
 assert.deepEqual(ids(x.search(filter('component','component.time-zone'))),expected);
 for(const text of ['conversione del fuso orario','automatic time zone conversion','change time zone','fuso orario mobile','staff time zone','conferma prenotazione','pagamento','lezione Pilates']){
   assert.deepEqual(x.search({text}),[],text);
 }
 assert.deepEqual(x.search({facets:{component:['component.time-zone'],sector:['sector.culture']}}),[]);
});
