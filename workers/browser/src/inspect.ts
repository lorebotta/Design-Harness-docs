import type {Page} from 'playwright';
import {createHash} from 'node:crypto';

// Keep the v1 envelope/metrics and their consumers stable. Layout observations
// describe CSS geometry, not paint-level truth, usability, taste or human gaze.
const cssTolerance = 2;
const shortHash = (s:string) => createHash('sha256').update(s).digest('hex').slice(0,20);
type Box = [number,number,number,number];

export async function inspectPage(page:Page){
  const result=await page.evaluate(({tol})=>{
    const limit={scan:4096,nodes:480,wrappers:960,hops:96,relations:2880,repetitions:64,neighbors:3,labels:8,images:8192};
    const round=(n:number,d=100)=>Math.round(n*d)/d;
    const clean=(s:string)=>s.slice(0,300).trim().replace(/\s+/gu,' ').slice(0,96);
    const rect=(r:DOMRect):Box=>[round(r.x),round(r.y),round(r.width),round(r.height)];
    const doc=(r:Box):Box=>[round(r[0]+scrollX),round(r[1]+scrollY),r[2],r[3]];
    const viewport:Box=[0,0,innerWidth,innerHeight];
    const right=(b:Box)=>b[0]+b[2],bottom=(b:Box)=>b[1]+b[3];
    const area=(b:Box)=>b[2]*b[3];
    const intersect=(a:Box,b:Box,x=true,y=true):Box=>{
      const l=x?Math.max(a[0],b[0]):a[0],t=y?Math.max(a[1],b[1]):a[1];
      return [round(l),round(t),round(Math.max(0,(x?Math.min(right(a),right(b)):right(a))-l)),
        round(Math.max(0,(y?Math.min(bottom(a),bottom(b)):bottom(a))-t))];
    };
    const accepted=new Set([
      'alert','alertdialog','application','article','banner','button','caption','cell','checkbox','columnheader','combobox',
      'complementary','contentinfo','definition','dialog','directory','document','feed','figure','form','generic','grid',
      'gridcell','group','heading','image','img','label','line','link','list','listbox','listitem','log','main','marquee',
      'math','menu','menubar','menuitem','menuitemcheckbox','menuitemradio','meter','navigation','none','note','option',
      'paragraph','presentation','progressbar','radio','radiogroup','region','row','rowgroup','rowheader','scrollbar',
      'search','searchbox','section','separator','slider','spinbutton','status','summary','switch','tab','table','tablist',
      'tabpanel','term','textbox','timer','toolbar','tooltip','tree','treegrid','treeitem'
    ]);
    const fixed:Record<string,string>={
      article:'article',aside:'complementary',button:'button',dialog:'dialog',fieldset:'group',figure:'figure',
      footer:'contentinfo',form:'form',header:'banner',img:'image',label:'label',li:'listitem',main:'main',
      menu:'list',nav:'navigation',ol:'list',section:'section',summary:'summary',table:'table',tbody:'rowgroup',
      td:'cell',textarea:'textbox',tfoot:'rowgroup',th:'columnheader',thead:'rowgroup',tr:'row',ul:'list',
    };
    const fieldRoles:Record<string,string>={button:'button',checkbox:'checkbox',email:'input',file:'input',
      number:'spinbutton',radio:'radio',range:'slider',reset:'button',search:'searchbox',submit:'button'};
    const semantic=(e:Element)=>{
      const r=e.getAttribute('role')?.slice(0,128).trim().split(/\s+/u).find(s=>accepted.has(s));
      if(r&&r!=='none'&&r!=='presentation')return r==='img'?'image':r;
      const t=e.localName;
      if(r==='none'||r==='presentation')return null;
      if(t==='a')return e.hasAttribute('href')?'link':null;
      if(t==='input'){
        const k=(e as HTMLInputElement).type;
        return k==='hidden'?null:fieldRoles[k]??'input';
      }
      if(t==='select')return (e as HTMLSelectElement).multiple?'listbox':'combobox';
      return /^h[1-6]$/u.test(t)?'heading':Object.hasOwn(fixed,t)?fixed[t]??null:null;
    };
    const textOf=(el:Element)=>{
      // Bounded text used transiently for pseudonyms. Neither live form values nor
      // submitted user content, IDs, title URLs, node HTML or raw strings enter the graph.
      const walker=document.createTreeWalker(el,NodeFilter.SHOW_ELEMENT|NodeFilter.SHOW_TEXT,{
        acceptNode:n=>n.nodeType===Node.ELEMENT_NODE&&['script','style','template'].includes((n as Element).localName)
          ?NodeFilter.FILTER_REJECT:NodeFilter.FILTER_ACCEPT
      });
      let text='';
      for(let n=walker.nextNode(),i=0;n&&i<56&&text.length<96;n=walker.nextNode(),i++){
        if(n.nodeType!==Node.TEXT_NODE)continue;
        text+=(text?' ':'')+(n.nodeValue??'').slice(0,120);
      }
      return clean(text);
    };
    const tokens=(e:Element,k:string)=>(e.getAttribute(k)??'').slice(0,512).trim().split(/\s+/u).filter(Boolean).slice(0,limit.labels);
    const named=(e:Element,k:string)=>clean(tokens(e,k).map(id=>{
      const target=document.getElementById(id);
      return target&&target!==e?textOf(target):'';
    }).filter(Boolean).join(' '));
    const aria=(e:Element)=>named(e,'aria-labelledby')||clean(e.getAttribute('aria-label')??'');
    const labelCache=new WeakMap<Element,HTMLLabelElement[]>();
    const nativeLabels=(e:Element):HTMLLabelElement[]=>{
      const cached=labelCache.get(e);if(cached)return cached;
      const labels=(e as HTMLInputElement).labels;
      const sample:HTMLLabelElement[]=[];
      for(let i=0;labels&&i<Math.min(labels.length,limit.labels);i++){
        const label=labels.item(i);if(label)sample.push(label);
      }
      labelCache.set(e,sample);
      return sample;
    };
    const textRoles=new Set(['link','button','heading','label','legend','option','summary','term','tab','menuitem','status',
      'checkbox','radio','switch','note','paragraph','caption']);
    const meaningfulParents=new Set(['article','region','section','form','group','list','listitem','row','table',
      'main','navigation','complementary','grid','dialog','figure']);
    const ctxName=(e:Element)=>{
      const label=aria(e);
      if(label)return label;
      for(let child=e.firstElementChild,i=0;child&&i<12;child=child.nextElementSibling,i++){
        if(/^h[1-6]$/u.test(child.localName)||child.localName==='legend')return textOf(child);
        if(child.localName==='header'){
          for(let head=child.firstElementChild,j=0;head&&j<8;head=head.nextElementSibling,j++){
            if(/^h[1-6]$/u.test(head.localName))return textOf(head);
          }
        }
      }
      return '';
    };
    const names=(e:Element,role:string)=>{
      // Legacy semanticKey is retained (some consumers use its v1 digest).
      const old=clean(e.getAttribute('aria-label')||e.getAttribute('alt')||e.getAttribute('title')||'');
      const legacy=old||textOf(e);
      const explicit=aria(e);const connected=nativeLabels(e).map(textOf).filter(Boolean).join(' ');
      const native=role==='image'?clean(e.getAttribute('alt')??''):'';
      const fromText=textRoles.has(role)?textOf(e):'';
      return [legacy,clean(explicit||connected||native||fromText||ctxName(e)||e.getAttribute('title')||'')] as const;
    };
    const fonts=/^(?:system-ui|ui-sans-serif|ui-serif|ui-monospace|ui-rounded|sans-serif|serif|monospace|cursive|fantasy|math|emoji|arial|arial black|helvetica(?: neue)?|georgia|verdana|tahoma|trebuchet ms|courier(?: new)?|times(?: new roman)?|inter|roboto|noto (?:sans|serif)|segoe ui|ubuntu|fira (?:code|sans)|source (?:sans|serif) [23])$/iu;
    const safeFont=(s:string)=>{
      const stack=s.split(',').map(x=>x.trim().replace(/^['"]|['"]$/gu,''));
      // Do not export a fabricated or truncated stack as a CSS observation.
      // Custom/unrecognized families can contain project or personal names.
      return stack.length<=16&&stack.every(x=>fonts.test(x))?stack.join(', '):null;
    };
    const styleCache=new WeakMap<Element,CSSStyleDeclaration>();
    const getStyle=(e:Element)=>{
      const old=styleCache.get(e);if(old)return old;
      const s=getComputedStyle(e);styleCache.set(e,s);return s;
    };
    const isClip=(x:string)=>x==='scroll'||x==='auto'||x==='hidden'||x==='clip';
    const group=(s:CSSStyleDeclaration):string|null=>{
      if(s.display.includes('grid'))return 'grid';
      if(s.display.includes('flex'))return 'flex';
      if(s.columnCount!=='auto'&&Number(s.columnCount)>1)return 'columns';
      if(isClip(s.overflowX)||isClip(s.overflowY))return 'overflow';
      return null;
    };
    type Listed={el:Element; id:string; role:string; layoutGroup:string|null};
    type Scanned={el:Element; role:string; captured:string|null; cohortParent:string|null};
    const list:Listed[]=[];
    const scanned:Scanned[]=[];
    const seen=new Map<Element,Listed>();
    const stats={scanned:0,total:0,wrappers:0,depthCapped:false,wrapperChecksCapped:false,relationsCapped:false,repetitionsCapped:false};
    const closest=(start:Element|null,measure=false):Listed|undefined=>{
      let p=start;
      for(let i=0;p&&i<limit.hops;i++,p=p.parentElement){
        const q=seen.get(p);
        if(q&&(!measure||semantic(p)!==null))return q;
      }
      if(p)stats.depthCapped=true;
    };
    const walker=document.createTreeWalker(document.body??document.documentElement,NodeFilter.SHOW_ELEMENT);
    const visited:Element[]=[];
    for(let n=walker.nextNode();n;n=walker.nextNode()){
      if(visited.length>=limit.scan){stats.scanned=limit.scan+1;break;}
      visited.push(n as Element);
    }
    const scanCapped=stats.scanned>limit.scan;
    stats.scanned=visited.length;
    const labelTargets=new Set<Element>();
    for(const n of visited){
      if(!semantic(n))continue;
      for(const token of tokens(n,'aria-labelledby')){
        const label=document.getElementById(token);
        if(label&&label!==n)labelTargets.add(label);
      }
    }
    for(const e of visited){
      let role=semantic(e)??(labelTargets.has(e)?'label':null);
      let layoutGroup:string|null=null;
      if(e instanceof HTMLElement&&['div','section','main','article','aside','form','ul','ol','fieldset','nav','header','footer','figure'].includes(e.localName)
          && (role!==null||e.children.length>=1)){
        if(stats.wrappers<limit.wrappers){
          stats.wrappers++;
          const s=getStyle(e);
          const kind=group(s);
          if(kind==='overflow'||e.children.length>=2)layoutGroup=kind;
        }else{stats.wrapperChecksCapped=true;}
      }
      // A CSS-only wrapper records geometry without inventing an accessibility
      // role or making the legacy visible-structure gate prefer a cosmetic wrapper.
      if(!role&&layoutGroup)role='generic';
      if(role){
        stats.total++;
        const cohortParent=closest(e.parentElement)?.id??null;
        let captured:null|string=null;
        if(list.length<limit.nodes){
          captured='n'+list.length;
          const item={el:e,id:captured,role,layoutGroup};
          list.push(item);seen.set(e,item);
        }
        scanned.push({el:e,role,captured,cohortParent});
      }
    }
    const rawNodes=list.map(({el:e,id,role,layoutGroup},domIndex)=>{
      const b=rect(e.getBoundingClientRect());const s=getStyle(e);
      const parent=closest(e.parentElement);
      const reference=parent?rect(parent.el.getBoundingClientRect()):viewport;
      const normalized=reference[2]>0&&reference[3]>0?
        [round((b[0]-reference[0])/reference[2],10000),round((b[1]-reference[1])/reference[3],10000),
          round(b[2]/reference[2],10000),round(b[3]/reference[3],10000)]:null;
      let hidden=s.display==='none'||s.visibility==='hidden'||s.visibility==='collapse'||s.opacity==='0'||area(b)===0;
      let hiddenFromAria=false;
      let clip=b,complex=false,clippingAncestor=false,depth=0;
      let a:Element|null=e;
      let positioned:{offset:Element|null}|null=null;
      while(a&&depth<limit.hops){
        const st=getStyle(a);
        if(st.opacity==='0'||st.contentVisibility==='hidden')hidden=true;
        if(a.getAttribute('aria-hidden')==='true'||a.hasAttribute('inert'))hiddenFromAria=true;
        if(st.clipPath!=='none'||st.maskImage!=='none'||st.transform!=='none'
            ||(st.clip!=='auto'&&st.clip!==''))complex=true;
        if(a!==e&&a!==document.documentElement&&a!==document.body){
          const x=isClip(st.overflowX),y=isClip(st.overflowY);
          const paint=st.contain.split(/\s+/u).some(v=>v==='paint'||v==='strict'||v==='content');
          if(x||y||paint){
            clippingAncestor=true;
            const margin=st.getPropertyValue('overflow-clip-margin').trim();
            const r=rect(a.getBoundingClientRect());
            // Rectangular overflow accounts for the padding box. For a positioned
            // descendant whose containing block escapes this scroller, we do not
            // assert clipping. CSS transforms, radii, masks and clip paths are not
            // certified from a border box, either.
            const radii=[st.borderTopLeftRadius,st.borderTopRightRadius,st.borderBottomLeftRadius,st.borderBottomRightRadius];
            const escapes=positioned!==null&&(!positioned.offset||!a.contains(positioned.offset));
            if(escapes||st.transform!=='none'||(margin!==''&&margin!=='0px')||radii.some(v=>!/^0px(?: 0px)?$/u.test(v)))complex=true;
            else{
              const ref:Box=[r[0]+a.clientLeft,r[1]+a.clientTop,a.clientWidth,a.clientHeight];
              clip=intersect(clip,ref,x||paint,y||paint);
            }
          }
        }
        if(st.position==='absolute'||st.position==='fixed')positioned={offset:a instanceof HTMLElement?a.offsetParent:null};
        a=a.parentElement;depth++;
      }
      if(a){complex=true;stats.depthCapped=true;}
      const offscreen=area(intersect(b,viewport))===0&&area(b)>0;
      const exposed=intersect(clip,viewport);
      const clipStatus=hidden?'not_measured':area(clip)===0?'fully_clipped':complex?'unknown_complex':
        area(clip)+0.01<area(b)?'partially_clipped':'not_clipped';
      const points:[number,number][]=[[0.5,0.5],[0.2,0.2],[0.8,0.2],[0.2,0.8],[0.8,0.8]];
      let hits=0;let samples=0;let coveredCenter:boolean|null=null;
      if(!hidden&&!complex&&area(exposed)>0&&s.pointerEvents!=='none'){
        for(const [x,y] of points){
          const hit=document.elementFromPoint(exposed[0]+exposed[2]*x,exposed[1]+exposed[3]*y);
          if(!hit)continue;
          const covers=!(hit===e||e.contains(hit)||hit.contains(e));
          if(x===0.5&&y===0.5)coveredCenter=covers;
          samples++;
          if(covers)hits++;
        }
      }
      const occlusion=samples===0?'unknown':hits===0?'no_hits_covered':hits===samples?'all_hits_covered':'some_hits_covered';
      const computedFont=safeFont(s.fontFamily);
      const [legacy,name]=names(e,role);
      const context:string[]=[];
      let ancestor=closest(e.parentElement,true);
      for(let hops=0;ancestor&&context.length<2&&hops<12;hops++){
        if(meaningfulParents.has(ancestor.role)){
          const label=ctxName(ancestor.el);
          context.push(ancestor.role+(label?'\0'+label:''));
        }
        ancestor=closest(ancestor.el.parentElement,true);
      }
      const labelIds=new Set<string>();
      for(const lab of nativeLabels(e)){
        const key=seen.get(lab)?.id;
        if(key)labelIds.add(key);
      }
      for(const label of tokens(e,'aria-labelledby')){
        const el=document.getElementById(label);
        const key=el?seen.get(el)?.id:undefined;
        if(key&&key!==id)labelIds.add(key);
      }
      return {
        id,role,box:doc(b),visible:!hidden,hiddenFromAria,offscreen,coveredCenter,source:'dom' as const,domIndex,
        style:{font:computedFont,size:s.fontSize,weight:s.fontWeight,line:s.lineHeight,color:s.color,
          background:s.backgroundColor,padding:s.padding,textAlign:s.textAlign},
        fontProvenance:computedFont===null?'unrecognized_stack_omitted':'computed_family_not_glyph_fonts',layoutGroup,container:parent?.id??null,referenceBox:doc(reference),viewportBox:b,normalized,
        scrollOffset:parent?[parent.el.scrollLeft,parent.el.scrollTop]:[scrollX,scrollY],
        clip:{status:clipStatus,clippingAncestor,visibleViewportBox:area(exposed)>0?exposed:null,source:'css_overflow_and_rectangles'},
        occlusion:{status:occlusion,coveredSamples:hits,totalSamples:samples,source:'element_from_point_not_paint'},
        labelIds:[...labelIds],
        // These bounded strings cross only the local browser-worker boundary;
        // the worker pseudonymizes before returning the graph.
        context,name,legacy,
      };
    });
    const edges:{from:string;to:string;type:string;confidence:number}[]=[];
    const labels:{from:string;to:string;source:string}[]=[];
    for(const node of rawNodes){
      const prior=rawNodes[node.domIndex-1];
      if(node.container)edges.push({from:node.container,to:node.id,type:'contains',confidence:1});
      if(prior)edges.push({from:prior.id,to:node.id,type:'dom-order',confidence:1});
      for(const label of node.labelIds)labels.push({from:label,to:node.id,source:'html_label_or_aria_labelledby'});
    }
    const siblings=new Map<string|null,typeof rawNodes>();
    for(const n of rawNodes){
      if(!n.visible||n.clip.status==='fully_clipped')continue;
      const arr=siblings.get(n.container)??[];arr.push(n);siblings.set(n.container,arr);
    }
    const direction=(container:string|null)=>{
      const el=container?list[Number(container.slice(1))]?.el:document.documentElement;
      return el&&getStyle(el).direction==='rtl'?-1:1;
    };
    const relations:{from:string;to:string;container:string|null;gap:number;overlap:boolean;
      xAligned:string[];yAligned:string[];source:string}[]=[];
    const spatialOrders:{container:string|null;order:string[];source:string;axisPolicy:string}[]=[];
    const nearby=(a:Box,b:Box)=>Math.hypot(Math.max(0,a[0]-right(b),b[0]-right(a)),Math.max(0,a[1]-bottom(b),b[1]-bottom(a)));
    for(const [container,children] of siblings){
      if(children.length<2)continue;
      const sorted=(axis:0|1)=>[...children].sort((a,b)=>a.viewportBox[axis]-b.viewportBox[axis]||a.domIndex-b.domIndex);
      const dir=direction(container);
      const spatial=[...children].sort((a,b)=>Math.round(a.viewportBox[1]/tol)-Math.round(b.viewportBox[1]/tol)
        ||dir*(a.viewportBox[0]-b.viewportBox[0])||a.domIndex-b.domIndex);
      spatialOrders.push({container,order:spatial.map(x=>x.id),source:'css_box_top_then_inline',
        axisPolicy:dir===-1?'physical_top_then_right':'physical_top_then_left'});
      const used=new Set<string>();
      const axes=['start','center','end'];
      const align=(a:Box,b:Box,d:0|1)=>{
        const extent=d===0?2:3;
        return axes.filter((_,i)=>Math.abs(a[d]+a[extent]*(i/2)-b[d]-b[extent]*(i/2))<=tol);
      };
      for(const order of [spatial,sorted(0),sorted(1),children]){
        for(let i=0;i<order.length;i++){
          for(let j=i+1;j<Math.min(order.length,i+1+limit.neighbors);j++){
            const l=order[i],r=order[j];
            if(!l||!r)continue;
            const [a,b]=l.domIndex<r.domIndex?[l,r]:[r,l];
            const key=a.id+':'+b.id;
            if(used.has(key))continue;
            used.add(key);
            const gap=nearby(a.viewportBox,b.viewportBox);
            if(gap>192)continue;
            if(relations.length>=limit.relations){stats.relationsCapped=true;continue;}
            relations.push({from:a.id,to:b.id,container,gap:round(gap),
              overlap:area(intersect(a.viewportBox,b.viewportBox))>0,xAligned:align(a.viewportBox,b.viewportBox,0),
              yAligned:align(a.viewportBox,b.viewportBox,1),source:'css_rectangles_not_optical_alignment'});
          }
        }
      }
    }
    const repetition=new Map<string,{container:string|null;role:string;idx:number;sample:{id:string;ordinal:number}[]}>();
    const motif=(s:Scanned)=>{
      const roles:string[]=[];
      for(let ch=s.el.firstElementChild,i=0;ch&&i<12;ch=ch.nextElementSibling,i++)roles.push(semantic(ch)??'wrapper');
      return s.role+':'+roles.join(',');
    };
    for(const s of scanned){
      if(!['listitem','article','row','option','cell','group'].includes(s.role))continue;
      const k=(s.cohortParent??'root')+'\0'+motif(s);
      const old=repetition.get(k)??{container:s.cohortParent,role:s.role,idx:0,sample:[]};
      old.idx++;
      if(s.captured&&old.sample.length<8)old.sample.push({id:s.captured,ordinal:old.idx});
      repetition.set(k,old);
    }
    const repeated=[...repetition.values()].filter(v=>v.idx>=2&&v.sample.length>0);
    stats.repetitionsCapped=repeated.length>limit.repetitions;
    const repetitions=repeated.slice(0,limit.repetitions).map(v=>({container:v.container,role:v.role,
      countInScan:v.idx,countComplete:!scanCapped&&!stats.wrapperChecksCapped&&!stats.depthCapped,sample:v.sample,
      source:'adjacent_scope_dom_role_motif'}));
    if(document.images.length>limit.images)throw Error('GRAPH_IMAGE_TELEMETRY_LIMIT');
    let brokenImages=0;
    for(const im of document.images)if(im.complete&&im.naturalWidth===0)brokenImages++;
    return {nodes:rawNodes,edges,total:stats.total,truncated:scanCapped||stats.total>list.length||stats.depthCapped||stats.wrapperChecksCapped,
      layout:{version:2,measurement:'observed_geometry_not_perceived_order_or_optical_judgment',alignmentToleranceCssPx:tol,
        documentScrollCssPx:[scrollX,scrollY],cssToDevicePixelRatio:devicePixelRatio,limits:limit,
        coverage:{...stats,scanCapped,totalIsLowerBound:scanCapped||stats.wrapperChecksCapped},labels,relations,repetitions,spatialOrders},
      metrics:{viewport:[innerWidth,innerHeight],document:[document.documentElement.scrollWidth,document.documentElement.scrollHeight],
        horizontalOverflow:Math.max(0,document.documentElement.scrollWidth-innerWidth),dpr:devicePixelRatio,fontsStatus:document.fonts.status,brokenImages}};
  },{tol:cssTolerance});
  const fingerprints=new Map<string,number>();
  const nodes=result.nodes.map(({name,legacy,context,labelIds:_localLabelIds,...n})=>{
    const semanticKey=shortHash(n.role+'\0'+legacy);
    const contextKey=shortHash(JSON.stringify([n.role,name,context]));
    fingerprints.set(contextKey,(fingerprints.get(contextKey)??0)+1);
    return {...n,semanticKey,contextKey,nameSource:'bounded_dom_label_approximation'};
  });
  return {...result,nodes:nodes.map(n=>{
    const ambiguous=(fingerprints.get(n.contextKey)??0)>1;
    return {...n,logicalId:ambiguous?null:n.contextKey,ambiguous};
  })};
}
