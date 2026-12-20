import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'

process.env.DISABLE_SYSTEM_FONTS_LOAD = '1'
const {createCanvas} = createRequire(new URL('../workers/boards/package.json', import.meta.url))('@napi-rs/canvas')
const sha = bytes => createHash('sha256').update(bytes).digest('hex')

test('Studio verifica marchio e foto all’apertura di ogni larghezza e conserva la prova nominativa', t => {
  const dir = mkdtempSync(join(tmpdir(), 'harness-visibility-'))
  t.after(() => rmSync(dir, {recursive:true, force:true}))
  const env = {...process.env, DESIGN_HARNESS_HOME:join(dir,'home')}
  function rpc(op,input) {
    const p = spawnSync(process.env.DESIGN_HARNESS_BIN,['ui'],{
      env, input:JSON.stringify({v:1,id:'fixture',op,input}),encoding:'utf8',timeout:150000,maxBuffer:8<<20
    })
    assert.ifError(p.error)
    assert.equal(p.status,0,p.stderr)
    const reply = JSON.parse(p.stdout)
    assert.equal(reply.ok,true,p.stdout)
    return reply.output
  }
  const project = rpc('project.create',{name:'Prova locale'})
  const ids = rpc('session.create',{...project,title:'Sala'})
  const kinds = ['logo','photo']
  let doc = rpc('message.send',{...ids,text:'Identità della sala',required_materials:kinds})
  const act = command => doc = rpc('studio',{...ids,command:{revision:doc.revision,...command}})
  for (const kind of kinds) {
    const c = createCanvas(120,60), ctx = c.getContext('2d')
    ctx.fillStyle = kind==='logo'?'#216665':'#803306'
    ctx.fillRect(0,0,120,60)
    const bytes = c.toBuffer('image/png'), file = join(dir,kind+'.png')
    writeFileSync(file,bytes)
    rpc('library',{...project,command:{action:'import',file,source:{
      id:kind,image_id:kind+'.png',sha256:sha(bytes),role:'asset',origin:'Locale',criterion:'Intero',
      task:'sala',limits:'Interno',permissions:{local:true,vision:true,index:true,external:false},
      material:{kind,identification:'Prova sintetica',license:'Concessione interna',
        metadata_url:'https://example.invalid/'+kind,modify:false,website:true,distribute:false}
    }}})
  }
  const layout = (width,fill,y) => ({width,height:640,layers:[
    {type:'rect',x:0,y:0,width,height:640,fill},
    ...kinds.map((kind,i)=>({type:'image',file:kind+'.png',fit:'contain',width:120,height:60,x:20+150*i,y}))
  ]})
  for (const question of ['Ingresso?','Interno?']) act({action:'research',question,query:{task:'sala'}})
  for (const [i,study] of doc.studies.entries()) {
    const design = layout(1024,i?'#812321':'#123456',i?280:20)
    if (i) design.layers.push({type:'rect',x:40,y:20,width:480,height:180,fill:'#fffcee'})
    act({action:'compose',title:study.question,concept:i?'Una soglia':'La sala intera',
      behavior:'Scegli una sala',preserve:'La firma',study_id:study.id,layout:design,
      observations:kinds.map(id=>({id,detail:'Segno',decision:'Intero'}))})
  }
  const board_id = doc.boards[0].id
  for (const [i,frame] of ['mobile','interior','interaction'].entries()) {
    act({action:'extend',id:board_id,frame,layout:layout(i?1024:390,'#fffcee',20+80*i)})
  }
  act({action:'plan',steps:[{action:'click',role:'button',name:'Scegli'},{action:'expectVisible',role:'button',name:'Scelto'}]})
  act({action:'choose',id:board_id})
  const html = `<!doctype html><html lang="it"><title>Sala</title><style>img{display:block;width:120px;height:auto}</style>
    <main><h1>Sala</h1><img src="logo.png" alt="Marchio"><img src="photo.png" alt="Sala">
    <button onclick="this.textContent='Scelto'">Scegli</button></main></html>`
  const broken = html.replace('</style>','@media(max-width:390px){img+img{display:none}}</style>')
  act({action:'implement',board_id,html:broken})
  const first = doc.versions[0]
  assert.equal(first.technical,'FAIL',JSON.stringify(first))
  const capture = first.captures.find(v=>v.viewport==='390x844')
  act({action:'diagnose',run_id:first.run_id,viewport:capture.viewport,sha256:capture.sha256,
    problem:'Foto assente',effect:'Sala non riconoscibile',preserve:'Marchio'})
  act({action:'implement',board_id,html,parent:first.run_id})
  assert.equal(doc.versions[1].technical,'PASS',JSON.stringify(doc.versions[1]))
  const vaults=join(env.DESIGN_HARNESS_HOME,'vaults'), vault=join(vaults,readdirSync(vaults)[0])
  const db=new DatabaseSync(join(vault,'project.sqlite'),{readOnly:true})
  try {
    for (const v of doc.versions) {
      const renders=db.prepare("SELECT digest FROM artifacts WHERE run_id=? AND id GLOB '*-render-*'").all(v.run_id)
      assert.equal(renders.length,6)
      for (const {digest} of renders) {
        const row=JSON.parse(readFileSync(join(vault,'blobs',digest),'utf8'))
        const {width,height}=row.subject.viewport
        const current=v.captures.find(c=>c.viewport===width+'x'+height)
        assert.equal(row.evidence.viewport,current.sha256+'.png')
        assert.equal(row.imageChecks.length,2)
        for (const check of row.imageChecks) {
          if (v===doc.versions[0]&&width<=390&&check.kind==='photo') {
            assert.equal(check.reason,'NO_VERIFIABLE_LOCAL_IMG')
          } else {
            assert.equal(check.file,check.kind+'.png')
            assert.equal(check.whole,true)
            assert.ok(check.changedPixels>0)
            const name=row.evidence['without_'+check.kind]
            assert.equal(sha(readFileSync(join(vault,'blobs',name.slice(0,-4))))+'.png',name)
          }
        }
      }
    }
  } finally {db.close()}
})
