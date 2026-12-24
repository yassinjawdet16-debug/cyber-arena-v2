/* Read-only receiver for owner-scoped Supabase Realtime snapshot events.
 * This module never writes to Supabase. It only applies validated, newer snapshots
 * when the local application reports no pending edits.
 */
(function(global){
'use strict';
function createReceiver(options){
 if(!options||typeof options.ownerId!=='string'||!options.ownerId)throw Error('Owner ID required');
 for(const name of ['getLastRevision','hasPendingLocalEdits','validateSnapshot','getLocalSettings','applySnapshot'])if(typeof options[name]!=='function')throw Error(name+' callback required');
 let pending=null;
 function status(message){if(typeof options.onStatus==='function')options.onStatus(message)}
 function accept(event){
  const row=event&&event.new;
  if(!row||row.owner_id!==options.ownerId)return {accepted:false,reason:'owner'};
  if(!Number.isSafeInteger(row.revision)||row.revision<1||!row.payload||typeof row.payload!=='object')return {accepted:false,reason:'invalid'};
  const last=options.getLastRevision();
  const floor=Number.isSafeInteger(last)?last:0;
  if(row.revision<=floor)return {accepted:false,reason:'stale'};
  if(pending&&row.revision<=pending.revision)return {accepted:false,reason:'stale-pending'};
  if(options.hasPendingLocalEdits()){
   pending={revision:row.revision,payload:row.payload};
   status('Remote update waiting: local changes must be resolved first.');
   return {accepted:false,reason:'local-pending',revision:row.revision};
  }
  return apply(row);
 }
 function apply(row){
  if(!options.validateSnapshot(row.payload)){status('Remote snapshot rejected: validation failed.');return {accepted:false,reason:'validation'};}
  const snapshot=JSON.parse(JSON.stringify(row.payload));
  const local=options.getLocalSettings()||{};
  snapshot.settings={...(snapshot.settings||{}),pin:local.pin,bridgeUrl:local.bridgeUrl,bridgeToken:local.bridgeToken};
  options.applySnapshot(snapshot,row.revision);
  pending=null;
  status('Live update received and applied.');
  return {accepted:true,revision:row.revision};
 }
 function applyPending(){
  if(!pending)return {accepted:false,reason:'none'};
  if(options.hasPendingLocalEdits())return {accepted:false,reason:'local-pending',revision:pending.revision};
  const row=pending;
  if(row.revision<=Number(options.getLastRevision()||0)){pending=null;return {accepted:false,reason:'stale'};}
  return apply({owner_id:options.ownerId,revision:row.revision,payload:row.payload});
 }
 function getPendingRevision(){return pending?pending.revision:null}
 return {accept,applyPending,getPendingRevision};
}
global.CyberArenaLiveSync={createReceiver};
})(typeof window!=='undefined'?window:globalThis);
