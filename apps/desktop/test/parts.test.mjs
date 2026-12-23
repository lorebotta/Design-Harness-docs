import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {address,check,explain,level,progress,projectName,ranked,scene,speak,spent,t,taste} from '../public/parts.js';

const board=(id,more={})=>({id,title:id,frames:{},layouts:{page:'x'},...more});
const doc=(more={})=>({boards:[],explorations:[],versions:[],...more});

test('one scene follows from the saved state, also for older projects',()=>{
  assert.equal(scene(null),'start');
  assert.equal(scene(doc()),'ask');
  assert.equal(scene(doc({boards:[board('a')]})),'gallery');
  assert.equal(scene(doc({boards:[board('a')],chosen:'a'})),'chosen');
  assert.equal(scene(doc({boards:[board('a')],chosen:'a',active_version:'r'})),'site');
  assert.equal(scene(doc({active_version:'r',explorations:[{status:'running'}]})),'work');
  assert.equal(scene(doc({job:{running:true}})),'work');
});
test('the recommended proposal comes first and unjudged ones last',()=>{
  const d=doc({boards:[board('x'),board('b'),board('a')],atelier:{advice:{board_id:'a',views:[{board_id:'a',strength:'s'},{board_id:null},{board_id:'b'}]}}});
  assert.deepEqual(ranked(d).map(b=>[b.id,b.advised]),[['a',true],['b',false],['x',false]]);
  assert.deepEqual(ranked(doc({boards:[board('x'),board('y')]})).map(b=>b.id),['x','y']);
});
test('progress marks what is done, running and next',()=>{
  const d=doc({atelier:{site:{}},explorations:[{status:'running',step:'openings'}]});
  assert.deepEqual(progress(d).rows.map(r=>r.state),['fatto','fatto','fatto','in corso','da fare','da fare','da fare']);
  assert.equal(progress(doc({chosen:'a',explorations:[{status:'running',step:'checks'}]})).action,'realize');
  assert.equal(progress(doc({boards:[board('a')],explorations:[{status:'running',step:'critique'}],job:{running:true,action:'delegate'}})).action,'delegate');
});
test('addresses are completed, and only public web pages are accepted',()=>{
  assert.equal(address('www.esempio.it'),'https://www.esempio.it/');
  assert.equal(address('http://esempio.it/a'),'http://esempio.it/a');
  assert.equal(address('  '),null);
  for(const bad of ['file:///c:/x','javascript:alert(1)','localhost','https://me:pw@esempio.it'])assert.equal(address(bad),undefined,bad);
  assert.equal(projectName('https://www.esempio.it/a','x'),'esempio.it');
  assert.equal(projectName(null,'Un sito per il mio forno a Prato centro'),'Un sito per il mio forno');
});
test('codes become plain words and unknown codes stay visible',()=>{
  assert.match(explain({code:'AUTH_REQUIRED'}),/Accedi/);
  assert.match(explain('SOMETHING_NEW'),/SOMETHING_NEW/);
  assert.match(explain('MODEL_UNAVAILABLE'),/modello/);
  assert.deepEqual(['xhigh','max','brandnew'].map(level),['Molto alto','Massimo','Brandnew']);
  assert.match(explain({code:'constructor'}),/constructor/);
  assert.equal(check('flow-320'),'A 320 px i passi di prova non arrivano in fondo.');
  assert.equal(check('axe-auto-1440'),'A 1440 px il controllo di accessibilità trova un problema serio.');
  assert.equal(check('job'),'La verifica non è arrivata in fondo.');
});
test('usage adds what the client declared, and a taste fits the memory',()=>{
  assert.deepEqual(spent(doc({explorations:[{receipts:[{tokens:3},{}]},{receipts:[{tokens:4}]}]})),{calls:3,tokens:7});
  const line=taste(true,{study:'è\n'.repeat(600),url:'https://esempio.it/'});
  assert.ok(Buffer.byteLength(line)<=512&&!/\p{Cc}/u.test(line)&&line.startsWith('Mi piace: '));
});
test('every sentence of the window has its English version',()=>{
  const italian=/[àèéìòù]|\b(il|lo|gli|della?|delle|del|che|non|una|per|con|sono|nel|alla|tuo|tua|sito|questa|richiest[ae]|proposte)\b/i;
  const pairs=['app','parts'].flatMap(name=>{
    const code=readFileSync(new URL('../public/'+name+'.js',import.meta.url),'utf8').replace(/^\s*(\/\/|\/?\*).*$/gm,'');
    // Whatever follows `t(` or sits in a pair is paired: the English half must not be Italian.
    const said=[...code.matchAll(/'((?:[^'\\\n]|\\.)*)',\s*'((?:[^'\\\n]|\\.)*)'/g)].filter(m=>italian.test(m[1]));
    const alone=code.replace(/'(?:[^'\\\n]|\\.)*',\s*'(?:[^'\\\n]|\\.)*'/g,'').match(/'(?:[^'\\\n]|\\.)*'/g).filter(s=>italian.test(s));
    assert.deepEqual(alone,[],name);
    return said;
  });
  assert.ok(pairs.length>90);
  for(const [,it,en] of pairs)assert.doesNotMatch(en,/[àèéìòù]|\b(gli|della?|delle|che|una|sono|nel|alla|tuo|tua|sito|questa|proposte)\b/i,it);
  speak('en');
  try{
    assert.equal(t('Ferma','Stop'),'Stop');
    assert.match(explain('QUOTA_EXHAUSTED'),/usage limit/);assert.match(explain('NEW'),/went wrong \(NEW\)/);
    assert.equal(check('flow-320'),'At 320 px the test steps do not reach the end.');
    assert.equal(progress(doc()).rows.at(-1).label,'I compare them blind with the original');
  }finally{speak('it');}
});
