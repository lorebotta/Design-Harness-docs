/** Browser, real shipped fonts/mark and UI; no provider. This is not an OS-window or taste test. */
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {startBridge} from '../server.mjs';
const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE||'playwright-core');
const app={project_id:'p',session_id:'s',projects:[{id:'p',name:'Officina'}],sessions:[{id:'s',title:'Manifesto'}],messages:[],candidates:[{id:'p1',title:'Quadro'}],preview_id:'p1'};
const operations=[];const b=await startBridge({invoke:async({v,id,op})=>{
 operations.push(op);if(op==='workspace.get')return {v,id,ok:true,output:app};
 if(op==='preview.get')return {v,id,ok:true,output:{html:'<!doctype html><title>Quadro</title><h1>Quadro</h1>'}};
 throw Error('Read-only test does not expect this operation');
}});let browser;
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_BIN||undefined,chromiumSandbox:true,headless:true});
 const page=await browser.newPage({viewport:{width:320,height:568},reducedMotion:'reduce'}),fonts=new Map();
 page.on('response',r=>{if(r.url().includes('/fonts/'))fonts.set(new URL(r.url()).pathname,[r.status(),r.headers()['content-type']]);});
 await page.goto(b.url);await page.locator('#engine-status').getByText('Studio connesso').waitFor();
 await page.frameLocator('#workspace-view iframe').getByText('Quadro',{exact:true}).waitFor();
 async function viaTabs(selector){for(let i=0;i<55;i++){if(await page.locator(selector).evaluate(e=>e===document.activeElement))return;await page.keyboard.press('Tab');}throw Error('Keyboard could not reach '+selector);}
 await viaTabs('[data-pane="chat"]');await page.keyboard.press('Enter');await viaTabs('#brief');
 await page.keyboard.type('Una bozza da non perdere');await viaTabs('[data-pane="work"]');await page.keyboard.press('Enter');
 assert.ok(await page.locator('#workspace-view').isVisible());await viaTabs('[data-pane="chat"]');await page.keyboard.press('Enter');
 assert.equal(await page.locator('#brief').inputValue(),'Una bozza da non perdere');assert.ok(operations.every(op=>['workspace.get','preview.get'].includes(op)));
 for(const width of [320,390,768,1024,1440]){await page.setViewportSize({width,height:840});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));}
 // Queue and project-list changes must not steal keyboard focus or repeat a live-region announcement.
 await page.getByRole('button',{name:'Officina',exact:true}).focus();
 await page.evaluate(()=>{window.statusMutations=0;new MutationObserver(records=>window.statusMutations+=records.length)
  .observe(document.querySelector('#engine-status'),{childList:true,characterData:true,subtree:true});});
 const nextPoll=page.waitForResponse(async r=>r.url()===b.origin+'/rpc'&&r.ok()&&(await r.json()).output?.events?.[0]?.id==='background');
 app.events=[{id:'background',phase:'research'}];app.projects.push({id:'other',name:'Altro studio'});
 await nextPoll;await page.getByRole('button',{name:'Altro studio',exact:true}).waitFor();
 assert.equal(await page.evaluate(()=>document.activeElement.dataset.itemId),'p');assert.equal(await page.evaluate(()=>window.statusMutations),0);
 const result=await page.evaluate(async()=>{
  for(const font of ['400 18px Plex','700 18px Plex','400 28px Lora'])await document.fonts.load(font,'Studio');
  await document.fonts.ready;
  const faces=[...document.fonts].map(x=>[x.family,x.weight,x.status]);
  const img=new Image();img.src='/mark.svg';await img.decode();
  const ico=[];for(const size of [16,20,24,30,32,36,40,48,64,96,256]){
   const c=document.createElement('canvas');c.width=size;c.height=size;
   const ctx=c.getContext('2d',{willReadFrequently:true});ctx.drawImage(img,0,0,size,size);
   const pixels=ctx.getImageData(0,0,size,size).data;let visible=0;for(let i=3;i<pixels.length;i+=4)if(pixels[i]>127)visible++;
   const opaque=(x,y)=>pixels[4*(Math.floor(y*size/64)*size+Math.floor(x*size/64))+3]>127;
   ico.push({size,visible,left:opaque(15,54),right:opaque(49,54),gap:!opaque(32,54),aperture:!opaque(22,36)});
  }
  return {faces,ico,headingFont:getComputedStyle(document.querySelector('#session-name')).fontFamily,bodyFont:getComputedStyle(document.body).fontFamily};
 });
 assert.equal(fonts.size,3);assert.ok([...fonts.values()].every(([s,m])=>s===200&&m==='font/ttf'));
 assert.ok(result.faces.length===3&&result.faces.every(([, ,status])=>status==='loaded'));assert.match(result.headingFont,/^Lora/);assert.match(result.bodyFont,/^Plex/);
 assert.ok(result.ico.every(x=>x.visible>x.size*x.size*.25&&x.left&&x.right&&x.gap&&x.aperture));
 console.log(JSON.stringify({browser:browser.version(),viewportCSS:'320x568',keyboardRoundTripPreservesDraft:true,backgroundUpdatesPreserveFocus:true,noSpuriousStatusAnnouncements:true,noWrites:true,fontResponses:[...fonts],...result,limits:'Raster structure and theme samples, not native Windows display or recognisability in a human study.'},null,2));
}finally{await browser?.close();await b.close();}
