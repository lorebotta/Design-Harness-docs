import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,realpath,rm,writeFile,symlink,access} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {register} from '../register-linux.mjs';
test('menu entry quotes paths, handles Unicode, reinstalls idempotently and removes own files',async t=>{
 const base=await mkdtemp(join(tmpdir(),'Studio città % '));t.after(()=>rm(base,{recursive:true,force:true}));
 const exe=join(base,'motore % locale');await writeFile(exe,'#!/bin/sh\nexit 0',{mode:0o700});
 assert.equal((await register({base,binary:exe})).state,'registered');const dest=join(base,'applications/design-harness-desktop.desktop');const text=await readFile(dest,'utf8');
 const expected=(await realpath(exe)).replaceAll('\\','\\\\').replaceAll('%','%%');
 assert.ok(text.includes('Exec="'+expected+'" desktop'));assert.equal((await register({base,binary:exe})).state,'unchanged');
 assert.equal((await register({base,action:'remove'})).state,'removed');await assert.rejects(access(dest));await access(exe);
});
test('refuses to overwrite user modifications, preserving unrelated files on removal',async t=>{
 const base=await mkdtemp(join(tmpdir(),'dh-reg-'));t.after(()=>rm(base,{recursive:true,force:true}));const exe=process.execPath;
 await register({base,binary:exe});const dest=join(base,'applications/design-harness-desktop.desktop');await writeFile(dest,'custom contents');await assert.rejects(register({base,binary:exe}),/modificat/);
 const outcome=await register({base,action:'remove'});assert.deepEqual(outcome.preserved,['menu']);assert.equal(await readFile(dest,'utf8'),'custom contents');
});
test('refuses symbolic links within the integration location',async t=>{
 const base=await mkdtemp(join(tmpdir(),'dh-reglink-'));t.after(()=>rm(base,{recursive:true,force:true}));
 const target=await mkdtemp(join(base,'target-'));
 await symlink(target,join(base,'applications'),process.platform==='win32'?'junction':'dir');
 await assert.rejects(register({base,binary:process.execPath}),/non sicuro/);
});
