const {test}=require('node:test'),assert=require('node:assert/strict');
const T=require('../js/simulator-controls.js'),V=require('../js/simulator-vehicles.js'),B=require('../js/simulator-drivers.js'),C=require('../js/simulator-collisions.js');
const gate=(type='stop',y=0)=>({id:'bar:0',marking:'bar',type,intersection:'j',approach:'west',on:[{road:1,lane:0}],level:1,direction:{x:1,y:0},points:[{x:300,y:y-6},{x:302,y:y+6}]});
const points=[{x:0,y:0,road:1,lane:0,station:0,direction:1,laneWidth:12},{x:400,y:0,road:1,lane:0,station:400,direction:1,laneWidth:12},{x:400,y:0,intersection:'j',junction:{entry:'west',exit:'east',angle:180,exitAngle:0,approaches:['west','north']}},{x:600,y:0,intersection:'j'},{x:800,y:0}];
function engine(type='stop',ppf=1){const e=new V.Engine({behavior:B,speed:30*ppf,pixelsPerFoot:ppf,temperature:0,random:()=>.5});const g=gate(type);g.points=g.points.map(p=>({x:p.x*ppf,y:p.y*ppf}));e.setControls([g]);e.configure([{key:'s',rate:1,routes:[{key:'r',points:points.map(p=>({...p,x:p.x*ppf,y:p.y*ppf,...(p.laneWidth?{laneWidth:p.laneWidth*ppf}:{}),...(p.station!=null?{station:p.station*ppf}:{})}))}]}]);e.recoverStuck=()=>{};return e;}
test('STOP comes to a full halt with the front bumper at the painted bar and proceeds on an empty road',()=>{
 for(const ppf of [1,6]){const e=engine('stop',ppf);let stopped=false,passed=false;
  for(let i=0;i<3600;i++){e.advance(1/60);const c=e.cars[0];if(!c)continue;const front=c.pathDistance+C.width(c,ppf)*381/214/2;
   if(c.speed===0&&Math.abs(front-300*ppf)<.01*ppf)stopped=true;
   if(front>300*ppf+.01){assert(stopped,'never cross without a complete stop');passed=true;break;}}
  assert(stopped);assert(passed);
 }
});
test('YIELD on a clear road does not slow traffic at the line, at any temperature',()=>{
 for(const temperature of [0,20,75,100]){const e=engine('yield');e.temperature=temperature;let crossed=false;
  for(let i=0;i<1200;i++){e.advance(1/60);const c=e.cars[0];if(c&&c.pathDistance<500){assert(Math.abs(c.speed-e.speed*c.driver.speedFactor)<1e-7,'clear yield retains the personal target speed');if(c.pathDistance>310)crossed=true;}}
  assert(crossed);
 }
});
test('an unlinked STOP still requires a complete stop but does not set intersection priority',()=>{
 const e=engine();e.setControls([{...gate(),intersection:undefined,approach:undefined}]);let stopped=false,passed=false;
 for(let i=0;i<1800;i++){e.advance(1/30);const c=e.cars[0];if(!c)continue;
  assert.equal(c.path.movements[0].control,undefined);
  const front=c.pathDistance+C.width(c,1)*381/214/2;
  if(c.speed===0&&Math.abs(front-300)<.01)stopped=true;
  if(front>300.01){assert(stopped);passed=true;break;}
 }
 assert(stopped);assert(passed);
});
test('bar projection respects lane, level, actual direction and paint edge',()=>{
 const path=V.preparePath(points,[gate()]);assert.equal(path.controls[0].distance,300);assert.equal(path.movements[0].entry,300);
 for(const g of [{...gate(),level:2},{...gate(),on:[{road:1,lane:1}]},{...gate(),direction:{x:-1,y:0}}])assert.equal(V.preparePath(points,[g]).controls.length,0);
});
test('Florida controlled approach yields to an uncontrolled approach regardless of request age',()=>{
 const make=(id,control,angle,exitAngle)=>({id,pathDistance:0,entryIntersection:'j',entryETA:1,path:{movements:[{intersection:'j',end:100,control,junction:{entry:angle,angle,exitAngle}}]}});
 const minor=make(1,{type:'stop'},90,0),major=make(2,null,180,0);assert(T.order(minor,major)>0);assert(T.order(major,minor)<0);
 const left=make(1,null,180,270),opposing=make(2,null,0,180);assert(T.order(left,opposing)>0);
 const a=make(1,{type:'stop',marking:'a'},180,0),b=make(2,{type:'stop',marking:'b'},90,270);
 for(const c of [a,b])c.path.movements[0].allWayStop=true;a.stops=new Map([['a',1]]);b.stops=new Map([['b',2]]);assert(T.order(a,b)<0);
 b.stops.set('b',1);assert(T.order(a,b)>0,'simultaneous stop yields to right');
});
function crossing(id,vertical,controlled,x=-60,speed=20) {
 const junction={entry:vertical?'south':'west',exit:vertical?'north':'east',angle:vertical?90:180,exitAngle:vertical?270:0, input:vertical?'s':'w',approaches:['south','west']};
 const xy=t=>vertical?{x:0,y:-t}:{x:t,y:0};
 const ps=[{...xy(-1000),road:id,lane:0},{...xy(-100),road:id,lane:0},{...xy(-100),intersection:'j',junction},{...xy(100),intersection:'j',junction},{...xy(100),road:id+10,lane:0},{...xy(1000),road:id+10,lane:0}].map(p=>({...p,laneWidth:12,level:1}));
 const g={id:'sign',marking:'sign',type:controlled,intersection:'j',approach:junction.entry,on:[{intersection:'j',approach:junction.entry,lane:junction.input}],level:1,direction:vertical?{x:0,y:-1}:{x:1,y:0},points:vertical?[{x:-6,y:30},{x:6,y:28}]:[{x:-30,y:-6},{x:-28,y:6}]};
 const path=V.preparePath(ps,controlled?[g]:[]),d=x+1000;
 return {id,path,pathDistance:d,distance:d,speed,driver:{...B.profile(()=>.5,0)},...V.position(path,d)};
}
test('uncontrolled traffic does not yield to an unstopped STOP entrant; the entrant yields after stopping',()=>{
 const minor=crossing(1,true,'stop',-39,0),major=crossing(2,false,null,-70,20);
 let holds=C.reservations([minor,major],1,1.67/.3048,0,.73/.3048,30);
 assert(major.reservation);assert(!holds.has(major.id));assert(!minor.reservation);
 minor.stops=new Map([['sign',0]]);
 holds=C.reservations([minor,major],1,1.67/.3048,1,.73/.3048,30);
 assert(holds.has(minor.id));assert(!holds.has(major.id));
});
test('STOP and YIELD accept clear gaps but reject approaching hazards even beyond the normal request horizon',()=>{
 for(const type of ['stop','yield']) {
  const minor=crossing(1,true,type,-39,0);minor.stops=new Map([['sign',0]]);
  const main=crossing(2,false,null,-500,70);
  let holds=C.reservations([minor,main],1,1.67/.3048,1,.73/.3048,70);
  assert(holds.has(minor.id),type+' must check the accelerating crossing time');
  main.pathDistance=0;main.speed=5;Object.assign(main,V.position(main.path,0));delete main.reservation;
  holds=C.reservations([minor,main],1,1.67/.3048,2,.73/.3048,5);
  assert(!holds.has(minor.id),type+' can use a genuinely clear gap');
 }
});
test('coincident semantic joins cannot rotate adjacent vehicle bodies or manufacture a collision',()=>{
 const ps=y=>[{x:10000,y,road:1,lane:0,laneWidth:72},{x:10000+2e-12,y:y-2e-12,intersection:'j',laneWidth:72},{x:10200,y,intersection:'j',laneWidth:72}];
 const a={id:1,path:V.preparePath(ps(10000)),pathDistance:0,laneWidth:72},b={id:2,path:V.preparePath(ps(10072)),pathDistance:0,laneWidth:72};
 for(const c of [a,b]){Object.assign(c,V.position(c.path,0));assert(Math.abs(c.angle)<1e-6);assert(Math.abs(C.sample(c).angle)<1e-6);}
 assert.equal(C.contact(a,1,b,1,6),null);
});
test('four simultaneous all-way stops resolve a circular yield-right tie without overriding committed traffic',()=>{
 const cars=[180,90,0,270].map((angle,i)=>({id:i+1,pathDistance:0,entryIntersection:'j',entryETA:0,stops:new Map([[i,0]]),path:{movements:[{intersection:'j',end:100,allWayStop:true,control:{type:'stop',marking:i},junction:{entry:angle,angle,exitAngle:(angle+180)%360}}]}}));
 const courtesy=T.courtesy(cars,()=>true);assert.equal(courtesy.size,1);assert.deepEqual([...courtesy.get(1)],[2,3,4]);
 cars[1].reservation=true;assert.equal(T.courtesy(cars,()=>true).size,0,'an admitted car is never part of an unresolved courtesy tie');
});
test('one STOP lane does not turn a partially controlled multilane approach into an all-way stop',()=>{
 const controls=[{...gate(),controlledLanes:['a']}],path=V.preparePath(points,controls),m=path.movements[0];
 m.junction={...m.junction,approachLanes:[{id:'west',incoming:['a','b']} ]};T.attach(path,controls);assert.equal(m.allWayStop,false);
 controls[0].controlledLanes.push('b');T.attach(path,controls);assert.equal(m.allWayStop,true);
});
test('all-way STOP order spans lanes and divided mouths, independent of vehicle ID and distance to the conflict',()=>{
 const first=crossing(99,false,'stop',-39,0),later=crossing(1,true,'stop',-39,0);
 for(const c of [first,later]){c.path.movements[0].allWayStop=true;c.stops=new Map([['sign',c===first?1:2]]);}
 // A divided/long approach places the first driver's stop much farther back.
 first.pathDistance-=240;Object.assign(first,V.position(first.path,first.pathDistance));
 first.path.movements[0].entry=first.pathDistance+C.width(first,1)*381/214/2;
 let holds=C.reservations([later,first],1,1.67/.3048,3,.73/.3048,30);
 assert(first.reservation,'earliest full stop goes first');assert(holds.has(later.id),'later conflicting arrival waits even if it could reach the crossing sooner');
 // A second lane on the same divided mouth has its own arrival, not a phase
 // shared with all cars waiting on that approach.
 later.path.movements[0].junction={...later.path.movements[0].junction,entry:first.path.movements[0].junction.entry,input:'second-lane'};
 assert(T.order(first,later)<0);assert(T.order(later,first)>0);
});
test('a STOP driver retains the accepted turn after crossing the bar on a wide approach',()=>{
 const first=crossing(2,false,'stop',-39,0),later=crossing(1,true,'stop',-39,0);
 for(const c of [first,later]){c.path.movements[0].allWayStop=true;c.stops=new Map([['sign',c===first?1:2]]);}
 C.reservations([first,later],1,1.67/.3048,3,.73/.3048,30);assert(first.reservation);
 first.pathDistance=first.path.movements[0].entry-C.width(first,1)*381/214/2+1;first.speed=3;Object.assign(first,V.position(first.path,first.pathDistance));
 const holds=C.reservations([later,first],1,1.67/.3048,4,.73/.3048,30);
 assert(first.entryCommitted);assert(first.reservation);assert(!holds.has(first.id));assert(holds.has(later.id));
});
test('a served stop survives replanning, but moving its bar requires a new stop at the new location',()=>{
 const e=engine();let c;
 for(let i=0;i<1800;i++){e.advance(1/60);c=e.cars[0];if(c?.stops?.has('bar'))break;}
 assert(c.stops.has('bar'));const remaining=[{x:c.x,y:0,road:1,lane:0,laneWidth:12},...points.slice(1)];
 assert(e.replacePath(c,remaining));assert(c.stops.has('bar'));e.setControls([gate()]);assert(c.stops.has('bar'),'unchanged controls preserve compliance');
 const moved=gate();moved.points=moved.points.map(p=>({...p,x:p.x+30}));e.setControls([moved]);assert(!c.stops.has('bar'));
});
test('multilane and separately divided all-way STOP queues serve individual full stops without starvation',()=>{
 for(const divided of [false,true]){
  const approaches=[],sources=[],controls=[],ppf=1;
  for(let leg=0;leg<4;leg++)for(let lane=0;lane<2;lane++){
   const angle=leg*90,t={x:-Math.cos(angle*Math.PI/180),y:-Math.sin(angle*Math.PI/180)},n={x:-t.y,y:t.x};
   const entry=divided?`${leg}:${lane}`:`${leg}`,input=`in:${leg}:${lane}`,output=`out:${leg}:${lane}`,key=`${leg}:${lane}`;
   let a=approaches.find(a=>a.id===entry);if(!a)approaches.push(a={id:entry,incoming:[]});a.incoming.push(input);
   const xy=d=>({x:t.x*d+n.x*(6+lane*12),y:t.y*d+n.y*(6+lane*12)});
   const junction={entry,exit:'opposite:'+entry,input,output,angle,exitAngle:(angle+180)%360,approachLanes:approaches};
   const points=[[-400,'in'],[-120,'in'],[-120,'junction'],[120,'junction'],[120,'out'],[400,'out']].map(([d,part])=>({...xy(d),laneWidth:12,level:1,...(part==='junction'?{intersection:'all',junction}:{road:part+key,lane,station:d,direction:1})}));
   sources.push({key,rate:8,routes:[{key,points}]});
   const p=xy(-60);controls.push({id:key,marking:key,type:'stop',intersection:'all',approach:entry,controlledLanes:[input],on:[{intersection:'all',approach:entry,lane:input}],level:1,direction:t,points:[{x:p.x-n.x*6,y:p.y-n.y*6},{x:p.x+n.x*6,y:p.y+n.y*6}]});
  }
  const e=new V.Engine({behavior:B,pixelsPerFoot:ppf,speed:30,temperature:0,random:()=>.5});e.setControls(controls);e.configure(sources);e.recoverStuck=()=>{};
  const departed=new Set(),counts=new Map();
  for(let step=0;step<2700;step++){
   e.advance(1/30);
   if(process.env.DEBUG_STOPS&&e.collisionInterventions)throw new Error(JSON.stringify({time:e.time,cars:e.cars.map(c=>({id:c.id,source:c.source,x:c.x,y:c.y,speed:c.speed,stop:[...(c.stops??[])],committed:c.entryCommitted,reservation:c.reservation,situation:c.situation}))}));
   for(const c of e.cars){const m=c.path.movements[0],stamp=c.stops?.get(m.control.marking);assert(m.allWayStop);
    if(c.pathDistance+C.width(c,ppf)*381/214/2<=m.entry+.02||departed.has(c.id))continue;
    assert(stamp!=null,'every car fully stops at its own bar');
    for(const other of e.cars){if(other===c||departed.has(other.id))continue;const om=other.path.movements[0],ot=other.stops?.get(om.control.marking);
     if(ot==null||ot>=stamp-1/60)continue;
     // Opposite and same-direction parallel lanes have no crossing conflict.
     const angle=Math.abs(((m.junction.angle-om.junction.angle+540)%360)-180);
     if(angle===90)assert(other.pathDistance+C.width(other,ppf)*381/214/2>om.entry+.01,'an earlier stopped conflicting car must proceed first');
    }
    departed.add(c.id);counts.set(c.source,(counts.get(c.source)??0)+1);
   }
  }
  assert.equal(counts.size,8,'all eight lanes get turns');for(const count of counts.values())assert(count>=2,'every lane makes continued progress');
  assert.equal(e.collisionInterventions,0);
 }
});
test('a YIELD line on a road feeding a road-to-road merge yields to the through stream, whatever the bend',()=>{
 const merge=bend=>({intersection:'road-merge:9',junction:{roadMerge:true,entry:23,exit:24,input:'r:23:0',output:'r:24:0',angle:180,exitAngle:0,mergeBend:bend}});
 // Feeder lane 23 with a yield line, then the merge envelope on road 24.
 const feeder=[{x:0,y:0,road:23,lane:0,station:0,direction:1,laneWidth:12},{x:100,y:0,road:23,lane:0,station:100,direction:1,laneWidth:12},
  {x:150,y:0,road:23,lane:0,station:150,direction:1,laneWidth:12,...merge(0)},{x:200,y:0,road:24,lane:0,station:0,direction:1,laneWidth:12,...merge(0)},{x:300,y:0,road:24,lane:0,station:100,direction:1,laneWidth:12}];
 const yieldLine={id:'y:0',marking:'y',type:'yield',on:[{road:23,lane:0}],level:1,direction:{x:1,y:0},points:[{x:120,y:-6},{x:122,y:6}]};
 const path=V.preparePath(feeder,[yieldLine]),m=path.movements[0];
 assert.equal(m.control?.type,'yield','the merge adopts the unlinked yield line on its feeder');assert.equal(m.entry,120,'hold at the painted line');
 // Even if the through road bends more here, the controlled feeder yields.
 const car=(id,movement)=>({id,pathDistance:0,entryIntersection:'road-merge:9',path:{movements:[movement]}});
 const through={...merge(40),start:0,end:100,junction:{...merge(40).junction,entry:1,input:'r:1:0'}};
 assert(T.order(car(1,m),car(2,through))>0);assert(T.order(car(2,through),car(1,m))<0);
 // A signal virtual bar or an intersection-linked line does not attach to the merge.
 assert.equal(V.preparePath(feeder,[{...yieldLine,intersection:'j'}]).movements[0].control,undefined);
});

test('standalone yield holds before an unjoined crossing and through traffic ignores its waiting entrant',()=>{
 const make=(id,vertical,station,speed,yielding=false)=>{
  const xy=s=>vertical?{x:0,y:s-300}:{x:s-300,y:0};
  const points=[0,200,260,300,400,700].map(s=>({...xy(s),road:id,lane:0,station:s,direction:1,laneWidth:12,level:1}));
  const control={id:'local-yield',marking:'local-yield',type:'yield',on:[{road:id,lane:0}],level:1,direction:vertical?{x:0,y:1}:{x:1,y:0},
   points:vertical?[{x:-6,y:-40},{x:6,y:-38}]:[{x:-40,y:-6},{x:-38,y:6}]};
  const path=V.preparePath(points,yielding?[control]:[]);
  return {id,path,pathDistance:station,distance:station,speed,driver:B.profile(()=>.5,0),...V.position(path,station)};
 };
 const waiting=make(1,false,260-10*381/214/2,0,true),through=make(2,true,120,30);
 assert(C.priority(waiting,through,1)>0,'yield control, not car ID, gives through priority');
 const creep={...waiting,pathDistance:waiting.pathDistance+.02,reservation:true};
 assert(C.priority(creep,through,1)>0,'a virtual merge grant and numerical creep are not an accepted local crossing');
 const threat=C.threat(waiting,C.scene([waiting,through],1),30,.73/.3048,1);
 assert(threat,'stopped driver must observe long enough to finish the crossing');
 assert(threat.distance<.01,'hold with the bumper at the yield line, before the crossing');
 assert.equal(C.threat(through,C.scene([waiting,through],1),30,.73/.3048,1),null,'through road does not yield to waiting feeder');
 const entered=make(1,false,295,10,true);entered.reservation=true;entered.localGate={path:entered.path,id:'local-yield',granted:true,entered:true};
 assert(C.priority(entered,through,1)<0,'an accepted body already entering must clear');
 assert.equal(C.threat(waiting,C.scene([waiting],1),30,.73/.3048,1),null,'empty yield still imposes no mandatory stop');
});

test('a yield at a later merge does not reserve against cars still waiting before an earlier merge',()=>{
 const feeder=crossing(1,true,'yield',-39,0);
 feeder.path.movements[0].junction.roadMerge=true;
 const earlier={roadMerge:true,entry:20,exit:21,input:'r:20:0',output:'r:21:0',angle:180,exitAngle:0,mergeBend:30};
 const target={roadMerge:true,entry:21,exit:22,input:'r:21:0',output:'r:22:0',angle:180,exitAngle:0,mergeBend:0};
 const points=[[-600,null],[-400,'earlier'],[-250,'earlier'],[-180,'earlier'],[-100,'j'],[0,'j'],[100,'j'],[500,null]]
  .map(([x,intersection])=>({x,y:0,laneWidth:12,level:1,...(intersection?{intersection,junction:intersection==='earlier'?earlier:target}:{})}));
 const path=V.preparePath(points),other={id:2,path,pathDistance:320,distance:320,speed:0,driver:B.profile(()=>.5,0),...V.position(path,320)};
 let holds=C.reservations([feeder,other],1,1.67/.3048,1,.73/.3048,30);
 assert(!holds.has(feeder.id),'a queue before the upstream merge cannot block the later crossing');
 assert(feeder.reservation);
 other.pathDistance=430;other.distance=430;other.speed=30;Object.assign(other,V.position(path,430));
 delete feeder.reservation;
 holds=C.reservations([feeder,other],1,1.67/.3048,2,.73/.3048,30);
 assert(holds.has(feeder.id),'traffic that has entered the earlier merge stays visible');
});

test('standalone yield admits the physical crossing gap before its unrelated downstream merge',()=>{
 const junction=(entry)=>({roadMerge:true,entry,exit:entry+10,input:`r:${entry}:0`,output:`r:${entry+10}:0`,angle:180,exitAngle:0,mergeBend:10});
 const path=(road,vertical,control)=>V.preparePath([0,200,260,300,350,500,700].map(station=>({
  x:vertical?0:station-300,y:vertical?station-300:0,road,lane:0,station,direction:1,laneWidth:12,level:1,
  ...(station>=200&&station<=500?{intersection:'merge:'+road,junction:junction(road)}:{})})),control?[{
   id:'y',marking:'y',type:'yield',on:[{road,lane:0}],level:1,direction:{x:1,y:0},points:[{x:-40,y:-6},{x:-38,y:6}]}]:[]);
 const own=path(1,false,true),other=path(2,true,false);
 const car=(id,path,d,speed)=>({id,path,pathDistance:d,distance:d,speed,driver:B.profile(()=>.5,0),...V.position(path,d)});
 const a=car(1,own,260-10*381/214/2,0),b=car(2,other,120,30);
 const holds=C.reservations([a,b],1,1.67/.3048,0,.73/.3048,30);
 assert(holds.has(a.id),'different merge IDs do not hide the actual crossing hazard');
 assert(holds.get(a.id).gap<7,'hold remains at the painted line');assert(!holds.has(b.id),'uncontrolled circulating road keeps moving');
 b.pathDistance=500;Object.assign(b,V.position(b.path,500));
 assert(!C.reservations([a,b],1,1.67/.3048,1,.73/.3048,30).has(a.id),'yield releases after the crossing body clears');
 // Static legal geometry identifies the full first crossing independently of
 // the current traffic, and does not claim a later disjoint crossing.
 const distant=V.preparePath(other.points.map(p=>({...p,x:p.x+50,road:3})));
 const catalog=[{path:other},{path:distant}];
 const isolated=car(1,own,260-10*381/214/2,0);
 C.reservations([isolated],1,1.67/.3048,2,.73/.3048,30,new Map(),catalog);
 const window=isolated.localWindows.values[0];
 assert(window.end>300,'retain permission until the actual crossing has cleared, even with a set-back line');
 assert(window.end<350,'do not reserve the unrelated next crossing');
 const second={...own.controls[0],id:'second-yield',marking:'second-yield',points:[{x:-10,y:-6},{x:-8,y:6}]};
 const pairedPath=V.preparePath(own.points,[own.controls[0],second]),paired=car(4,pairedPath,200,0);
 C.reservations([paired],1,1.67/.3048,2,.73/.3048,30,new Map(),catalog);
 assert.equal(paired.localWindows.values.length,1,'overlapping yield lines are one continuous crossing admission');
 assert.deepEqual(paired.localWindows.values[0].ids,[own.controls[0].id,second.id]);
 // A different accepted crossing farther along this route imposes a real
 // future hold, while the current yield still has a clear gap to enter.
 const remoteControl={id:'remote',marking:'remote',type:'yield',on:[{road:99,lane:0}],level:1,
  direction:{x:0,y:1},points:[{x:194,y:-40},{x:206,y:-38}]};
 const remotePath=V.preparePath(other.points.map(p=>({...p,x:p.x+200,road:99})),[remoteControl]);
 const remote=car(9,remotePath,290,0),held=car(10,own,240,0);
 remote.localGate={path:remotePath,id:remoteControl.id,granted:true,entered:true};
 const distantHold=C.reservations([held,remote],1,1.67/.3048,2,.73/.3048,30,new Map(),[{path:own},{path:other},{path:remotePath}]);
 assert(distantHold.has(held.id),'later occupied crossing still imposes a hold');
 assert(distantHold.get(held.id).gap>100,'hold belongs to the later crossing');
 assert(held.localGate.granted,'distant hold must not cancel admission at the current clear yield');
 isolated.pathDistance=261;isolated.distance=261;Object.assign(isolated,V.position(own,261));
 const approaching=car(2,other,120,30);
 const later=C.reservations([isolated,approaching],1,1.67/.3048,3,.73/.3048,30,new Map(),catalog);
 assert(isolated.localGate.entered);assert(later.has(approaching.id),'later arrivals hold before the actual crossing');
 assert.equal(C.threat(isolated,C.scene([isolated,approaching],1),30,.73/.3048,1),null,'coarse sensing cannot cancel current physical crossing admission');
 const safeHold=approaching.pathDistance+later.get(approaching.id).gap-(approaching.driver.jamGap/.3048);
 approaching.pathDistance=safeHold;approaching.distance=safeHold;approaching.speed=0;Object.assign(approaching,V.position(other,safeHold));
 const stillHeld=C.reservations([isolated,approaching],1,1.67/.3048,4,.73/.3048,30,new Map(),catalog);
 assert(stillHeld.has(approaching.id),'resting at the safe hold is not occupation of the crossing');
 assert(!stillHeld.has(isolated.id),'safe hold must not make the accepted entrant yield back');
});


test('merge priority never adopts a yield after the receiving join or on an unrelated earlier road',()=>{
 const tag={intersection:'road-merge:9',junction:{roadMerge:true,entry:23,exit:24,input:'r:23:0',output:'r:24:0',angle:180,exitAngle:0,mergeBend:0}};
 const points=[{x:0,y:0,road:7,station:0},{x:50,y:0,road:7,station:50},
  {x:50,y:0,road:23,station:0},{x:100,y:0,road:23,station:50,...tag},{x:200,y:0,road:23,station:150,...tag},
  {x:200,y:0,road:24,station:0,...tag},{x:280,y:0,road:24,station:80,...tag},{x:400,y:0,road:24,station:200}]
  .map(p=>({...p,lane:0,laneWidth:12,level:1,direction:1}));
 const control=(road,x)=>({id:'yield-'+road,marking:'yield-'+road,type:'yield',on:[{road,lane:0}],level:1,direction:{x:1,y:0},points:[{x,y:-6},{x:x+2,y:6}]});
 for(const controls of [[control(7,20)],[control(24,240)],[control(7,20),control(24,240)]])
  assert.equal(V.preparePath(points,controls).movements[0].control,undefined,'only this incoming lane can set merge priority');
 assert.equal(V.preparePath(points,[control(7,20),control(23,120),control(24,240)]).movements[0].control.marking,'yield-23');
});

test('a stopped upstream queue cannot claim a future crossing through its stationary leader',()=>{
 const minor=crossing(1,true,'yield',-39,0),main=crossing(2,false,null,-100,0);
 let holds=C.reservations([minor,main],1,1.67/.3048,0,.73/.3048,30);
 assert(holds.has(minor.id),'an unconstrained car can accelerate into the crossing');
 delete minor.reservation;delete main.reservation;
 const observations=new Map([[main.id,{gap:7,car:{id:3,speed:0}}]]);
 holds=C.reservations([minor,main],1,1.67/.3048,1,.73/.3048,30,observations);
 assert(!holds.has(minor.id),'following forecast cannot drive through a stopped leader');
 main.pathDistance=1000;Object.assign(main,V.position(main.path,1000));
 holds=C.reservations([minor,main],1,1.67/.3048,2,.73/.3048,30,observations);
 assert(holds.has(minor.id),'a stationary body already occupying the crossing still blocks it');
});

test('merge clearance never makes an ahead vehicle yield to its own following queue',()=>{
 // Different incoming movement identities persist along the shared receiving
 // stream; actual leader observations identify its physical queue order.
 const ahead=crossing(1,true,'yield',-39,0),rear=crossing(2,false,null,-70,0);
 let holds=C.reservations([ahead,rear],1,1.67/.3048,0,.73/.3048,30);
 assert(holds.has(ahead.id),'control case has a crossing claim');
 delete ahead.reservation;delete rear.reservation;
 const observations=new Map([[rear.id,{car:{id:3,speed:0},gap:7}],[3,{car:ahead,gap:7}]]);
 holds=C.reservations([ahead,rear],1,1.67/.3048,1,.73/.3048,30,observations);
 assert(!holds.has(ahead.id),'a follower several vehicles back cannot block its own leader');
});

test('merge priority remains available until the rear bumper clears the movement envelope',()=>{
 for(const ppf of [1,6]){
  const c={id:1,pixelsPerFoot:ppf,laneWidth:12*ppf,entryIntersection:'merge',path:{movements:[{intersection:'merge',start:0,end:100*ppf,junction:{roadMerge:true}}]}};
  const half=10*ppf*381/214/2;
  c.pathDistance=100*ppf+half/2;assert.equal(T.movement(c),c.path.movements[0],'center passing the end must not drop priority while its rear still occupies it');
  c.pathDistance=100*ppf+half+.001;assert.equal(T.movement(c),undefined);
 }
});

test('an accepted road merge remains committed while a downstream hold temporarily clears its reservation flag',()=>{
 const car=crossing(1,true,'yield',20,0);car.path.movements[0].junction.roadMerge=true;
 car.entryIntersection='j';car.entryCommitted=true;delete car.reservation;
 C.reservations([car],1,1.67/.3048,1,.73/.3048,30);
 assert.equal(car.entryCommitted,true);assert.equal(car.reservation,true,'entered traffic retains its granted clearance');
});

test('permission at an earlier geometric crossing does not override a later yield at the same lane join',()=>{
 const tag={intersection:'road-merge:9',junction:{roadMerge:true,entry:23,exit:24,input:'r:23:0',output:'r:24:0',angle:180,exitAngle:0,mergeBend:0}};
 const points=[{x:0,y:0,road:7,station:0},{x:50,y:0,road:7,station:50},{x:50,y:0,road:23,station:0},
  {x:100,y:0,road:23,station:50,...tag},{x:200,y:0,road:23,station:150,...tag},{x:200,y:0,road:24,station:0,...tag},{x:300,y:0,road:24,station:100,...tag}]
  .map(p=>({...p,lane:0,laneWidth:12,level:1,direction:1}));
 const control=(road,x)=>({id:'y'+road,marking:'y'+road,type:'yield',on:[{road,lane:0}],level:1,direction:{x:1,y:0},points:[{x,y:-6},{x:x+2,y:6}]});
 const path=V.preparePath(points,[control(7,20),control(23,120)]),old=path.controls[0];
 const feeder={id:1,path,pathDistance:110,entryIntersection:tag.intersection,laneWidth:12,pixelsPerFoot:1,
  localWindows:{path,values:[{control:old,distance:20,end:180}]},localGate:{path,id:old.id,granted:true,entered:true}};
 const through={id:2,path:{...path,controls:[],movements:[{...path.movements[0],control:undefined,junction:{...tag.junction,entry:99,input:'r:99:0'}}]},pathDistance:110,entryIntersection:tag.intersection,laneWidth:12,pixelsPerFoot:1};
 assert(C.priority(feeder,through)>0,'the current feeder still yields to the uncontrolled stream');
 assert(C.priority(through,feeder)<0);
});

test('a stationary yield cycle releases one proven-clear legal movement and holds its peers',()=>{
 const G=require('../js/simulator-gaps.js');
 const setup=()=>{
  const a=crossing(1,true,'yield',-60,0),b=crossing(2,false,null,-60,0);
  for(const c of [a,b]){c.entryIntersection='j';c.path.movements[0].junction.roadMerge=true;}
  const cars=[a,b],obstacles=new Map([[a.id,{car:b,gap:7}],[b.id,{car:a,gap:7}]]);
  const forecast=c=>G.forecast(c,1,30,C.desiredSpeed,null,c.path.length);
  return {a,b,cars,obstacles,forecast};
 };
 let {a,b,cars,obstacles,forecast}=setup();
 assert.equal(C.releaseYieldCycles(cars,obstacles,new Map(),1,0,forecast),1);
 assert(b.yieldCourtesy,'uncontrolled through movement goes first');assert(!a.yieldCourtesy);
 assert(!obstacles.has(b.id));assert.equal(obstacles.get(a.id).car.id,b.id);
 assert.equal(C.contact(b,b.yieldCourtesy.end-b.pathDistance,a,0,1),null,'accepted path clears the held peer');
 ({a,b,cars,obstacles,forecast}=setup());
 const occupied=crossing(3,false,null,0,0);cars.push(occupied);
 assert.equal(C.releaseYieldCycles(cars,obstacles,new Map(),1,0,forecast),0,'an actual body in the crossing cannot be bypassed');
 ({a,b,cars,obstacles,forecast}=setup());
 const approaching=crossing(3,true,null,-210,30);cars.push(approaching);
 assert.equal(C.releaseYieldCycles(cars,obstacles,new Map(),1,0,forecast),0,'moving outsider timing still blocks unsafe courtesy');
});

test('local yield forecast does not park the entrant at its cleared prediction endpoint',()=>{
 const own=V.preparePath([-100,0,40,200].map(x=>({x,y:0,road:1,lane:0,station:x+100,direction:1,laneWidth:12,level:1})),[{
  id:'y',marking:'y',type:'yield',on:[{road:1,lane:0}],level:1,direction:{x:1,y:0},points:[{x:0,y:-6},{x:2,y:6}]}]);
 const cross=V.preparePath([-300,-200,0,200].map(y=>({x:35,y,road:2,lane:0,station:y+300,direction:1,laneWidth:12,level:1})));
 const driver=B.profile(()=>.5,0),a={id:1,path:own,pathDistance:80,speed:30,driver,...V.position(own,80)},
  b={id:2,path:cross,pathDistance:100,speed:30,driver,...V.position(cross,100)};
 assert.equal(C.threat(a,C.scene([a,b],1),30,.73/.3048,1),null,'traffic arriving after the local crossing has cleared must not hold the yield');
});
test('a bar painted across an approach mouth, or reached at the end of a lane change, still attaches',()=>{
 // Paint 398-402 straddles the mouth at x=400: its upstream edge is on the road, the bar belongs to the approach lane.
 const mouth={...gate(),on:[{intersection:'j',approach:'west',lane:'w'}],points:[{x:398,y:-6},{x:402,y:6}]};
 const ps=points.map(p=>p.intersection?{...p,junction:{...p.junction,input:'w'}}:p);
 const path=V.preparePath(ps,[mouth]);assert.equal(path.controls.length,1);assert.equal(path.controls[0].distance,400);assert.equal(path.movements[0].entry,400);
 // A lane change settling from lane 1 into lane 0 on the bar still meets lane 0's line.
 const settling=[{x:0,y:12,road:1,lane:1,station:0,direction:1,laneWidth:12},{x:299,y:12,road:1,lane:1,station:299,direction:1,laneWidth:12},
  {x:301,y:0,road:1,lane:0,station:301,direction:1,laneWidth:12},...points.slice(1)];
 const changed=V.preparePath(settling,[gate()]);assert.equal(changed.controls.length,1);assert(Math.abs(changed.controls[0].distance-Math.hypot(2,12)/2-299)<1e-6);
});
test('right of way never admits a car into crossing space another stopped body occupies',()=>{
 // The cross-street car is past its bar inside the junction but not yet entitled to go
 // (unserved STOP). The other car may not take a reservation through its body.
 const blocker=crossing(2,false,'stop',-5,0),arriving=crossing(1,true,null,-60,20);
 const holds=C.reservations([blocker,arriving],1,1.67/.3048,0,.73/.3048,30);
 assert(!arriving.reservation,'no reservation through an occupied crossing');assert.equal(holds.get(arriving.id)?.car.id,blocker.id);
 // Once that body is clear of the path, ordinary admission resumes.
 const clear=crossing(2,false,'stop',-60,0),again=crossing(1,true,null,-60,20);
 C.reservations([clear,again],1,1.67/.3048,0,.73/.3048,30);assert(again.reservation);
});
