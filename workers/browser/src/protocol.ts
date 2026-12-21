// Versioned, closed protocol. Both peers validate envelopes; pages never supply commands.
import flow from './flow-contract.json' with {type:'json'};
export const MAX_FRAME=1_048_576;
export const MAX_STEPS=flow.max_steps;
const IDENT=/^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/;
export type FlowDetail={
 step?:number;field:'steps'|'step'|'action'|'role'|'name'|'value';
 category:'INVALID_LENGTH'|'UNKNOWN_FIELD'|'UNSUPPORTED_ACTION'|'UNSUPPORTED_ROLE'|'INVALID_NAME'|'UNEXPECTED_TARGET'|'INVALID_VALUE'|'UNEXPECTED_VALUE'|'UNSUPPORTED_KEY'|'NONLOCAL_ROUTE';
};
export class Fault extends Error {
  constructor(public readonly code:string, detail:string, public readonly retryable=false,public readonly flow?:FlowDetail){super(detail);}
}
export type Op='hello'|'capture'|'inspect'|'exercise'|'audit'|'close';
export type Viewport={width:number;height:number;dpr:number};
export const roles:readonly string[]=flow.roles;
export type Role=Parameters<import('playwright').Page['getByRole']>[0];
export type Step={action:string;role?:Role;name?:string;value?:string};
export type RequiredImages=Partial<Record<'logo'|'photo',string[]>>;
export type Input={candidate:string;route:string;origin_id:'preview1';viewport:Viewport;state:string;locale:string;steps:Step[];reduced_motion:boolean;audit_reached:boolean;required_images?:RequiredImages;whole_images?:string[]};
export type Request={v:1;id:string;run:string;op:Op;timeout_ms:number;input:Record<string,unknown>};
export function record(x:unknown):x is Record<string,unknown>{return x!==null && typeof x==='object' && !Array.isArray(x);}
function bad(message:string,flow?:FlowDetail):never {throw new Fault('INVALID_REQUEST',message,false,flow);}
function fields(obj:unknown,keys:string[]):asserts obj is Record<string,unknown>{if(!record(obj)||Object.keys(obj).some(k=>!keys.includes(k))) bad('Unrecognized object or field');}
function integer(x:unknown,min:number,max:number):x is number{return Number.isSafeInteger(x)&&Number(x)>=min&&Number(x)<=max;}
export function validId(x:unknown):x is string{return typeof x==='string'&&IDENT.test(x)&&x!=='.'&&x!=='..';}
export function localRoute(x:unknown):x is string{
 if(typeof x!=='string'||x.length>flow.max_route_units||!x.startsWith('/')||x.startsWith('//')||/[\\\u0000-\u001f]/.test(x))return false;
 try{const u=new URL(x,'http://preview.invalid');return u.origin==='http://preview.invalid' && !u.username && !u.password && !u.searchParams.has('token');}catch{return false;}
}
export function envelope(data:unknown):Request{
 fields(data,['v','id','run','op','timeout_ms','input']);
 if(data.v!==1)throw new Fault('PROTOCOL_VERSION','Worker requires protocol v1');
 if(!validId(data.id)||!validId(data.run)||typeof data.op!=='string'||!['hello','close','capture','inspect','exercise','audit'].includes(data.op)||!integer(data.timeout_ms,100,120000)||!record(data.input))bad('Invalid envelope');
 if(data.op==='hello'||data.op==='close')fields(data.input,[]);
 return data as Request;
}
function step(raw:unknown,index:number):Step{
 const reject=(field:FlowDetail['field'],category:FlowDetail['category'],message:string):never=>bad(message,{step:index+1,field,category});
 if(!record(raw)||Object.keys(raw).some(k=>!['action','role','name','value'].includes(k)))return reject('step','UNKNOWN_FIELD','Unrecognized object or field');
 const action=raw.action,role=raw.role,name=raw.name,value=raw.value;
 const form=typeof action==='string'?flow.forms.find(f=>f.actions.includes(action)):undefined;
 if(!form)return reject('action','UNSUPPORTED_ACTION','Unsupported action');
 if(form.target){
  if(typeof role!=='string'||!roles.includes(role))return reject('role','UNSUPPORTED_ROLE','Use a supported accessible role');
  if(typeof name!=='string'||name.length>flow.max_name_units)return reject('name','INVALID_NAME','Use an exact accessible name');
 }else{
  if(role!==undefined)return reject('role','UNEXPECTED_TARGET','Unexpected target');
  if(name!==undefined)return reject('name','UNEXPECTED_TARGET','Unexpected target');
 }
 if(form.value!=='none'){
  if(typeof value!=='string'||value.length>flow.max_value_units)return reject('value','INVALID_VALUE','Invalid value');
  if(form.value==='key'&&!flow.keys.includes(value))return reject('value','UNSUPPORTED_KEY','Unsupported key');
  if(form.value==='local_route'&&!localRoute(value))return reject('value','NONLOCAL_ROUTE','Expected local path');
 }else if(value!==undefined)return reject('value','UNEXPECTED_VALUE','Unexpected value');
 return raw as Step;
}
export function parseInput(obj:Record<string,unknown>,op:Op):Input{
 fields(obj,['candidate','route','origin_id','viewport','state','locale','steps','reduced_motion',...(op==='capture'?['required_images','whole_images']:[]),...(op==='exercise'?['audit_reached']:[])]);
 if(obj.required_images!==undefined||obj.whole_images!==undefined){
  fields(obj.required_images,['logo','photo']);
  const groups=Object.values(obj.required_images);
  const names=(v:unknown):v is string[]=>Array.isArray(v)&&v.every(s=>typeof s==='string'&&/^[a-zA-Z0-9_-][a-zA-Z0-9_.-]{0,175}\.png$/.test(s));
  if(!groups.length||groups.some(v=>!names(v)||!v.length)||new Set(groups.flat()).size!==groups.flat().length||
    (obj.whole_images!==undefined&&!names(obj.whole_images)))bad('Expected disjoint local PNG file lists');
 }
 if(!validId(obj.candidate)||!validId(obj.state)||!localRoute(obj.route)||obj.origin_id!=='preview1'||!['it-IT','en-US'].includes(String(obj.locale)))bad('Invalid preview request');
 fields(obj.viewport,['width','height','dpr']);
 if(!integer(obj.viewport.width,240,2400)||!integer(obj.viewport.height,240,1800)||!integer(obj.viewport.dpr,1,2))bad('Invalid viewport');
 if(obj.reduced_motion!==undefined&&typeof obj.reduced_motion!=='boolean')bad('Invalid motion setting');
 if(op==='exercise'){if(!Array.isArray(obj.steps)||!obj.steps.length||obj.steps.length>MAX_STEPS)bad('Exercise needs 1–40 typed steps',{field:'steps',category:'INVALID_LENGTH'});}
 else if(obj.steps!==undefined)bad('Steps only allowed for exercise');
 const steps=((obj.steps??[]) as unknown[]).map(step);
 if(obj.audit_reached!==undefined&&typeof obj.audit_reached!=='boolean')bad('Invalid reached-state audit setting');
 if(obj.audit_reached===true&&!['expectVisible','expectExactText','expectFocus'].includes(steps.at(-1)?.action??''))
  bad('Reached-state audit requires a final observable DOM assertion');
 return {...obj,steps,reduced_motion:obj.reduced_motion===true,audit_reached:obj.audit_reached===true} as Input;
}
