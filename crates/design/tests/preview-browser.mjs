// Real browser smoke test of the editable portable renderer. It never uses a network origin;
// every response is authored by this file. A missing usable sandbox is an error, not a pass.
// Build: cargo build -p design-harness-design --example render_design
// Run: node crates/design/tests/preview-browser.mjs target/debug/examples/render_design
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
const require=createRequire(new URL('../../../workers/browser/package.json',import.meta.url));
const {chromium}=require('playwright');
const renderer=process.argv[2];if(!renderer)throw Error('Provide the compiled render_design example');
const concept={
  id:'check',title:'Atelier · Calendario',thesis:'Mettere il prossimo appuntamento al primo posto',
  primary_task:'Leggere il luogo del prossimo appuntamento',mobile:'Ordine unico',risk:'Dettagli inizialmente chiusi',
  layout:'sequence',navigation:'anchors',presentation:'list',interaction:'details',references:[],omissions:[],
  sections:[{id:'today',title:'Oggi',entries:[{id:'one',title:'Rilievo della luce',body:'Appuntamento al laboratorio.',meta:'09:15'}]},
    {id:'tomorrow',title:'Domani',entries:[{id:'two',title:'Preparazione materiali',body:'Controllare le carte disponibili.',meta:'10:00'}]}]
};
const render=c=>{
 const r=spawnSync(resolve(renderer),[],{input:JSON.stringify(c),encoding:'utf8',timeout:10000});
 assert.equal(r.status,0,r.stderr);return JSON.parse(r.stdout);
};
const a=render(concept);const b=render({...concept,id:'alternate',layout:'collection',presentation:'table',interaction:'expanded'});
const browser=await chromium.launch({headless:true,chromiumSandbox:true,executablePath:process.env.DESIGN_HARNESS_CHROMIUM||undefined,timeout:15000});
const screenshots=[];
try{
 for(const [w,h] of [[390,844],[1440,900]]){
  const pair=[];
  for(const [label,c] of [['compact',a],['overview',b]]){
   const ctx=await browser.newContext({viewport:{width:w,height:h},reducedMotion:'reduce',locale:'it-IT',serviceWorkers:'block',acceptDownloads:false});
   try{
    await ctx.route('**/*',async r=>{
     const u=new URL(r.request().url());
     if(u.origin!=='https://design-test.invalid')return await r.abort();
     if(u.pathname==='/')return await r.fulfill({contentType:'text/html; charset=UTF-8',body:c.html});
     if(u.pathname==='/style.css')return await r.fulfill({contentType:'text/css',body:c.css});
     return await r.fulfill({status:404,body:''});
    });
    const page=await ctx.newPage();await page.goto('https://design-test.invalid/');
    assert.equal(await page.title(),concept.title);
    const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth);
    assert.equal(overflow,false,label+' overflows at '+w);
    if(label==='compact'){
     const details=page.locator('details').first();const summary=details.locator('summary');
     assert.equal(await details.getAttribute('open'),null);
     await summary.focus();await page.keyboard.press('Enter');assert.equal(await details.locator('p').isVisible(),true);assert.equal(await details.locator('p').innerText(),'Appuntamento al laboratorio.');
     await page.keyboard.press('Space');assert.equal(await details.locator('p').isVisible(),false);
    }else{
     assert.equal(await page.getByRole('table').count(),2);assert.equal(await page.getByText('Appuntamento al laboratorio.').isVisible(),true);
    }
    await page.getByRole('link',{name:'Domani',exact:true}).click();
    assert.equal(new URL(page.url()).hash,'#s-tomorrow');assert.equal(await page.getByRole('heading',{name:'Domani',exact:true}).isVisible(),true);
    const png=await page.screenshot({fullPage:true});assert.ok(png.length>1000);
    pair.push(createHash('sha256').update(png).digest('hex'));
   }finally{await ctx.close();}
  }
  assert.notEqual(pair[0],pair[1],'Different presentations must not have identical pixels');
  screenshots.push({viewport:[w,h],sha256:pair});
 }
 console.log(JSON.stringify({ok:true,renderer:'design-harness-design',browser:browser.version(),checks:['native disclosure both keyboard directions','fragment navigation','table alternative','responsive widths without document overflow','four real screenshot digests'],screenshots},null,2));
}finally{await browser.close();}
