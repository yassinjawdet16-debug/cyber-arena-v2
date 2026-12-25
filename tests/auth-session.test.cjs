const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const source=fs.readFileSync('cloud/auth-session.js','utf8');
const timers=[];
const context={setTimeout:(fn,ms)=>{const t={fn,ms,cleared:false};timers.push(t);return t},clearTimeout:t=>{if(t)t.cleared=true},Date,Promise,Error,URL,fetch:undefined};
vm.runInNewContext(source,context);
let calls=[],tokens=[],authUpdates=[],statuses=[];
let responseBody={access_token:'access-2',refresh_token:'refresh-2',expires_in:1800};
const session=context.CyberArenaAuthSession.createSession({
 url:'https://example.supabase.co/',anonKey:'public-key',
 auth:{access_token:'access-1',refresh_token:'refresh-1',expires_in:3600},
 fetchImpl:async(url,init)=>{calls.push({url,init});return {ok:true,json:async()=>responseBody}},
 onToken:async token=>tokens.push(token),onAuth:async auth=>authUpdates.push(auth),onStatus:message=>statuses.push(message),refreshMarginMs:60000
});
assert.equal(session.getAccessToken(),'access-1');
session.start();
assert.equal(session.isRunning(),true);
assert.equal(timers.length,1);
assert.equal(timers[0].ms,3540000);
(async()=>{
 const result=await session.refreshNow();
 assert.equal(calls.length,1);
 assert.equal(calls[0].url,'https://example.supabase.co/auth/v1/token?grant_type=refresh_token');
 assert.equal(calls[0].init.headers.apikey,'public-key');
 assert.equal(JSON.parse(calls[0].init.body).refresh_token,'refresh-1');
 assert.equal(session.getAccessToken(),'access-2');
 assert.equal(tokens[0],'access-2');
 assert.equal(authUpdates[0].access_token,'access-2');
 assert.equal(authUpdates[0].refresh_token,'refresh-2','rotated refresh token must be exposed for tab-scoped persistence');
 assert.equal(result.expiresAt,session.getExpiresAt());
 assert.equal(timers.at(-1).ms,1740000);
 session.stop();
 assert.equal(session.isRunning(),false);
 assert.equal(session.getAccessToken(),null);
 assert.equal(timers.at(-1).cleared,true);
 let failed=false;
 const expired=context.CyberArenaAuthSession.createSession({url:'https://example.supabase.co',anonKey:'key',auth:{access_token:'a',refresh_token:'r'},fetchImpl:async()=>({ok:false,status:400,json:async()=>({msg:'refresh token revoked'})}),onStatus:m=>statuses.push(m)});
 expired.start();
 try{await expired.refreshNow()}catch(e){failed=/revoked/.test(e.message)}
 assert.equal(failed,true,'refresh errors must be surfaced, not silently replaced');
 expired.stop();
 console.log('PASS auth refresh: rotation, callback, timer scheduling, stop cleanup and rejected refresh');
})().catch(e=>{console.error(e);process.exitCode=1});
