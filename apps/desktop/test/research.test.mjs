import test from 'node:test';
import assert from 'node:assert/strict';
import {publicPage, publicAddress, collect, inspect} from '../research.mjs';

const page='https://studio.example.org/sala/';

test('Gli URL del marchio seguono la base dichiarata dal sito',()=>{
  assert.equal(collect(page,'<base href="https://media.example.org/brand/"><img src="logo.png">')[0].url,'https://media.example.org/brand/logo.png');
  assert.equal(collect(page,'<base href="http://127.0.0.1/"><img src="logo.png">').length,0);
});

test('La ricognizione individua foto, marchi e profili, mantiene separati i segnaposto',()=>{
  const results=collect(page,`
    <script>alert('not executed')</script>
    <script type="application/ld+json">{"@graph":[{"logo":{"url":"/segno.svg"},"image":["/a.jpg"],"sameAs":["https://www.instagram.com/studio/"]}]}</script>
    <a href="https://www.tripadvisor.it/Restaurant_Review-x.html">Recensioni</a>
    <a href="https://instagram.com.evil.example.org/acc">falso</a>
    <img alt="Logo dello studio" src="/segno.svg">
    <img alt="Insegna logo" src="marchio.webp?v=912">
    <meta property="og:image" content="/a.jpg">
    <picture><source srcset="/p-300.jpg 300w, /p-1600.jpg 1600w"><img src="/p-300.jpg"></picture>
    <div style="background-image:url('https://cdn.example.org/70.jpg')"></div>
    <div style="background-image: url(/product-placeholder-food.jpg)"></div>
    <img src="/placeholders/studio.webp">
    <img src="/a.png?token=segreto"><img src="http://127.0.0.1/x">
    <script type="application/ld+json">{"invalid"</script>
  `);
  const result=kind=>results.filter(item=>item.kind===kind).map(item=>item.url);
  assert.deepEqual(result('logo'),['https://studio.example.org/segno.svg',page+'marchio.webp?v=912']);
  assert.deepEqual(result('social'),['https://www.instagram.com/studio/']);
  assert.deepEqual(result('review'),['https://www.tripadvisor.it/Restaurant_Review-x.html']);
  assert.equal(result('photo').filter(s=>s.endsWith('/a.jpg')).length,1);
  assert.ok(result('photo').some(s=>s.endsWith('/p-1600.jpg')));
  assert.ok(result('photo').includes('https://cdn.example.org/70.jpg'));
  assert.equal(result('placeholder').length,1);
  assert.equal(result('unverified').length,1);
  assert.doesNotMatch(JSON.stringify(results),/segreto|127\.0|evil|alert/);
  assert.equal(collect(page,'<img src="a.png">'.repeat(999)).length,1);
});

test('Le foto del luogo e le immagini di post e recensioni pubblicate nel sito conservano la provenienza',()=>{
  const found=collect(page,`
    <img src="/ospite.jpg">
    <script type="application/ld+json">${JSON.stringify({
      '@type':'LocalBusiness',logo:'/firma.png',
      photo:{'@type':'ImageObject',contentUrl:'/sala.jpg'},
      review:[{'@type':'Review',image:['/ospite.jpg','/firma.png'],url:'https://www.tripadvisor.it/ShowUserReviews-a.html',
        author:{image:'/ritratto.jpg'},reviewBody:'testo riservato',associatedMedia:{'@type':'VideoObject',contentUrl:'/film.mov'}}],
      hasPart:[{'@type':'SocialMediaPosting',url:'https://instagram.com/p/abc/',associatedMedia:[
        {'@type':'ImageObject',contentUrl:'/foto-post.webp'}, {'@type':'ImageObject',url:'https://cdn.example.org/file.jpg?token=segreto'}]},
        {'@type':'ImageObject',contentUrl:'/panorama.png'}]
    })}</script>
    <img src="/foto-post.webp">
    <script type="application/ld+json">{"@graph":[{"@type":"Review","image":"/altra.jpg"}]}</script>`);
  const candidate=name=>found.find(e=>e.url.endsWith(name));
  assert.equal(candidate('sala.jpg')?.kind,'photo');
  assert.equal(candidate('panorama.png')?.kind,'photo');
  assert.equal(candidate('firma.png')?.kind,'logo');
  for(const [name,via] of [['foto-post.webp','social'],['ospite.jpg','review'],['altra.jpg','review']]){
    assert.deepEqual(candidate(name),{kind:'unverified',url:'https://studio.example.org/'+name,via});
  }
  assert.equal(candidate('/p/abc/')?.kind,'social');
  assert.equal(candidate('ShowUserReviews-a.html')?.kind,'review');
  assert.doesNotMatch(JSON.stringify(found),/ritratto|segreto|film\.mov|testo riservato/);
});

test('Il sito può pubblicare immagini di clienti e post anche nei microdati HTML',()=>{
  const found=collect(page,`
    <article itemscope itemtype="https://schema.org/Review">
      <a itemprop="author" href="https://instagram.com/ospite/"><img src="/utente.jpg"></a>
      <div itemprop="image" itemscope itemtype="https://schema.org/ImageObject">
        <link itemprop="contentUrl" href="/sala.webp">
      </div>
      <picture><source srcset="/interno.webp 800w, /interno-hd.webp 1600w"><img src="/interno.jpg"></picture>
    </article>
    <section itemscope itemtype="http://schema.org/SocialMediaPosting">
      <a href="https://instagram.com/p/123/"><img src="/storia.jpg"></a>
      <meta itemprop="image" content="/piatto.jpg">
      <meta itemprop="image" content="/altro.jpg?token=segreto">
    </section>
    <div itemscope itemtype="https://schema.org.evil.example.org/Review"><img src="/sede.jpg"></div>
    <img src="/sala.webp">`);
  const candidates=via=>found.filter(i=>i.kind==='unverified'&&i.via===via).map(i=>new URL(i.url).pathname).sort();
  assert.deepEqual(candidates('review'),['/interno-hd.webp','/interno.jpg','/sala.webp']);
  assert.deepEqual(candidates('social'),['/piatto.jpg','/storia.jpg']);
  assert.ok(found.some(i=>i.kind==='photo'&&i.url.endsWith('/sede.jpg')));
  assert.ok(found.some(i=>i.kind==='social'&&i.url.endsWith('/p/123/')));
  assert.doesNotMatch(JSON.stringify(found),/utente|ospite|segreto/);
});

test('Una pagina social o di recensioni esplicita non attesta che una foto sia del posto',()=>{
  for(const [url,via] of [['https://www.instagram.com/p/abc/','social'],['https://www.tripadvisor.it/ShowUserReviews-x','review']]){
    const found=collect(url,'<meta property="og:image" content="https://media.example.org/image.jpg">');
    assert.deepEqual(found,[{kind:'unverified',via,url:'https://media.example.org/image.jpg'}]);
  }
});

test('Il marchio dichiarato dal sito rimane distinto dai loghi dei post e delle recensioni',()=>{
  const found=collect(page,`
    <div itemscope itemtype="https://schema.org/LocalBusiness">
      <link itemprop="logo" href="/firma.png">
      <meta itemprop="photo" content="/sede.webp">
      <div itemprop="logo" itemscope itemtype="https://schema.org/ImageObject">
        <span><link itemprop="contentUrl" href="/firma-grande.png"></span>
      </div>
      <div itemprop="video" itemscope itemtype="https://schema.org/VideoObject">
        <link itemprop="contentUrl" href="/film.mov">
      </div>
      <div itemscope itemtype="https://schema.org/Review">
        <link itemprop="logo" href="/ospite.png">
      </div>
    </div>
    <script type="application/ld+json">{"@type":"Review","logo":"/portale.png"}</script>`);
  assert.deepEqual(found.filter(i=>i.kind==='logo').map(i=>new URL(i.url).pathname).sort(),['/firma-grande.png','/firma.png']);
  assert.ok(found.some(i=>i.kind==='photo'&&i.url.endsWith('/sede.webp')));
  assert.deepEqual(found.filter(i=>i.via==='review'&&i.kind==='unverified').map(i=>new URL(i.url).pathname).sort(),['/ospite.png','/portale.png']);
  assert.ok(!found.some(i=>i.url.includes('film.mov')));
  const post=collect('https://www.instagram.com/p/abc/','<script type="application/ld+json">{"@type":"Organization","logo":"/brand.png"}</script>');
  assert.deepEqual(post,[{kind:'unverified',via:'social',url:'https://www.instagram.com/brand.png'}]);
});

test('Un’immagine è una richiesta distinta, senza caricamento automatico e senza SVG attivo',async()=>{
  const {readImage}=await import('../research.mjs');
  const resolve=async()=>[{address:'93.184.216.34'}];
  const response=type=>(url,options,reply)=>{
    assert.equal(url.href,page+'logo.webp?v=12');
    reply({statusCode:200,headers:{'content-type':type},destroy(){},async *[Symbol.asyncIterator](){yield Buffer.from('bytes')}});
    return {on(){}};
  };
  assert.equal((await readImage(page+'logo.webp?v=12',resolve,response('image/webp'))).toString(),'bytes');
  await assert.rejects(readImage(page+'logo.webp?v=12',resolve,response('image/svg+xml')),/RESEARCH_UNAVAILABLE/);
  await assert.rejects(readImage(page+'logo.webp?token=x',resolve,response('image/webp')),/PUBLIC_PAGE_REQUIRED/);
});

test('Il documento non decide dove connettersi. Un solo host pubblico HTTPS senza credenziali',async()=>{
  for(const url of ['https://localhost','https://h.local/','https://0x7f000001/','https://[::1]/',
    'https://u:p@public.org/','https://pub.org:444/','http://pub.org/','file:///c:/path',
    'https://pub.org/?secret=q','https://pub.org/#x','https://intranet','https://local.home.arpa/']){
    assert.throws(()=>publicPage(url),/PUBLIC_PAGE_REQUIRED/,url);
  }
  for(const ip of ['0.0.0.0','127.0.0.1','169.254.169.254','10.1.1.1','100.75.1.1','172.31.0.1','192.0.2.1','192.168.1.1','198.18.3.1','224.1.2.3','255.255.255.255','::1'])assert.equal(publicAddress(ip),false,ip);
  assert.ok(publicAddress('93.184.216.34'));
  await assert.rejects(inspect(page,async()=>[{address:'93.184.216.34'},{address:'10.2.0.1'}]), /PUBLIC_PAGE_REQUIRED/);
});

test('La ricerca estesa autorizzata segue fino a tre pagine pertinenti dello stesso sito, rispetta robots e conserva le provenienze',async()=>{
  const {inspectSite}=await import('../research.mjs');
  const resolve=async()=>[{address:'93.184.216.34'}];
  const visits=[];
  const home='<a href="/news">Foto</a><a href="/team">Persone</a><a href="/the-studio">Luogo</a>'+
   '<a href="/gallery/">Foto</a><a href="/gallery/">Foto</a><a href="/gallery/nascosto">Altro</a>'+
   '<a href="/sala/">Home</a><a href="/chi-siamo">Profilo</a><a href="/photo?delete=1">Foto</a>'+
   '<a href="/photos/logout">Exit</a><a href="//second.example.org/gallery">Altro</a>'+
   '<a href="https://www.instagram.com/studio/">Canale</a><img src="/logo.png">';
  let rules='User-agent: *\nDisallow: /gallery/nascosto\nDisallow: /team\n';
  let code=200;
  const req=(u,options,receive)=>{
    visits.push(u.pathname);
    assert.equal(u.origin,new URL(page).origin);
    const robots=u.pathname==='/robots.txt';
    const html=u.href===page?home:'<img src="/logo.png"><img src="/local.jpg"><a href="/studio/altro">Ancora</a>';
    receive({statusCode:robots?code:200,headers:{'content-type':robots?'text/plain':'text/html'},destroy(){},
      async *[Symbol.asyncIterator](){yield Buffer.from(robots?rules:html)}});
    return {on(){}};
  };
  const reports=await inspectSite(page,resolve,req);
  assert.equal(reports.length,4);
  assert.deepEqual(visits.slice(0,2),['/robots.txt','/sala/']);
  assert.deepEqual(visits.slice(2).sort(),['/chi-siamo','/gallery/','/the-studio']);
  assert.equal(reports[0].items.find(i=>i.kind==='social').url,'https://www.instagram.com/studio/');
  assert.ok(reports.slice(1).every(r=>r.items.some(i=>i.url==='https://studio.example.org/local.jpg')));
  for(const disallow of ['User-agent: *\nDisallow: /','User-agent: DesignHarness\nDisallow: /sal*']){
    visits.length=0;rules=disallow;
    await assert.rejects(inspectSite(page,resolve,req),/RESEARCH_ROBOTS/);
    assert.deepEqual(visits,['/robots.txt']);
  }
  visits.length=0;code=503;
  await assert.rejects(inspectSite(page,resolve,req),/RESEARCH_ROBOTS/);
  assert.deepEqual(visits,['/robots.txt']);
  visits.length=0;code=404;
  assert.equal((await inspectSite(page,resolve,req)).length,4);
  assert.equal(visits.length,5);
});

test('Le regole robots seguono RFC 9309: caratteri jolly, precedenza, pause e reindirizzamenti',async()=>{
  const {robots}=await import('../research.mjs');
  const resolve=async()=>[{address:'93.184.216.34'}];
  const read=(replies)=>robots(new URL(page),resolve,(u,_,receive)=>{
    const {status=200,type='text/plain',body='',location}=replies[u.href]??{status:500};
    receive({statusCode:status,headers:{'content-type':type,location},destroy(){},async *[Symbol.asyncIterator](){yield Buffer.from(body)}});
    return {on(){}};
  });
  const file='https://studio.example.org/robots.txt',at=p=>'https://studio.example.org'+p;
  // The shape every large shop platform publishes: only parametrised pages are closed.
  const shop=await read({[file]:{body:'User-agent: *\nDisallow: /*?q=\nDisallow: /cart\nDisallow: /*.pdf$\nDisallow: /private/*/edit\nAllow: /cart/help\nSitemap: x\nnot a rule'}});
  for(const [path,ok] of [['/',true],['/products',true],['/search?q=a',false],['/cart/1',false],['/cart/help',true],
    ['/menu.pdf',false],['/menu.pdf.html',true],['/private/a/edit',false],['/private/a',true]])assert.equal(shop(at(path)),ok,path);
  assert.equal(shop.slow,false);
  const tie=await read({[file]:{body:'User-agent: *\nDisallow: /a\nAllow: /a\nCrawl-delay: 5'}});
  assert.equal(tie(at('/a')),true);assert.equal(tie.slow,true);
  assert.equal((await read({[file]:{body:'User-agent: other\nDisallow: /'}}))(at('/')),true);
  assert.equal((await read({[file]:{status:410}}))(at('/')),true);
  const moved='https://www.studio-example.org/robots.txt';
  assert.equal((await read({[file]:{status:301,location:moved},[moved]:{body:'User-agent: *\nDisallow: /'}}))(at('/')),false);
  for(const location of ['http://studio.example.org/robots.txt','https://127.0.0.1/',file])
    await assert.rejects(read({[file]:{status:302,location}}),/RESEARCH_ROBOTS/);
  await assert.rejects(read({[file]:{status:403}}),/RESEARCH_ROBOTS/);
});

test('Una sola richiesta GET senza reindirizzamenti o risorse secondarie',async()=>{
  let called=0;
  const resolve=async()=>[{address:'93.184.216.34'}];
  const req=(url,options,receive)=>{
    called++; assert.equal(String(url),page);
    assert.equal(options.agent,false);
    assert.equal(options.family,4);
    options.lookup('studio.example.org',{},(err,ip)=>{assert.ifError(err);assert.equal(ip,'93.184.216.34')});
    const body=Buffer.from('<img src="/interno.webp">');
    receive({statusCode:200,headers:{'content-type':'text/html'},async *[Symbol.asyncIterator](){yield body}});
    return {on(){}};
  };
  const out=await inspect(page,resolve,req);
  assert.equal(called,1);
  assert.equal(out.items.length,1);
  assert.equal(out.page,page);
  assert.match(out.sha256,/^[a-f0-9]{64}$/);
  for(const [statusCode,type,bytes] of [[302,'text/html',1],[200,'image/jpeg',1],[200,'text/html',2**21+1]]){
    const send=(url,opts,reply)=>{
      reply({statusCode,headers:{'content-type':type,location:'https://new.example.org/'},destroy(){},async *[Symbol.asyncIterator](){yield Buffer.alloc(bytes)}});
      return {on(){}};
    };
    await assert.rejects(inspect(page,resolve,send),/RESEARCH_UNAVAILABLE/);
  }
});
