/** Inspect a populated trial without editing the project or choosing a direction.
 * Run only with an explicit trial profile, browser and private output directory. */
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdtemp} from 'node:fs/promises';
import {isAbsolute,join} from 'node:path';
import {rpcRequest,startBridge} from '../server.mjs';

const env=process.env;
for(const key of ['DESIGN_HARNESS_BIN','DESIGN_HARNESS_HOME','DESIGN_HARNESS_UI_EVIDENCE','CHROMIUM_BIN','PLAYWRIGHT_MODULE']){
  assert.ok(isAbsolute(env[key]||''),key);
}
const [project_id,session_id]=process.argv.slice(2);
assert.ok(project_id&&session_id,'Supply the trial project and session IDs');
const read=async r=>{
  const {op,input}=r;
  assert.ok(op==='workspace.get'||(op==='studio'&&['picture','capture','compare'].includes(input.command?.action)));
  assert.ok(!input.project_id||input.project_id===project_id);
  assert.ok(!input.session_id||input.session_id===session_id);
  const out=await rpcRequest(env.DESIGN_HARNESS_BIN,r);
  if(op==='workspace.get'){
    assert.equal(out.output?.project_id,project_id);
    assert.equal(out.output?.session_id,session_id);
    assert.equal(out.output.projects.length,1);
    assert.equal(out.output.sessions.length,1);
  }
  return out;
};
const before=await read({v:1,id:'inspect',op:'workspace.get',input:{project_id,session_id}});
const state=before.output.studio;
assert.ok(state.boards.length>=2);
const {chromium}=createRequire(import.meta.url)(env.PLAYWRIGHT_MODULE);
const b=await startBridge({invoke:read});
let browser;
try{
  const path=await mkdtemp(join(env.DESIGN_HARNESS_UI_EVIDENCE,'gallery-'));
  browser=await chromium.launch({executablePath:env.CHROMIUM_BIN,chromiumSandbox:true,headless:true});
  const page=await browser.newPage({viewport:{width:1600,height:1000}});
  const failures=[];
  await page.route('**/*',route=>{
    const url=new URL(route.request().url());
    if(url.origin===new URL(b.url).origin)return route.continue();
    failures.push('external request');return route.abort();
  });
  page.on('pageerror',()=>failures.push('page error'));
  page.setDefaultTimeout(20000);
  await page.goto(b.url);
  await page.locator('.folio-image img').nth(state.boards.length-1).waitFor();
  if(state.explorations.at(-1)?.request.engine==='codex_sol'){
    assert.doesNotMatch(await page.locator('.local-progress').innerText(),/motore locale/i);
  }
  await page.evaluate(()=>document.fonts.ready);
  const screen=async (name,width,height)=>{
    await page.setViewportSize({width,height});
    const result=await page.locator('#directions').evaluate(root=>({
      clip:root.scrollWidth>root.clientWidth+1,
      widths:[...root.querySelectorAll('.folio-image img,.review-image img')].map(img=>img.naturalWidth)
    }));
    assert.equal(result.clip,false,'Unexpected gallery overflow at '+width);
    assert.ok(result.widths.every(w=>w>0));
    await page.screenshot({path:join(path,name+'.png')});
  };
  assert.equal(await page.locator('.folio-grid article').count(),state.boards.length);
  await screen('gallery',1740,1200);
  await screen('phone',390,844);
  for(const [frame,title] of [['mobile','Mobile'],['interior','Interno'],['interaction','Interazione'],['desktop','Desktop']]){
    const count=state.boards.filter(b=>b.frames[frame]).length;
    if(!count)continue;
    await page.getByRole('button',{name:title,exact:true}).click();
    await page.locator('.folio-image img').nth(count-1).waitFor();
    assert.equal(await page.locator('.folio-image img').count(),count);
    await screen(frame,1740,1200);
  }
  await page.getByRole('button',{name:'Confronta',exact:true}).click();
  await page.locator('.folio-image img').nth(1).waitFor();
  await screen('compare',1440,1000);
  await screen('small',320,740);
  if(state.versions.length){
    await page.getByRole('button',{name:'Versioni',exact:true}).click();
    const board=state.boards.find(b=>b.id===state.chosen);
    for(const key of ['desktop','mobile']){
      const {width,height}=board.frames[key];
      await page.getByLabel('Dimensioni della cattura').selectOption(width+'x'+height);
      await page.getByRole('button',{name:'Confronta con la tavola',exact:true}).click();
      const images=page.locator('.review-image img');
      await images.nth(1).waitFor();
      assert.deepEqual(await images.evaluateAll(nodes=>nodes.map(i=>[i.naturalWidth,i.naturalHeight])),
        [[width,height],[width,height]]);
      await screen('versions-'+key,1740,1200);
      await screen('versions-small-'+key,320,740);
      if(state.versions.find(v=>v.run_id===state.active_version)?.parent){
        await page.getByRole('button',{name:'Confronta con la precedente',exact:true}).click();
        await page.getByAltText(/^Prima · Versione /).waitFor();
        await page.getByAltText(/^Dopo · Versione /).waitFor();
        assert.deepEqual(await images.evaluateAll(nodes=>nodes.map(i=>[i.naturalWidth,i.naturalHeight])),
          [[width,height],[width,height]]);
        await screen('revision-'+key,1740,1200);
      }
    }
  }
  assert.deepEqual(failures,[]);
  const after=await read({v:1,id:'verify',op:'workspace.get',input:{project_id,session_id}});
  assert.equal(after.output.studio.revision,state.revision);
  console.log(JSON.stringify({path,boards:state.boards.length,revision:state.revision}));
} finally {await browser?.close();await b.close()}
