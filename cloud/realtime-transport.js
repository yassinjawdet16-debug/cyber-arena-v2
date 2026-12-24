/* Minimal Supabase Realtime v2 transport for owner-scoped snapshot changes.
 * Read-only: this module never writes to Postgres. RLS remains authoritative.
 */
(function(global){
'use strict';
function createSubscription(options){
 if(!options||typeof options.url!=='string'||typeof options.anonKey!=='string'||typeof options.ownerId!=='string'||typeof options.getToken!=='function'||typeof options.onEvent!=='function')throw Error('Realtime configuration incomplete');
 const Socket=options.WebSocketImpl||(typeof WebSocket!=='undefined'?WebSocket:null);
 if(!Socket)throw Error('WebSocket is unavailable');
 const project=new URL(options.url);
 if(project.protocol!=='https:')throw Error('Supabase URL must use HTTPS');
 let socket=null,stopped=true,joined=false,subscribed=false,replicationReady=false,heartbeat=null,retry=null,attempt=0,ref=0,joinRef=null,joinMessageRef=null;
 const topic='realtime:arena-snapshots-'+options.ownerId;
 const retryDelays=[1000,2000,5000,10000];
 function status(message){if(typeof options.onStatus==='function')options.onStatus(message)}
 function nextRef(){ref+=1;return String(ref)}
 function send(event,payload,topicName=topic,jr=joinRef){
  if(!socket||socket.readyState!==1)return false;
  socket.send(JSON.stringify([jr,nextRef(),topicName,event,payload||{}]));
  return true;
 }
 function clearTimers(){if(heartbeat)clearInterval(heartbeat);if(retry)clearTimeout(retry);heartbeat=null;retry=null}
 function scheduleReconnect(){
  if(stopped||retry)return;
  const delay=retryDelays[Math.min(attempt,retryDelays.length-1)];attempt+=1;
  status('Realtime disconnected; reconnecting…');
  retry=setTimeout(()=>{retry=null;connect()},delay);
 }
 function disconnectSocket(){
  joined=false;subscribed=false;replicationReady=false;
  if(socket){const old=socket;socket=null;try{old.close()}catch(e){}}
  if(heartbeat)clearInterval(heartbeat);heartbeat=null;
 }
 function connect(){
  if(stopped)return;
  disconnectSocket();
  const wsUrl=new URL('/realtime/v1/websocket',project.origin);
  wsUrl.protocol='wss:';
  wsUrl.searchParams.set('apikey',options.anonKey);
  wsUrl.searchParams.set('vsn','2.0.0');
  const current=new Socket(wsUrl.toString());
  socket=current;
  current.onopen=()=>{
   if(stopped||socket!==current)return;
   joinRef=nextRef();
   joinMessageRef=nextRef();
   const token=options.getToken();
   if(!token){status('Realtime waiting for cloud sign-in.');current.close();return}
   const payload={config:{broadcast:{ack:false,self:false,replication_ready:true},presence:{enabled:false},postgres_changes:[{event:'*',schema:'public',table:'arena_snapshots',filter:'owner_id=eq.'+options.ownerId,select:['owner_id','revision','payload','updated_at']}],private:false},access_token:token};
   current.send(JSON.stringify([joinRef,joinMessageRef,topic,'phx_join',payload]));
  };
  current.onmessage=(message)=>{
   if(stopped||socket!==current)return;
   let packet;try{packet=JSON.parse(message.data)}catch(e){status('Realtime received an unreadable message.');return}
   if(!Array.isArray(packet)||packet.length<5)return;
   const event=packet[3],payload=packet[4]||{};
   if(event==='phx_reply'&&packet[1]===joinMessageRef&&payload.status==='ok'){
    joined=true;attempt=0;subscribed=false;replicationReady=false;status('Realtime channel joined; waiting for Postgres subscription confirmation.');
    if(heartbeat)clearInterval(heartbeat);
    heartbeat=setInterval(()=>send('heartbeat',{},'phoenix',null),20000);
    return;
   }
   if(event==='phx_reply'&&packet[1]===joinMessageRef&&payload.status==='error'){const reason=payload.response&&payload.response.reason;status('Realtime join rejected: '+(reason||'check table publication and account access'));disconnectSocket();scheduleReconnect();return}
   if(event==='postgres_changes'){
    const record=payload.data&&payload.data.record;
    if(record&&record.owner_id===options.ownerId){
     try{options.onEvent({new:record,commitTimestamp:payload.data.commit_timestamp,eventType:payload.data.type})}
     catch(e){status('Realtime update handler failed: '+(e&&e.message||'unknown error'))}
    }
    return;
   }
   if(event==='system'){
    if(payload.extension==='postgres_changes'){
     if(payload.status==='ok'){subscribed=true;status('Realtime Postgres subscription active.');}
     else{subscribed=false;status('Realtime Postgres subscription '+(payload.status||'degraded')+': '+(payload.message||'subscription unavailable'));}
     return;
    }
    if(payload.extension==='system'){
     if(payload.status==='ok'){replicationReady=true;status('Realtime replication connection ready.');return;}
     status('Realtime stream error: '+(payload.message||'subscription unavailable'));disconnectSocket();scheduleReconnect();return;
    }
   }
   if(event==='phx_error'||event==='phx_close'){disconnectSocket();scheduleReconnect()}
  };
  current.onerror=()=>{status('Realtime connection error.');};
  current.onclose=()=>{if(socket===current){socket=null;joined=false;if(heartbeat)clearInterval(heartbeat);heartbeat=null;scheduleReconnect()}};
 }
 function start(){if(!stopped)return;stopped=false;attempt=0;connect()}
 function updateToken(token){
  if(typeof token!=='string'||!token)throw Error('A valid access token is required');
  if(!joined)return false;
  return send('access_token',{access_token:token});
 }
 function stop(){stopped=true;clearTimers();if(joined)send('phx_leave',{});disconnectSocket();status('Realtime stopped.')}
 function isConnected(){return joined&&subscribed&&replicationReady&&!!socket&&socket.readyState===1}
 return {start,stop,updateToken,isConnected,isJoined:()=>joined,isSubscribed:()=>subscribed};
}
global.CyberArenaRealtime={createSubscription};
})(typeof window!=='undefined'?window:globalThis);
