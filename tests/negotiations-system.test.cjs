const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');

const source=fs.readFileSync(path.join(__dirname,'../negotiations-system.js'),'utf8');

function game(extra={}){
  let now=450,html='',purchases=0,sales=0,finalized=0;
  const state={money:200000,rep:10,city:'Москва',day:1,gameClock:{total:450},cars:[],buyerInbox:[],meetings:[],repHistory:[],notifications:0,...extra};
  const makes=[{id:0,name:'Lada',city:'Москва',price:90000,market:110000,listingId:'M-1'}];
  const c={window:null,state,makes,Math:Object.create(Math),Date,JSON,Number,String,Object,Array,console,localStorage:{setItem(){},getItem(){return null}},KEY:'k',
    getGameTotal:()=>now,render:x=>html=x,head:t=>'<h1>'+t+'</h1>',money:n=>n+' ₽',persist(){},save(){},log(){},market(){},garage(){},mapApp(){},returnToPurchaseNegotiation(){},alert(){},setTimeout(){},setInterval(){},photo:()=>'',fallbackPhoto:()=>'',marketInspectionKey:x=>x.listingId,marketDiagnosticCost:()=>5000,ensureMarketFlipCondition:x=>x._condition||={healthy:false,name:'Коробка',cost:20000,loss:.12},
    finalizeAcquiredCondition(x){finalized++;x.flipCondition={healthy:false,name:'Двигатель',cost:30000};x.repaired=false;return x.flipCondition;},
    buy(id,price){purchases++;state.cars.push({...makes[id],buy:price,_garageId:'bought'});},
    completeSellerTrade(){},completeBuyerSale(){sales++;},completeBuyerTrade(){sales++;},
    openBuyerChat(){},mountAutoBottomNav(){},document:{getElementById(){return {value:''};}}
  };
  c.window=c;vm.createContext(c);vm.runInContext(source,c);
  return {c,state,makes,setNow:v=>now=v,get html(){return html;},get purchases(){return purchases;},get sales(){return sales;},get finalized(){return finalized;}};
}

test('accepted market price creates an appointment instead of an instant purchase',()=>{
  const g=game();g.c.buy(0,90000);assert.equal(g.purchases,0);assert.equal(g.state.meetings.length,0);
  g.c.chooseMeetingPlace('Москва');g.c.confirmMeetingTime(510);
  assert.equal(g.state.meetings.length,1);assert.equal(g.state.meetings[0].city,'Москва');assert.equal(g.purchases,0);
  g.setNow(510);g.c.completeMeeting(g.state.meetings[0].id);
  assert.equal(g.purchases,1);assert.equal(g.state.meetings[0].status,'completed');assert.equal(g.state.cars[0].city,'Москва');assert.equal(g.state.rep,11);
  assert.equal(g.finalized,1);assert.equal(g.state.cars[0].flipCondition.healthy,false);
});
test('waiting reaches a local meeting and never skips an earlier appointment',()=>{
  const g=game();g.c.advanceGameMinutes=minutes=>g.setNow(g.c.getGameTotal()+minutes);
  g.state.meetings=[{id:'later',status:'scheduled',kind:'seller_purchase',city:'Москва',at:600,carName:'Lada',payload:{car:g.makes[0]}},{id:'earlier',status:'scheduled',kind:'seller_purchase',city:'Москва',at:500,carName:'Ford',payload:{car:g.makes[0]}}];
  g.c.waitForMeeting('later');assert.equal(g.c.getGameTotal(),450);
  g.c.waitForMeeting('earlier');assert.equal(g.c.getGameTotal(),500);assert.match(g.html,/Встреча началась/);
  g.state.city='Киров';g.c.waitForMeeting('later');assert.equal(g.c.getGameTotal(),500);
});

test('a buyer deal only completes in the car city at the booked time',()=>{
  const car={id:3,name:'Ford',city:'Киров',buy:60000,_garageId:'owned'};
  const buyer={id:'B1',listingId:'L1',name:'Илья',kind:'Покупатель',icon:'👤',text:'Заберу.',offer:80000,status:'accepted',read:true,trade:false};
  const g=game({city:'Москва',cars:[car],buyerInbox:[buyer],activeListing:{id:'L1',status:'active',carKey:'owned'}});
  g.c.scheduleBuyerMeeting('B1');g.c.confirmBuyerMeeting(510);const m=g.state.meetings[0];g.setNow(510);g.c.completeMeeting(m.id);
  assert.equal(g.sales,0);assert.equal(m.status,'scheduled');
  g.state.city='Киров';g.c.completeMeeting(m.id);
  assert.equal(g.sales,1);assert.equal(m.status,'completed');assert.equal(g.state.rep,13);
});

test('missing a booked meeting cancels it and lowers reputation once',()=>{
  const g=game();g.c.buy(0,90000);g.c.chooseMeetingPlace('Москва');g.c.confirmMeetingTime(510);const m=g.state.meetings[0];g.setNow(571);g.c.processMeetings(false);
  assert.equal(m.status,'missed');assert.equal(g.state.rep,6);g.c.processMeetings(false);assert.equal(g.state.rep,6);
});

test('seller meeting shows the car and allows diagnosis before confirmation',()=>{
  const g=game();g.c.buy(0,90000);g.c.chooseMeetingPlace('Москва');g.c.confirmMeetingTime(510);const m=g.state.meetings[0];g.setNow(510);g.c.openMeeting(m.id);
  assert.match(g.html,/Подтвердить покупку/);assert.match(g.html,/СТАНДАРТНАЯ/);assert.match(g.html,/ПОЛНАЯ/);
  const before=g.state.money;g.c.runMeetingDiagnostic(m.id,'full');
  assert.equal(g.state.money,before-5000);assert.equal(m.diagnostic.found,true);assert.match(g.html,/Коробка/);assert.equal(g.purchases,0);
  g.c.declineMeetingDeal(m.id);assert.equal(m.status,'cancelled');assert.equal(g.purchases,0);
});

test('meeting presets use labels that match the displayed time of day',()=>{
  const g=game();g.c.buy(0,90000);g.c.chooseMeetingPlace('Москва');
  assert.match(g.html,/Ближайшее/);
  assert.match(g.html,/Через 2 часа/);
  assert.doesNotMatch(g.html,/<span>Вечером<\/span><b>День \d+ · 10:00/);
  assert.doesNotMatch(g.html,/<span>Утром<\/span><b>День \d+ · 14:00/);
});
