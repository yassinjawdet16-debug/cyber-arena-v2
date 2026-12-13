const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const html=fs.readFileSync('index.html','utf8');
const source=html.slice(html.indexOf('<script>')+8,html.indexOf('</script>'));
function extract(name,next){const a=source.indexOf('function '+name+'('),b=source.indexOf('function '+next+'(',a);assert.ok(a>=0&&b>a,name);return source.slice(a,b)}
const code=[
extract('sessionSegments','groupMembers'),
extract('groupMembers','transferStation'),
extract('transferStation','startSession'),
extract('sessionElapsed','pauseSession'),
extract('confirmFinishChoice','extendSession'),
].join('\n');
let now=10000000;const realDate=Date;class MockDate extends realDate{static now(){return now}}
const stations=[{id:'PS5-02',rate:5000},{id:'PS4-11',rate:3000},{id:'PS5-04',rate:5000},{id:'PS4-10',rate:3000}];
const active={};const data={stations,active,sessions:[],adjustments:[],bills:[],settings:{}};
let confirm=()=>{},form='',status='';
const ctx={data,activeFor:id=>active[id]||null,Date:MockDate,Math,Number,Object,Array,JSON,console,uid:(p)=>p+'-'+(++ctx.seq),seq:0,round250:n=>Math.round(n/250)*250,money:n=>String(n),localDateKey:()=> '2026-10-24',allSessions:()=>data.sessions,setStatus:s=>status=s,openForm:(t,b,cb)=>{form=b;confirm=cb},closeModal:()=>{},save:()=>{},renderAll:()=>{},openBillPreview:()=>{},document:{getElementById:id=>({value:id==='transferTarget'?'PS4-11':id==='groupTarget'?(active['PS4-10']?.id||'SES-3'):id==='finishDiscountType'?'fixed':id==='finishScope'?'all':id==='finishChargeMode'?'actual':'0'})},confirm:()=>true};
vm.createContext(ctx);vm.runInContext(code,ctx);
active['PS5-02']={id:'SES-1',stationId:'PS5-02',startedAt:now-3600000,rate:5000,discount:0};
ctx.transferStation('PS5-02');confirm();assert.equal(active['PS5-02'],undefined);assert.ok(active['PS4-11']);assert.equal(active['PS4-11'].segments[0].rate,5000);
now+=3600000;assert.equal(Math.round(ctx.sessionRaw(active['PS4-11'],now)),8000);
ctx.confirmFinishSession('PS4-11');assert.equal(data.bills[0].amount,8000);assert.equal(data.sessions[0].startedAt,6400000);assert.equal(data.sessions[0].segments.length,2);
active['PS5-04']={id:'SES-2',stationId:'PS5-04',startedAt:now-3600000,rate:5000,discount:0};
active['PS4-10']={id:'SES-3',stationId:'PS4-10',startedAt:now-3600000,rate:3000,discount:0};
ctx.combineSessions('PS5-04');confirm();assert.equal(active['PS5-04'].groupId,active['PS4-10'].groupId);
ctx.confirmFinishSession('PS5-04');assert.equal(data.bills.length,1,'group receipt is deferred');assert.ok(active['PS4-10'],'other station keeps running');assert.equal(active['PS5-04'],undefined,'finished station is available');assert.equal(data.sessions[0].charge,5000,'first station income recorded');now+=3600000;ctx.confirmFinishSession('PS4-10');assert.equal(data.bills.length,2);assert.equal(data.bills[0].amount,11000);assert.equal(data.bills[0].items.length,2);assert.equal(Object.keys(active).length,0);assert.equal(data.bills[0].items.reduce((n,x)=>n+x.amount,0),11000);
active['PS5-04']={id:'SES-4',stationId:'PS5-04',startedAt:now-3600000,rate:5000,discount:0};
active['PS4-10']={id:'SES-5',stationId:'PS4-10',startedAt:now-3600000,rate:3000,discount:0};
ctx.combineSessions('PS5-04');confirm();
ctx.confirmFinishChoice('PS5-04');
assert.equal(Object.keys(active).length,0,'finish all frees every station');
assert.equal(data.bills[0].items.length,2,'finish all creates one combined bill');
assert.equal(data.bills[0].amount,8000,'finish all preserves total');
console.log('PASS transfer, independent finish, and finish-all combined receipt');


test('timed finish offers actual-playtime and full-duration billing without changing existing discount flow',()=>{
 const extract=(name,next)=>{const a=source.indexOf('function '+name+'('),b=source.indexOf('function '+next+'(',a);assert.ok(a>=0&&b>a,name);return source.slice(a,b)};
 const code=[
  extract('sessionElapsed','pauseSession'),
  extract('sessionSegments','combineSessions'),
  extract('finishSession','confirmFinishChoice'),
  extract('confirmFinishChoice','finishStationCharge'),
  extract('finishStationCharge','extendSession')
 ].join('\n');
 for(const mode of ['actual','full']){
  let now=10000000,form='',confirmForm=()=>{},status='';
  const realDate=Date;class MockDate extends realDate{static now(){return now}}
  const active={'PS5-02':{id:'TIMED-1',stationId:'PS5-02',startedAt:now-20*60000,durationMinutes:30,endsAt:now+10*60000,rate:5000,discount:0}};
  const data={stations:[{id:'PS5-02',rate:5000}],active,sessions:[],adjustments:[],bills:[],archives:{},settings:{}};
  let seq=0;
  const ctx={data,Date:MockDate,Math,Number,Object,Array,JSON,console,
   activeFor:id=>active[id]||null,uid:p=>p+'-'+(++seq),round250:n=>Math.round(n/250)*250,
   money:n=>String(n),sessionElapsed:(a,n=Date.now())=>Math.max(0,(a.pausedAt||n)-a.startedAt-(a.pausedMs||0)),
   allSessions:()=>data.sessions,localDateKey:()=> '2026-12-13',setStatus:s=>status=s,
   openForm:(title,body,cb)=>{form=body;confirmForm=cb},closeModal:()=>{},save:()=>{},renderAll:()=>{},openBillPreview:()=>{},
   document:{getElementById:id=>({value:id==='finishChargeMode'?mode:id==='finishDiscountType'?'fixed':id==='finishScope'?'one':'0'})},
   confirm:()=>true};
  vm.createContext(ctx);vm.runInContext(code,ctx);
  ctx.finishSession('PS5-02');
  assert.match(form,/Charge actual playtime/);assert.match(form,/Charge full 30 minutes/);
  confirmForm();
  const session=data.sessions[0];
  assert.equal(session.billingMode,mode);
  assert.equal(session.playedMinutes,20);
  assert.equal(session.minutes,mode==='actual'?20:30);
  assert.equal(session.charge,mode==='actual'?1750:2500);
  assert.equal(data.bills[0].amount,session.charge);
  assert.equal(data.adjustments[0].amount,session.charge);
 }
});

test('extending a timed session increases both its countdown and full-duration charge amount',()=>{
 const start=source.indexOf('function extendSession('),end=source.indexOf('function editDiscount(',start);
 const code=source.slice(start,end);
 let now=10000000;const active={'PS5-02':{id:'T1',stationId:'PS5-02',startedAt:now,durationMinutes:30,endsAt:now+30*60000,rate:5000}};
 let confirmForm=()=>{};
 const ctx={activeFor:id=>active[id],openForm:(t,b,cb)=>{confirmForm=cb},document:{getElementById:()=>({value:'15'})},save:()=>{},renderAll:()=>{},closeModal:()=>{}};
 vm.createContext(ctx);vm.runInContext(code,ctx);ctx.extendSession('PS5-02');confirmForm();
 assert.equal(active['PS5-02'].durationMinutes,45);
 assert.equal(active['PS5-02'].endsAt,now+45*60000);
});
