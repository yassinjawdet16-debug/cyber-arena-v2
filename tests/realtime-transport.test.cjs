const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const source=fs.readFileSync('cloud/realtime-transport.js','utf8');
class FakeSocket{
 static instances=[];
 constructor(url){this.url=url;this.readyState=0;this.sent=[];FakeSocket.instances.push(this)}
 send(raw){this.sent.push(JSON.parse(raw))}
 open(){this.readyState=1;this.onopen&&this.onopen()}
 message(packet){this.onmessage&&this.onmessage({data:JSON.stringify(packet)})}
 close(){this.readyState=3;this.onclose&&this.onclose()}
}
const context={WebSocket:FakeSocket,setInterval,clearInterval,setTimeout,clearTimeout,URL};
vm.runInNewContext(source,context);
const events=[],statuses=[];
const sub=context.CyberArenaRealtime.createSubscription({url:'https://example.supabase.co',anonKey:'public-key',ownerId:'owner-A',getToken:()=> 'access-token-1',WebSocketImpl:FakeSocket,onEvent:e=>events.push(e),onStatus:s=>statuses.push(s)});
sub.start();
const socket=FakeSocket.instances[0];
assert.match(socket.url,/wss:\/\/example\.supabase\.co\/realtime\/v1\/websocket/);
assert.equal(new URL(socket.url).searchParams.get('apikey'),'public-key');
socket.open();
const join=socket.sent[0];
assert.equal(join[3],'phx_join');
assert.equal(join[4].access_token,'access-token-1');
assert.deepEqual(JSON.parse(JSON.stringify(join[4].config.postgres_changes[0])),{event:'*',schema:'public',table:'arena_snapshots',filter:'owner_id=eq.owner-A',select:['owner_id','revision','payload','updated_at']});
socket.message([join[0],join[1],'realtime:arena-snapshots-owner-A','phx_reply',{status:'ok',response:{postgres_changes:[{id:1,event:'*',schema:'public',table:'arena_snapshots'}]}}]);
assert.equal(sub.isJoined(),true);
assert.equal(sub.isConnected(),false,'channel join alone must not claim the Postgres stream is ready');
socket.message([null,null,'realtime:arena-snapshots-owner-A','system',{extension:'postgres_changes',status:'ok',message:'Subscribed to PostgreSQL'}]);
assert.equal(sub.isSubscribed(),true);
socket.message([null,null,'realtime:arena-snapshots-owner-A','system',{extension:'system',status:'ok',message:'Replication connection established'}]);
assert.equal(sub.isConnected(),true);
assert.equal(sub.updateToken('access-token-2'),true);
assert.equal(socket.sent.at(-1)[3],'access_token');
assert.equal(socket.sent.at(-1)[4].access_token,'access-token-2');
const record={owner_id:'owner-A',revision:9,payload:{stations:[]}};
socket.message([null,null,'realtime:arena-snapshots-owner-A','postgres_changes',{data:{record,type:'UPDATE'}}]);
assert.equal(events.length,1);
assert.equal(events[0].new.revision,9);
socket.message([null,null,'realtime:arena-snapshots-owner-A','postgres_changes',{data:{record:{...record,owner_id:'owner-B'},type:'UPDATE'}}]);
assert.equal(events.length,1,'foreign-owner records must be ignored');
sub.stop();
assert.equal(sub.isConnected(),false);
console.log('PASS read-only Realtime transport: owner filter, join auth, token update, event normalization and stop');
