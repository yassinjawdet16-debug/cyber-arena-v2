import {createArenaCloudClient} from './arena-cloud-client.mjs';
import {createCloudUiSession} from './cloud-ui-session.mjs';
import {iraqBusinessDay} from './business-day.mjs';
import {timedSessionStatus,formatCountdown} from './cloud-countdown.mjs';
import {cloudDailyCashSummary} from './cloud-cash-summary.mjs';
import {createCloudRecoveryPackage,inspectCloudRecoveryPackage} from './cloud-recovery.mjs';
const el=id=>document.getElementById(id);
const stations=Array.from({length:16},(_,i)=>i===0?'VIP-01':(i<8?'PS5-':'PS4-')+String(i+1).padStart(2,'0'));
let client=null,session=null,busy=false,needsRefresh=false,connectionEpoch=0;
const newId=()=>crypto.randomUUID();
const safeNumber=id=>Number(el(id).value);
const message=(text,level='error')=>{el('status').textContent=text;el('status').dataset.level=level};
const ready=()=>Boolean(session?.status().ready)&&!busy&&!needsRefresh&&navigator.onLine!==false;
function buttons(){
 const allowed=ready();
 for(const b of document.querySelectorAll('[data-action]'))b.disabled=!allowed;
 el('refresh').disabled=!session||busy;
 el('backup').disabled=!ready();
 el('dailyReport').disabled=!ready();
 el('logout').disabled=!client||busy;
 el('login').disabled=busy||Boolean(client);
}
function showFinancialSummary(snapshot){
 const {day,sessionIncome,salesIncome,otherAdjustments,net,unlinkedSessionMovements,cashDifference,requiresReconciliation,saleMovementsMismatch}=cloudDailyCashSummary(snapshot.state,Date.now());
 const report='Business day '+day+' (Baghdad 06:00 cutoff) · Session income '+sessionIncome.toLocaleString('en-US')+' IQD · Sales '+salesIncome.toLocaleString('en-US')+' IQD · Adjustments '+otherAdjustments.toLocaleString('en-US')+' IQD · Net '+net.toLocaleString('en-US')+' IQD'+(requiresReconciliation?' · ⚠ RECONCILE CASH: '+cashDifference.toLocaleString('en-US')+' IQD difference'+(unlinkedSessionMovements?' · '+unlinkedSessionMovements+' unlinked legacy movement(s)':'')+(saleMovementsMismatch?' · Sale ledger mismatch':''):'');
 el('financialSummary').textContent=report;
}
function showSessionHistory(snapshot){
 const root=el('sessionHistory');root.replaceChildren();
 const records=[...snapshot.state.sessions,...Object.values(snapshot.state.archives).flat()]
  .sort((a,b)=>b.endedAt-a.endedAt).slice(0,30);
 if(!records.length){root.textContent='No completed sessions in verified cloud records.';return}
 for(const record of records){
  const bill=snapshot.state.bills.find(x=>x.sessionId===record.id);
  const item=document.createElement('p');
  const charge=Number(record.charge).toLocaleString('en-US');
  const date=new Date(record.endedAt).toLocaleString('en-GB',{timeZone:'Asia/Baghdad'});
  item.textContent=record.stationId+' · '+date+' Baghdad · '+charge+' IQD · '+(bill?'Bill '+bill.id+' ('+bill.status+')':'Bill unavailable');
  root.append(item);
 }
}
function hideUnverifiedCloudView(){
 el('stations').replaceChildren();
 el('sessionHistory').textContent='Session history locked — refresh required.';
 el('revision').textContent='Cloud view locked — refresh required';
 el('financialSummary').textContent='Cloud totals unavailable until a successful refresh.';
}
function updateCountdowns(){
 const now=Date.now();
 for(const node of document.querySelectorAll('[data-countdown]')){
  const endsAt=Number(node.dataset.endsAt),status=timedSessionStatus({endsAt},now);
  node.textContent=status.expired?'⏰ TIME UP — extend or finish manually':'⏳ '+formatCountdown(status.remainingMs)+' remaining';
  node.className=status.expired?'warning':'muted';
 }
}
function render(snapshot){
 const root=el('stations');root.replaceChildren();
 el('revision').textContent='Cloud revision '+snapshot.revision+' · '+Object.keys(snapshot.state.active).length+' active station(s)';
 showFinancialSummary(snapshot);
 showSessionHistory(snapshot);
 for(const stationId of stations){
  const st=snapshot.state.stations.find(x=>x.id===stationId),active=snapshot.state.active[stationId];
  const card=document.createElement('article');card.className='station';
  const title=document.createElement('h3');title.textContent=stationId;card.append(title);
  const details=document.createElement('p');details.className='muted';
  details.textContent=st.rate.toLocaleString('en-US')+' IQD/hr · '+(active?'Active since '+new Date(active.startedAt).toLocaleString():'Available');
  card.append(details);
  if(active?.endsAt){const p=document.createElement('p');p.dataset.countdown=stationId;p.dataset.endsAt=String(active.endsAt);card.append(p)}
  const actions=active?['extend','discount','finish']:['start','timed'];
  for(const action of actions){
   const button=document.createElement('button');button.dataset.action=action;button.dataset.station=stationId;
   button.textContent={start:'Start open',timed:'Start timed',extend:'Extend timed session',discount:'Set discount',finish:'Finish and bill'}[action];
   card.append(button);
  }
  root.append(card);
 }
 updateCountdowns();
 buttons();
}
async function refresh(){
 if(!session)throw Error('Owner sign-in required');
 const startedEpoch=connectionEpoch;
 busy=true;buttons();
 try{const snapshot=await session.refresh();if(startedEpoch!==connectionEpoch){try{session.lock()}catch(_){}throw Error('Connection changed during refresh; refresh again')}needsRefresh=false;message('Cloud refreshed. Revision '+snapshot.revision,'ok')}
 catch(e){try{session.lock()}catch(_){}el('stations').replaceChildren();el('sessionHistory').textContent='Session history locked — refresh required.';el('revision').textContent='Cloud refresh failed — editing locked';el('financialSummary').textContent='Cloud totals unavailable until a successful refresh.';message('Cloud refresh blocked: '+e.message+'. No financial edits allowed.')}
 finally{busy=false;buttons()}
}
el('login').addEventListener('click',async()=>{
 if(busy||client)return;const startedEpoch=connectionEpoch;busy=true;buttons();
 try{
  client=createArenaCloudClient({url:el('url').value.trim(),publishableKey:el('key').value.trim()});
  await client.login(el('email').value.trim(),el('password').value);
  el('password').value='';
  session=createCloudUiSession(client,{render,onBlocked:e=>message('Cloud locked: '+e)});
  const snapshot=await session.refresh();if(startedEpoch!==connectionEpoch)throw Error('Connection changed during sign-in; sign in again');needsRefresh=false;
  message('Owner authenticated. Cloud revision '+snapshot.revision,'ok');
 }catch(e){client?.logout();client=null;session=null;needsRefresh=false;el('password').value='';el('stations').replaceChildren();el('sessionHistory').textContent='Sign in to view completed sessions.';el('revision').textContent='Cloud not connected';el('financialSummary').textContent='Sign in to view verified cloud totals.';message('Login or initial refresh failed: '+e.message)}
 finally{busy=false;buttons()}
});
el('refresh').addEventListener('click',refresh);
el('recoveryFile').addEventListener('change',()=>{
 el('inspectRecovery').disabled=!el('recoveryFile').files?.length||busy;
 el('recoveryReport').textContent='No recovery file inspected.';
});
el('inspectRecovery').addEventListener('click',async()=>{
 const file=el('recoveryFile').files?.[0];
 if(!file||busy)return;
 busy=true;buttons();el('inspectRecovery').disabled=true;
 try{
  if(file.size>20*1024*1024)throw Error('Recovery file exceeds 20 MB inspection limit');
  const pkg=JSON.parse(await file.text());
  const inspected=inspectCloudRecoveryPackage(pkg);
  const report=inspected.report;
  el('recoveryReport').textContent='STRUCTURE VALID (authenticity not verified) · Source revision '+inspected.sourceRevision+' · Completed sessions '+report.completedSessions+' · Active stations '+report.activeSessions+' · Legacy movements '+report.legacyCashMovements+'. Inspection only: NO cloud records changed.';
 }catch(e){el('recoveryReport').textContent='INVALID BACKUP: '+e.message+'. No cloud records changed.'}
 finally{busy=false;buttons();el('inspectRecovery').disabled=!el('recoveryFile').files?.length}
});
el('dailyReport').addEventListener('click',async()=>{
 if(!ready())return;
 const startedEpoch=connectionEpoch;
 busy=true;buttons();
 try{
  const snapshot=await session.refresh();
  if(startedEpoch!==connectionEpoch||needsRefresh)throw Error('Connection changed during report refresh');
  const report=cloudDailyCashSummary(snapshot.state,Date.now());
  const rows=[
   ['Metric','Value','Unit'],
   ['Business day',report.day,'Asia/Baghdad 06:00 cutoff'],
   ['Cloud revision',snapshot.revision,''],
   ['Session income',report.sessionIncome,'IQD'],
   ['Extra sales',report.salesIncome,'IQD'],
   ['Other adjustments',report.otherAdjustments,'IQD'],
   ['Expected net',report.net,'IQD'],
   ['Recorded cash movements',report.recordedCashMovements,'IQD'],
   ['Cash difference',report.cashDifference,'IQD'],
   ['Sale ledger mismatch',report.saleMovementsMismatch?'YES':'NO',''],
   ['Requires reconciliation',report.requiresReconciliation?'YES':'NO',''],
   ['Unlinked legacy session movements',report.unlinkedSessionMovements,'records']
  ];
  const csv=rows.map(row=>row.map(v=>'"'+String(v??'').replaceAll('"','""')+'"').join(',')).join('\\r\\n');
  const url=URL.createObjectURL(new Blob(['\\ufeff'+csv],{type:'text/csv;charset=utf-8'}));
  const anchor=document.createElement('a');anchor.href=url;anchor.download='cyber-arena-income-'+report.day+'-r'+snapshot.revision+'.csv';
  document.body.append(anchor);
  try{anchor.click()}finally{anchor.remove();setTimeout(()=>URL.revokeObjectURL(url),60000)}
  message('Daily report prepared at cloud revision '+snapshot.revision+'. Verify the downloaded file.','ok');
 }catch(e){
  try{session?.lock()}catch(_){}
  hideUnverifiedCloudView();
  message('Daily report failed: '+e.message+'. Cloud editing locked until refresh.');
 }finally{busy=false;if(needsRefresh&&session){try{session.lock()}catch(_){}hideUnverifiedCloudView()}buttons()}
});
el('backup').addEventListener('click',async()=>{
 if(!ready())return;
 busy=true;buttons();
 try{
  // Always re-read the authoritative cloud revision immediately before export.
  const startedEpoch=connectionEpoch;
  const snapshot=await session.refresh();
  if(startedEpoch!==connectionEpoch||needsRefresh){try{session.lock()}catch(_){}hideUnverifiedCloudView();throw Error('Connection changed during backup; refresh and export again')}
  const pkg=createCloudRecoveryPackage({initialized:true,revision:snapshot.revision,state:snapshot.state});
  const payload=JSON.stringify(pkg,null,2);
  const blob=new Blob([payload],{type:'application/json'});
  const url=URL.createObjectURL(blob);
  const anchor=document.createElement('a');
  anchor.href=url;
  anchor.download='cyber-arena-cloud-backup-'+pkg.exportedAt.slice(0,10)+'-r'+pkg.sourceRevision+'.json';
  document.body.append(anchor);
  try{anchor.click()}finally{anchor.remove();setTimeout(()=>URL.revokeObjectURL(url),60000)}
  message('Backup prepared for download at cloud revision '+pkg.sourceRevision+'. Verify it is saved before relying on it.','ok');
 }catch(e){try{session?.lock()}catch(_){}hideUnverifiedCloudView();message('Backup export failed: '+e.message+'. Cloud editing locked until refresh. No cloud records changed.')}
 finally{busy=false;if(needsRefresh&&session){try{session.lock()}catch(_){}hideUnverifiedCloudView()}buttons()}
});
el('logout').addEventListener('click',()=>{
 if(busy)return;
 try{session?.lock()}catch(_){}
 client?.logout();client=null;session=null;needsRefresh=false;el('revision').textContent='Cloud not connected';el('stations').replaceChildren();el('financialSummary').textContent='Sign in to view verified cloud totals.';el('sessionHistory').textContent='Sign in to view completed sessions.';el('recoveryReport').textContent='No recovery file inspected.';el('recoveryFile').value='';el('inspectRecovery').disabled=true;
 message('Signed out. Cloud editing disabled.','ok');buttons();
});
function argsFor(action,stationId){
 const at=Date.now(),businessDay=iraqBusinessDay(at),minutes=safeNumber('minutes');
 switch(action){
  case 'start':return ['start',{stationId,id:newId(),at}];
  case 'timed':return ['start',{stationId,id:newId(),at,minutes}];
  case 'extend':return ['extend',{stationId,minutes,at}];
  case 'discount':return ['discount',{stationId,type:el('discountType').value,value:safeNumber('discount')}];
  case 'finish':{
   let chargeMode='actual';
   const active=session.current().state.active[stationId];
   if(Number.isSafeInteger(active?.durationMinutes)&&active.durationMinutes>0){
    const choice=window.prompt('Finish timed session:\\n1 = Charge actual played time\\n2 = Charge the full '+active.durationMinutes+'-minute package\\nEnter 1 or 2.','1');
    if(choice===null)throw Error('Finish cancelled');
    if(choice==='2')chargeMode='fixed-duration';
    else if(choice!=='1')throw Error('Choose 1 for actual time or 2 for the full timed package');
   }
   return ['finish',{stationId,endedAt:at,billId:newId(),movementId:newId(),businessDay,chargeMode}];
  }
  case 'sale':return ['sale',{id:newId(),movementId:newId(),name:el('product').value.trim(),qty:safeNumber('qty'),price:safeNumber('price'),at,businessDay}];
  case 'cash':return ['cash',{id:newId(),amount:safeNumber('amount'),description:el('description').value.trim(),at,businessDay}];
  case 'archive':return ['archive',{businessDay,at}];
  default:throw Error('Unsupported operation');
 }
}
document.addEventListener('click',async event=>{
 const target=event.target.closest('[data-action]');
 if(!target||!ready())return;
 const action=target.dataset.action,stationId=target.dataset.station;
 let command,args;
 try{[command,args]=argsFor(action,stationId)}catch(e){message('Invalid input: '+e.message);return}
 if(!confirm('This changes Supabase financial or session records. Confirm this is a backed-up TEST project and approve '+action+(stationId?' on '+stationId:'')+'?'))return;
 busy=true;buttons();
 try{
  const snapshot=await session.execute(command,args);
  message('Committed '+command+' at cloud revision '+snapshot.revision+'. Do not repeat this action.','ok');
 }catch(e){
  try{session?.lock()}catch(_){}
  hideUnverifiedCloudView();
  message('BLOCKED / OUTCOME MAY BE UNCERTAIN: '+e.message+'. Refresh and inspect cloud records before considering another action.');
 }finally{busy=false;if(needsRefresh&&session){try{session.lock()}catch(_){}hideUnverifiedCloudView()}buttons()}
});
buttons();
setInterval(updateCountdowns,1000);

// Invalidate even during a pending write. Never cancel or retry an uncertain commit.
function invalidateCloudView(text){
 connectionEpoch++;
 needsRefresh=true;
 hideUnverifiedCloudView();
 if(session&&!busy){try{session.lock()}catch(_){}}
 message(text);
 buttons();
}
window.addEventListener('offline',()=>invalidateCloudView('OFFLINE: Cloud editing disabled. Reconnect and refresh before making financial changes.'));
window.addEventListener('online',()=>invalidateCloudView('Connection restored. Refresh cloud and review the latest records before editing.'));
document.addEventListener('visibilitychange',()=>{
 if(!document.hidden&&session)invalidateCloudView('App resumed. Refresh cloud before editing to check for changes from another device.');
});
