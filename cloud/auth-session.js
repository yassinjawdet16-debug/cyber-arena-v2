/* In-memory Supabase Auth session with refresh-token rotation.
 * Credentials and tokens are never persisted by this module.
 */
(function(global){
'use strict';
function createSession(options){
 if(!options||typeof options.url!=='string'||typeof options.anonKey!=='string'||!options.auth||typeof options.auth.access_token!=='string'||typeof options.auth.refresh_token!=='string')throw Error('Supabase auth session is incomplete');
 const fetcher=options.fetchImpl||(typeof fetch!=='undefined'?fetch.bind(globalThis):null);
 if(!fetcher)throw Error('Fetch is unavailable');
 const base=options.url.replace(/\/$/,'');
 let accessToken=options.auth.access_token,refreshToken=options.auth.refresh_token;
 let expiresAt=Date.now()+(Number(options.auth.expires_in)||3600)*1000;
 let timer=null,stopped=true,inFlight=null;
 const margin=Math.max(10000,Math.min(Number(options.refreshMarginMs)||60000,120000));
 function status(message){if(typeof options.onStatus==='function')options.onStatus(message)}
 function getAccessToken(){return accessToken}
 function schedule(){
  if(timer)clearTimeout(timer);
  if(stopped)return;
  const delay=Math.max(1000,expiresAt-Date.now()-margin);
  timer=setTimeout(()=>{timer=null;refresh().catch(()=>{});},delay);
 }
 async function refresh(){
  if(stopped)throw Error('Auth session is stopped');
  if(inFlight)return inFlight;
  inFlight=(async()=>{
   status('Refreshing cloud sign-in…');
   const response=await fetcher(base+'/auth/v1/token?grant_type=refresh_token',{
    method:'POST',
    headers:{apikey:options.anonKey,'Content-Type':'application/json'},
    body:JSON.stringify({refresh_token:refreshToken}),
    cache:'no-store'
   });
   if(!response.ok){
    let detail='HTTP '+response.status;
    try{const body=await response.json();if(body&&body.msg)detail=body.msg;else if(body&&body.message)detail=body.message}catch(e){}
    throw Error('Cloud token refresh failed: '+detail);
   }
   const auth=await response.json();
   if(stopped)throw Error('Auth session stopped during token refresh');
   if(!auth||typeof auth.access_token!=='string'||typeof auth.refresh_token!=='string')throw Error('Supabase did not return rotated access and refresh tokens');
   accessToken=auth.access_token;
   refreshToken=auth.refresh_token;
   expiresAt=Date.now()+(Number(auth.expires_in)||3600)*1000;
   if(typeof options.onToken==='function')await options.onToken(accessToken);
   if(typeof options.onAuth==='function')await options.onAuth({access_token:accessToken,refresh_token:refreshToken,expires_in:Number(auth.expires_in)||3600});
   status('Cloud sign-in refreshed.');
   schedule();
   return {accessToken,expiresAt};
  })();
  try{return await inFlight}
  catch(error){status(error.message);throw error}
  finally{inFlight=null}
 }
 function start(){if(!stopped)return;stopped=false;schedule()}
 function stop(){stopped=true;if(timer)clearTimeout(timer);timer=null;accessToken=null;refreshToken=null;expiresAt=0}
 function getExpiresAt(){return expiresAt}
 return {start,stop,refreshNow:refresh,getAccessToken,getExpiresAt,isRunning:()=>!stopped};
}
global.CyberArenaAuthSession={createSession};
})(typeof window!=='undefined'?window:globalThis);
