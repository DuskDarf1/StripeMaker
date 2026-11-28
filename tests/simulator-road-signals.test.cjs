const {test}=require('node:test'),assert=require('node:assert/strict');
const V=require('../js/simulator-vehicles.js'),B=require('../js/simulator-drivers.js'),C=require('../js/simulator-collisions.js'),M=require('../js/simulator-signals.js');
// A road ending at a joint, continued by another road: no intersection record.
const points=[{x:0,y:0,road:1,lane:0,station:0,direction:1,laneWidth:12},{x:400,y:0,road:1,lane:0,station:400,direction:1,laneWidth:12},
  {x:400,y:0,road:2,lane:0,station:0,direction:1,laneWidth:12},{x:900,y:0,road:2,lane:0,station:500,direction:1,laneWidth:12}];
const bar=signal=>({id:'roadSignal:bar:0',marking:'bar',type:'roadSignal',signal,on:[{road:1,lane:0}],controlledLanes:[],level:1,direction:{x:1,y:0},points:[{x:300,y:-6},{x:302,y:6}]});
function engine(signal,records=[]){
  const e=new V.Engine({behavior:B,speed:30,pixelsPerFoot:1,temperature:0,random:()=>.5});
  e.setControls([bar(signal)]);e.signals=new M.System(records,1,[{marking:'bar',type:'signal',...signal}]);
  e.configure([{key:'s',rate:1,routes:[{key:'r',points}]}]);return e;
};
const front=c=>c.pathDistance+C.width(c,1)*381/214/2;

test('an unlinked road signal holds traffic at the bar on red and releases it on green',()=>{
  const timing={green:1,yellow:3,red:40},e=engine({timing});let held=false,passed=false;
  for(let i=0;i<60*70;i++){
    e.advance(1/60);const c=e.cars[0];if(!c)continue;
    const {aspect}=e.signals.roadAspect({timing});
    if(front(c)>300.01){assert.notEqual(aspect,'red','never enter on red');passed=true;break;}
    if(aspect==='red'&&c.speed===0&&300-front(c)<2)held=true;
  }
  assert(held,'waits at the bar');assert(passed,'proceeds when the cycle returns to green');
});

test('own timing is a green, yellow, red cycle within the yellow bounds',()=>{
  const s=new M.System([],1,[]);
  assert.deepEqual(M.roadSignalTiming({green:10,yellow:9,red:5}),{green:10,yellow:6,red:5});
  for(const [time,aspect] of [[0,'green'],[9.9,'green'],[10.5,'yellow'],[14.5,'red'],[19.9,'red'],[20.1,'green']]){
    s.time=time;assert.equal(s.roadAspect({timing:{green:10,yellow:4,red:6}}).aspect,aspect,`t=${time}`);
  }
});

test('a linked road signal follows the chosen phases and calls them while waiting',()=>{
  let green=false;
  const controller={config:{version:1,phases:[1,2,3,4,5,6,7,8].map(id=>({id,enabled:true,yellow:4}))},errors:[],calls:new Set(),rings:[],
    aspect:n=>n===6&&green?'green':'red',step(){},reset(){}};
  const e=engine({intersection:'j',phases:[6]});e.signals.records.set('j',{id:'j',config:{version:1},controller});
  let held=false,called=false,passed=false;
  for(let i=0;i<60*60;i++){
    e.advance(1/60);const c=e.cars[0];if(!c)continue;
    if(controller.calls.has(6))called=true;
    if(!green&&c.speed===0&&300-front(c)<2){held=true;if(called)green=true;}
    if(front(c)>300.01){assert(green,'enters only with phase 6 green');passed=true;break;}
  }
  assert(held);assert(called,'the waiting car calls phase 6');assert(passed);
  // Without chosen phases the line stays red; a missing controller falls back to own timing.
  assert.equal(e.signals.roadAspect({intersection:'j',phases:[]}).aspect,'red');
  e.signals.time=0;assert.equal(e.signals.roadAspect({intersection:'gone',timing:{green:5}}).aspect,'green');
});
