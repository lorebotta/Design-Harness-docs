// Static inspection only. No draft authority, filesystem, engine writes or provider.
import {randomBytes,timingSafeEqual} from 'node:crypto';
import {previewBundle} from './preview.mjs';

export const pairLimit=64*1024; // canonical base64 plus envelope fits the existing 96 KiB RPC cap
const id=value=>typeof value==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(value);
const plain=value=>!!value&&typeof value==='object'&&!Array.isArray(value);
const count=(value,keys)=>plain(value)&&Object.keys(value).length===keys.length&&keys.every(k=>Object.hasOwn(value,k));
const number=value=>Number.isSafeInteger(value)&&value>=1&&value<=0xffffffff;
const nonce=()=>randomBytes(18).toString('base64url');
const sameToken=(a,b)=>typeof a==='string'&&/^[A-Za-z0-9_-]{24}$/.test(a)&&
 typeof b==='string'&&timingSafeEqual(Buffer.from(a),Buffer.from(b));
const scope=(p,s)=>id(p)&&id(s)?JSON.stringify([p,s]):null;
const decoder=new TextDecoder('utf-8',{fatal:true});
function draftPart(value){
 if(typeof value!=='string'||value.length>Math.ceil(pairLimit/3)*4||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(value))throw Error();
 const bytes=Buffer.from(value,'base64');
 if(bytes.toString('base64')!==value||bytes.length===0||bytes.length>pairLimit)throw Error();
 const text=decoder.decode(bytes);
 if(text.includes('\0'))throw Error();
 return {text,bytes};
}
const passive=(html,styles)=>previewBundle({html,assets:styles?{
 'styles.css':{media:'text/css',b64:styles.bytes.toString('base64')}
}:{}});
const invalid={status:400,code:'LOCAL_DRAFT_DATA',detail:'Scegli due documenti HTML distinti e, se serve, il relativo styles.css. Limite complessivo: 64 KiB.'};
const stale={status:409,code:'LOCAL_DRAFT_SCOPE',detail:'Le tavole sono cambiate. Riapri Confronta nella serie corrente.'};

export function localDraftWindow({mount,remove,allowed}){
 let sequence=0,selection=null,owner=null,opened=null;
 // Only requests already counted by the bridge can hold this per-scope fence.
 const mutating=new Map();
 function clear(){
  if(!opened)return;
  clearTimeout(opened.timer);
  for(const key of opened.keys)remove(key);
  opened=null;
 }
 function invalidate(value){
  if(value!==undefined&&value!==selection)return;
  sequence++;owner=null;clear();
 }
 function begin(v){
  const next=scope(v.input.project_id,v.input.session_id);
  if(next!==selection){invalidate();selection=next;}
  return {sequence:++sequence,scope:next,startedDuringMutation:mutating.has(next)};
 }
 function startMutation(input){
  const key=scope(input.project_id,input.session_id);
  if(!key)return null;
  mutating.set(key,(mutating.get(key)??0)+1);
  invalidate(key);
  return key;
 }
 function settleMutation(key){
  if(!key)return;
  // Do not infer success or failure from the reply. A separate fresh
  // workspace read is the only way to prepare another local comparison.
  invalidate(key);
  const number=mutating.get(key);
  if(number===1)mutating.delete(key);else mutating.set(key,number-1);
 }
 function observe(v,read,r){
  if(r?.v!==1||r.id!==v.id||r.ok!==true||Object.hasOwn(r,'error')||!plain(r.output?.studio)){
   if(read.sequence===sequence)invalidate();
   return r;
  }
  const doc={...r.output.studio};delete doc.local_draft_pair_receipt;
  if(read.sequence===sequence){
   const {project_id:p,session_id:s}=r.output,boards=doc.boards;
   let key;
   if(read.scope&&!read.startedDuringMutation&&!mutating.has(read.scope)&&
      scope(p,s)===read.scope&&doc.project_id===p&&doc.session_id===s&&
      doc.view==='gallery'&&doc.state==='gallery'&&doc.chosen===null&&!doc.active_version&&
      !doc.recovery_notice&&Array.isArray(doc.explorations)&&doc.explorations.at(-1)?.status!=='running'&&
      Array.isArray(doc.versions)&&doc.versions.length===0&&number(doc.revision)&&number(doc.round)&&
      Array.isArray(boards)&&boards.length===2&&boards.every(b=>id(b?.id))&&boards[0].id!==boards[1].id){
    const ids=boards.map(b=>b.id).sort();
    key=JSON.stringify([read.scope,doc.revision,doc.round,ids]);
    if(owner?.key!==key){clear();owner={key,scope:read.scope,ids,receipt:nonce()};}
    doc.local_draft_pair_receipt=owner.receipt;
   }else invalidate();
  }
  return {...r,output:{...r.output,studio:doc}};
 }
 function compare(input){
  if(!owner||!sameToken(input.receipt,owner.receipt))return stale;
  if(input.action==='close'){
   if(!count(input,['action','receipt','pair'])||typeof input.pair!=='string')return invalid;
   if(opened&&sameToken(input.pair,opened.pair))clear();
   return {output:{closed:true}};
  }
  if(mutating.has(owner.scope)||!allowed(owner.scope))return stale;
  if(input.action!=='compare'||!count(input,['action','receipt','drafts'])||
     !Array.isArray(input.drafts)||input.drafts.length!==2)return invalid;
  const ids=input.drafts.map(d=>d?.id);
  if(new Set(ids).size!==2||!ids.every(id=>owner.ids.includes(id)))return stale;
  let views;
  try{
   views=input.drafts.map(d=>{
    const css=Object.hasOwn(d,'styles');
    if(!count(d,css?['id','html','styles']:['id','html']))throw Error();
    const html=draftPart(d.html),styles=css?draftPart(d.styles):null;
    if(!/<html(?:[ \t\r\n]|>)/i.test(html.text))throw Error();
    return {id:d.id,html,styles};
   });
   if(views.reduce((n,x)=>n+x.html.bytes.length+(x.styles?.bytes.length??0),0)>pairLimit||
      (views[0].html.bytes.equals(views[1].html.bytes)&&
       (views[0].styles?.bytes??Buffer.alloc(0)).equals(views[1].styles?.bytes??Buffer.alloc(0))))return invalid;
   views=views.map(v=>({id:v.id,bundle:passive(v.html.text,v.styles)}));
   if(views.some(v=>!v.bundle?.html))return invalid;
  }catch{return invalid;}
  clear();
  const pair=nonce();
  const mounts=views.map(({id,bundle})=>{
   const {key,url}=mount(bundle,owner.scope);
   return {id,key,url,limited:bundle.warnings.length>0};
  });
  const timer=setTimeout(()=>{if(opened?.pair===pair)clear();},90_000);
  timer.unref();
  opened={pair,keys:mounts.map(m=>m.key),timer};
  return {output:{pair,frames:mounts.map(({id,url,limited})=>({id,url,limited}))}};
 }
 return {begin,observe,invalidate,startMutation,settleMutation,compare,clear};
}
