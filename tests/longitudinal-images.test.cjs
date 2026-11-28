const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm'),fs=require('node:fs');
function harness() {
 const element=(tag)=>({tag,attrs:{},children:[],setAttribute(k,v){this.attrs[k]=String(v);},append(e){this.children.push(e);}});
 const app={lineStyles:require('../js/line-styles.js'),itemTransform:{apply:(_,p)=>p}};
 vm.runInNewContext(fs.readFileSync(require.resolve('../js/longitudinal.js'),'utf8'),{window:{StripeMaker:app},document:{addEventListener(){},createElementNS:(_,tag)=>element(tag)}});
 return {app,element};
}
const all=(e,tag)=>[...(e.tag===tag?[e]:[]),...e.children.flatMap(c=>all(c,tag))];
function draw(loop,points=[{x:0,y:0},{x:30,y:0}],from=0,to=1) {
 const {app,element}=harness(),parent=element('svg');
 const line={id:'image',style:'custom',on:{road:1,k:1},from,to,custom:{image:{src:'data:image/png;base64,AAAA',width:10,height:100},imageWidth:12,imageLength:10,loop}};
 const sheet={inchesPerPixel:12,lines:[line]};
 app.longitudinal.begin(sheet,[{key:'r:1:1',on:line.on,points}]);
 app.longitudinal.drawTarget(sheet,'r:1:1',points,null,parent);
 return parent;
}
test('longitudinal artwork loops, crops at the loop point, and leaves optional gaps',()=>{
 for(const [loop,count] of [[10,3],[5,6],[15,2]]) {
  const svg=draw(loop),images=all(svg,'image'),clips=all(svg,'clipPath');
  assert.equal(images.length,count);assert.equal(clips.length,count);
  assert(images.every(i=>i.attrs.href.startsWith('data:image/png;')));
  assert(images.every(i=>i.attrs.transform.startsWith('matrix(')));
  assert.equal(all(svg,'g').length,count,'PDF-compatible clipped image groups');
 }
});
test('longitudinal image strips follow bends and retain their repeat phase on partial stretches',()=>{
 const bend=draw(10,[{x:0,y:0},{x:15,y:0},{x:15,y:15}]);
 const matrices=all(bend,'image').map(i=>i.attrs.transform);
 assert(matrices.some(m=>m.startsWith('matrix(0 1 10 0')));
 assert(matrices.some(m=>m.startsWith('matrix(-1 0 0 10')));
 const partial=draw(10,undefined,.1,.9);
 assert.equal(all(partial,'image').length,3);
 assert.match(all(partial,'image')[0].attrs.transform,/ 0 -0.5\)$/,'image origin remains at the chain start');
});
