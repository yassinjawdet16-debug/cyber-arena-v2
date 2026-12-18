import test from 'node:test';
import assert from 'node:assert/strict';
import {cloudCommands} from '../cloud/cloud-commands.mjs';
import {prepareCloudState} from '../cloud/cloud-state.mjs';
import {iraqBusinessDay} from '../cloud/business-day.mjs';

const stations=Array.from({length:16},(_,i)=>({
 id:i===0?'VIP-01':(i<8?'PS5-':'PS4-')+String(i+1).padStart(2,'0'),
 type:i===0?'VIP':i<8?'PS5':'PS4',
 rate:i===0?10000:i<8?5000:3000
}));
const state=()=>({stations,active:{},sessions:[],archives:{},bills:[],sales:[],adjustments:[],settings:{}});

function timedState(){
 const s=state(),startedAt=Date.now();
 cloudCommands.start({stationId:'PS5-02',id:'timed-30',at:startedAt,minutes:30})(s);
 return {s,startedAt,endedAt:startedAt+10*60*1000};
}

test('timed finish can charge only actual played time',()=>{
 const {s,endedAt}=timedState();
 cloudCommands.finish({stationId:'PS5-02',endedAt,billId:'bill-actual',movementId:'movement-actual',businessDay:iraqBusinessDay(endedAt),chargeMode:'actual'})(s);
 assert.equal(s.sessions[0].chargeMode,'actual');
 assert.equal(s.sessions[0].chargeBasisMinutes,10);
 assert.equal(s.sessions[0].charge,750);
 assert.equal(s.bills[0].amount,750);
 assert.equal(s.adjustments[0].amount,750);
 assert.equal(prepareCloudState(s).sessions.length,1);
});

test('timed finish can charge the full 30-minute package even when played for 10 minutes',()=>{
 const {s,endedAt}=timedState();
 cloudCommands.finish({stationId:'PS5-02',endedAt,billId:'bill-fixed',movementId:'movement-fixed',businessDay:iraqBusinessDay(endedAt),chargeMode:'fixed-duration'})(s);
 assert.equal(s.sessions[0].minutes,10);
 assert.equal(s.sessions[0].chargeMode,'fixed-duration');
 assert.equal(s.sessions[0].chargeBasisMinutes,30);
 assert.equal(s.sessions[0].rawCharge,2500);
 assert.equal(s.sessions[0].charge,2500);
 assert.equal(s.bills[0].chargeMode,'fixed-duration');
 assert.equal(s.bills[0].amount,2500);
 assert.equal(s.adjustments[0].amount,2500);
 assert.equal(prepareCloudState(s).sessions.length,1);
});

test('fixed-duration charging is rejected for an open session without changing records',()=>{
 const s=state(),startedAt=Date.now(),endedAt=startedAt+10*60*1000;
 cloudCommands.start({stationId:'PS5-02',id:'open-session',at:startedAt})(s);
 const before=JSON.stringify(s);
 assert.throws(()=>cloudCommands.finish({stationId:'PS5-02',endedAt,billId:'bill-open',movementId:'movement-open',businessDay:iraqBusinessDay(endedAt),chargeMode:'fixed-duration'})(s),/Invalid charge mode/);
 assert.equal(JSON.stringify(s),before);
});
