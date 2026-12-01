/* Lateral pavement marking dimensions: node --test tests/marking-catalog.test.cjs */
const test = require('node:test');
const assert = require('node:assert/strict');
globalThis.window = globalThis;
require('../assets/markings/symbols.js');
require('../assets/markings/font.js');
require('../assets/markings/cfx.js');
require('../assets/markings/bike.js');
require('../assets/markings/ohio.js');
require('../assets/markings/caltrans.js');
const C = require('../js/marking-catalog.js');

const IN = 1 / 12;
const near = (actual, expected, tolerance, label) =>
  assert(Math.abs(actual - expected) <= tolerance, `${label}: ${actual} vs ${expected}`);
const size = marking => {
  const b = C.bounds(C.geometry(marking).parts);
  return { width: b.x1 - b.x0, length: b.y1 - b.y0, b };
};
const area = ring => Math.abs(ring.reduce((s, p, i) => { const q = ring[(i + 1) % ring.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0) / 2);
const paint = marking => C.geometry(marking).parts.reduce((s, p) => s + area(p.rings[0]) - p.rings.slice(1).reduce((t, r) => t + area(r), 0), 0);

test('every catalog entry draws something', () => {
  for (const item of C.catalog) {
    const g = C.geometry({ type: item.id, route: '95', text: 'ONLY' });
    assert(g.parts.length > 0 && g.length > 0, item.id);
  }
});

test('lines across the lane (711-001 sheet 2)', () => {
  const stop = C.geometry({ type: 'stopLine' }, [{ left: -6, right: 6 }]);
  assert.equal(stop.length, 24 * IN);
  near(size({ type: 'stopLine' }).width, 12, 1e-9, 'stop line spans the lane');
  const both = C.geometry({ type: 'stopLine', all: true }, [{ left: -6, right: 6 }, { left: 6, right: 18 }]);
  near(C.bounds(both.parts).x1 - C.bounds(both.parts).x0, 24, 1e-9, 'stop line spans both lanes');
  const yieldLine = C.geometry({ type: 'yieldLine' }, [{ left: -6, right: 6 }, { left: 6, right: 18 }]);
  assert.equal(yieldLine.parts.length, 10);
  for (const p of yieldLine.parts) {
    const b = C.bounds([p]);
    near(b.x1 - b.x0, 18 * IN, 1e-9, 'triangle base'); near(b.y1 - b.y0, 27 * IN, 1e-9, 'triangle height');
    // The point faces approaching traffic (the back of the marking).
    assert(p.rings[0].some(([, y]) => y === 0) && p.rings[0].filter(([, y]) => y === 0).length === 1);
  }
  // Equally spaced within the lane.
  const centers = yieldLine.parts.slice(0, 5).map(p => p.rings[0][0][0]);
  const gaps = centers.slice(1).map((c, i) => c - centers[i]);
  for (const g of gaps) near(g, gaps[0], 1e-9, 'spacing');
  near(centers[0] - 9 * IN - -6, 6 - (centers[4] + 9 * IN), 1e-9, 'edge gaps');
});

test('arrows and symbols at 711-001 sheet 1 dimensions (within 1", note 2)', () => {
  const tol = 1.5 * IN;
  near(size({ type: 'through' }).length, 9.5, tol, 'through arrow');
  near(size({ type: 'through' }).width, 40 * IN, tol, "through arrow's 3'-4\" head");
  near(size({ type: 'turnLeft' }).length, 8, tol, 'turn arrow');
  near(size({ type: 'uTurn' }).length, 10, tol, 'U-turn arrow');
  near(size({ type: 'uTurn' }).width, 7, tol, "U-turn 3'-4\" + 3'-8\"");
  near(size({ type: 'throughLeft' }).length, 12.75, tol, 'turn and through arrow');
  near(size({ type: 'preferential' }).length, 13, tol, 'preferential diamond');
  near(size({ type: 'preferential' }).width, 3, tol, 'preferential diamond width');
  near(size({ type: 'railroad' }).length, 20, 1e-6, 'RXR');
  near(size({ type: 'railroad' }).width, 8, 0.01, 'RXR width');
  near(size({ type: 'pedestrian' }).length, 15, 1e-9, 'pedestrian warning');
  near(size({ type: 'pedestrian' }).width, 6, 1e-9, 'pedestrian warning width');
  // Square footage printed on the sheet (paint is solid, including bridged stencil gaps).
  near(paint({ type: 'through' }), 12, 0.5, 'through S.F.');
  near(paint({ type: 'turnLeft' }), 17, 1, 'turn S.F.');
  near(paint({ type: 'wrongWay' }), 24, 1, 'wrong-way S.F.');
  near(paint({ type: 'preferential' }), 11, 0.5, 'preferential S.F.');
});

test('arrows are solid, one piece each', () => {
  for (const type of ['through', 'turnLeft', 'turnRight', 'throughLeft', 'throughRight', 'uTurn', 'mergeLeft']) {
    assert.equal(C.geometry({ type }).parts.length, 1, type);
  }
});

test('right-hand arrows mirror the left-hand ones', () => {
  const left = size({ type: 'turnLeft' }).b, right = size({ type: 'turnRight' }).b;
  near(left.x0, -right.x1, 1e-9, 'mirror'); near(left.x1, -right.x0, 1e-9, 'mirror');
});

test('two-way left turn arrows: 8-12-8 ft, opposing (711-001 sheet 8)', () => {
  const g = C.geometry({ type: 'twoWayLeft' });
  near(g.length, 2 * C.geometry({ type: 'turnLeft' }).length + 12, 0.01, 'pair length');
});

test('yield ahead triangles (MUTCD Figure 3B-20)', () => {
  for (const [speed, length, bar] of [['fast', 20, 36], ['slow', 13, 30]]) {
    const g = C.geometry({ type: 'yieldAhead', speed });
    near(g.length, length, 1e-9, speed);
    near(size({ type: 'yieldAhead', speed }).width, 6, 1e-9, `${speed} width`);
    const inner = g.parts[0].rings[1];
    near(length - Math.max(...inner.map(p => p[1])), bar * IN, 1e-9, `${speed} bar`);
  }
});

test('route shields at 711-001 sizes with pavement numerals', () => {
  const art = C.geometry({ type: 'shieldInterstate', route: '95', size: 'arterial' });
  near(art.length, 15, 1e-9, 'arterial'); near(size({ type: 'shieldInterstate', route: '95' }).width, 6, 1e-3, 'arterial width');
  const lim = size({ type: 'shieldInterstate', route: '95', size: 'limited' });
  near(lim.length, 20, 1e-9, 'limited'); near(lim.width, 8, 1e-3, 'limited width');
  // Three digits widen the shield (711-001 note 5).
  assert(size({ type: 'shieldUS', route: '301' }).width > size({ type: 'shieldUS', route: '41' }).width);
  // Filled shields: the U.S. shield sits on its black panel.
  assert(C.geometry({ type: 'shieldUS', route: '41' }).parts.some(p => p.fill === '#000000' && p.rule === 'evenodd'));
  // Numerals are 8'-0" on the arterial shield.
  const numerals = art.parts.filter(p => p.fill === '#ffffff' && p.rule === 'nonzero');
  const b = C.bounds(numerals);
  near(b.y1 - b.y0, 8, 0.05, 'numeral height');
  assert(numerals.every(p => p.rings.flat().every(([x]) => Math.abs(x) < 3)), 'numerals inside the shield');
});

test('FDOT route markers stretched for pavement, numbers in pavement lettering', () => {
  for (const type of ['shieldState', 'shieldToll', 'shieldTurnpike']) {
    near(size({ type, route: '60' }).length, 15, 1e-6, type);
    near(size({ type, route: '60', size: 'limited' }).length, 20, 1e-6, `${type} limited`);
  }
  // The square Florida Route Marker becomes 6 ft x 15 ft; its 41.67/100 legend area
  // stretches to 6.25 ft numerals.
  near(size({ type: 'shieldState', route: '60' }).width, 6, 1e-6, 'state width');
  const state = C.geometry({ type: 'shieldState', route: '60' });
  const digits = state.parts.slice(C.geometry({ type: 'shieldState', route: '' }).parts.length);
  assert(digits.length >= 2);
  near(C.bounds(digits).y1 - C.bounds(digits).y0, 6.25, 0.05, 'state numerals');
  // Four-digit state roads use the wider face; the Turnpike has no number.
  assert(size({ type: 'shieldState', route: '9336' }).width > 6);
  assert.equal(C.geometry({ type: 'shieldTurnpike', route: '91' }).parts.length, C.geometry({ type: 'shieldTurnpike' }).parts.length);
  assert(C.geometry({ type: 'shieldToll', route: '417' }).parts.length > C.geometry({ type: 'shieldToll' }).parts.length);
});

test('one word marking, typed by the user', () => {
  assert.deepEqual(C.catalog.filter(i => i.kind === 'word').map(i => i.name), ['Word marking']);
  assert.equal(C.geometry({ type: 'word', text: '' }).parts.length, 0);
});

test('every part of a multi-unit marking names the point it turns about', () => {
  const g = C.build({ type: 'word', text: 'LEFT\nONLY', gap: 32, contrast: 'block' });
  assert.deepEqual([...new Set(g.parts.map(p => p.unit))].sort((a, b) => a - b), [4, 44]);
  assert.equal(g.parts.filter(p => p.contrast).length, 2, 'a block per line');
  assert.deepEqual([...new Set(C.geometry({ type: 'twoWayLeft' }).parts.map(p => p.unit))].length, 2);
});

test('word messages: 8 ft letters, first line nearest the driver', () => {
  const g = C.geometry({ type: 'word', text: 'left\nonly', gap: 40 });
  near(g.length, 8 + 40 + 8, 1e-9, 'two lines');
  const lines = C.textLines('left\n\nonly ');
  assert.deepEqual(lines, ['LEFT', 'ONLY']);
  const first = C.lettering('LEFT', 8), b = C.bounds(first.parts);
  near(b.y1 - b.y0, 8, 1e-3, 'letter height'); near((b.x0 + b.x1) / 2, 0, 1e-6, 'centered in the lane');
  assert.deepEqual(C.unsupported('ONLY!?'), ['!', '?']);
  assert.equal(C.LINE_GAP.min, 32); assert.equal(C.LINE_GAP.max, 80);
});

test('black contrast (FDM 230.3.1.3)', () => {
  const stop = C.build({ type: 'stopLine', contrast: 'border' }, [{ left: -6, right: 6 }]);
  const black = C.bounds(stop.parts.filter(p => p.contrast));
  near(black.y0, -4 * IN, 1e-9, 'stop line border before'); near(black.y1, 24 * IN + 4 * IN, 1e-9, 'after');
  const border = C.build({ type: 'through', contrast: 'border' });
  assert(border.parts[0].contrast && border.parts[0].stroke === 3 * IN, '1.5" border each side of the outline');
  const block = C.build({ type: 'through', contrast: 'block' });
  const box = C.bounds([block.parts[0]]), art = C.bounds(C.geometry({ type: 'through' }).parts);
  near(box.x0, art.x0 - 1.5 * IN, 1e-9, 'block margin'); near(box.y1, art.y1 + 1.5 * IN, 1e-9, 'block margin');
  const yields = C.build({ type: 'yieldLine', contrast: 'border' }, [{ left: -6, right: 6 }]);
  assert.equal(yields.parts.filter(p => p.contrast).length, 5, 'a block per triangle');
  assert.equal(C.build({ type: 'through' }).parts.filter(p => p.contrast).length, 0);
});

test('repeats run back from the first marking', () => {
  assert.deepEqual(C.repeats({}), [0]);
  assert.deepEqual(C.repeats({ repeat: { length: 250, spacing: 100 } }), [0, 100, 200]);
  assert.deepEqual(C.repeats({ repeat: { length: 200, spacing: 100 } }), [0, 100, 200]);
});

test('composed left-right arrows share the FDOT stem and fit their lane', () => {
  assert.equal(C.find('roundabout').id, 'turnLeft', 'saved roundabout arrows open as left turns with the dot');
  for (const type of ['leftRight', 'throughLeftRight']) {
    const g = C.geometry({ type }, [{ left: -6, right: 6 }]);
    assert.equal(g.parts.length, 1, `${type} is one solid piece`);
    const b = C.bounds(g.parts);
    assert(b.x1 - b.x0 <= 11 + 1e-9, `${type} clears the lane lines`);
    near(b.x0, -b.x1, 1e-6, `${type} is symmetric about its stem`);
    // In a wider lane it keeps its drawn size.
    const wide = C.bounds(C.geometry({ type }, [{ left: -7, right: 7 }]).parts);
    assert(wide.x1 - wide.x0 > 11.5);
  }
  near(C.geometry({ type: 'throughLeftRight' }, [{ left: -7, right: 7 }]).length, C.geometry({ type: 'throughLeft' }).length, 1e-6, 'through head length kept');
});

test('roundabout dot: an option on stemmed arrows, left of the stem', () => {
  assert(C.find('turnLeft').dot && C.find('through').dot && !C.find('mergeLeft').dot && !C.find('wrongWay').dot);
  const plain = C.geometry({ type: 'turnLeft' }), dotted = C.geometry({ type: 'turnLeft', dot: true });
  assert.equal(dotted.parts.length, plain.parts.length + 1);
  // The roundabout approach arrow from sheet 1, rebuilt: the same size.
  const source = globalThis.StripeMaker.markingSymbols.roundaboutLeft;
  near(dotted.length, source.length, 0.02, 'length with the dot');
  const dot = C.bounds([dotted.parts.at(-1)]), arrow = C.bounds(dotted.parts.slice(0, -1));
  assert(dot.x1 < arrow.x1, 'dot left of the stem');
  // Right turns keep the dot on the left (the central island's side).
  const right = C.geometry({ type: 'turnRight', dot: true }), rdot = C.bounds([right.parts.at(-1)]);
  assert(rdot.x0 < C.bounds(right.parts.slice(0, -1)).x0 + 1);
});

test('CFX toll route shield (CFX SPM sheet 47)', () => {
  const { width, length } = size({ type: 'cfxToll', route: '429' });
  near(width, 8, 1e-6, 'width'); near(length, 20, 1e-6, 'length');
  const parts = C.geometry({ type: 'cfxToll', route: '429' }).parts;
  const florida = parts.find(p => p.strokeColor);
  assert(florida && florida.fill === 'none', 'orange Florida outline');
  near(florida.stroke, 4 * IN, 1e-9, 'Florida outline width');
  // Numerals: 6'-3" tall, no wider than 48".
  // Letters and numerals: the black parts that aren't the border or the bar.
  const glyphs = parts.filter(p => p.fill === '#000000' && C.bounds([p]).x1 - C.bounds([p]).x0 < 2);
  const numerals = C.bounds(glyphs.filter(p => C.bounds([p]).y0 < 15));
  assert(numerals.y1 - numerals.y0 <= 75 * IN + 1e-6 && numerals.x1 - numerals.x0 <= 48 * IN + 1e-6, 'numerals fit');
  // TOLL fits its 33" x 37.5" box in the yellow panel.
  const toll = C.bounds(glyphs.filter(p => C.bounds([p]).y0 > 15));
  assert(toll.x1 - toll.x0 <= 33 * IN + 1e-6 && toll.y1 - toll.y0 <= 37.5 * IN + 1e-6, 'TOLL size');
  assert(toll.y0 > 15.5 && toll.y1 < 19.5, 'TOLL in the yellow panel');
});

test('CFX colored yield symbol (CFX SPM sheet 48)', () => {
  const { width, length, b } = size({ type: 'cfxYield' });
  near(width, 6, 1e-3, 'width'); near(length, 13, 1e-3, 'length');
  const parts = C.geometry({ type: 'cfxYield' }).parts;
  assert(parts.some(p => p.fill === '#bf311a') && parts.some(p => p.fill === '#ffffff'), 'red and white');
  // The point is nearest approaching traffic.
  const near0 = parts[0].rings[0].filter(([, y]) => y < 0.5);
  assert(near0.every(([x]) => Math.abs(x) < 0.5) && b.y0 === 0, 'point toward traffic');
});

test('CFX option lane arrow (CFX SPM sheet 46)', () => {
  const right = size({ type: 'cfxOptionRight' }), left = size({ type: 'cfxOptionLeft' });
  near(right.length, 105, 1e-6, 'length');
  near(right.b.x1, 8, 1e-6, 'ramp branch to the right'); near(left.b.x0, -8, 1e-6, 'mirrored to the left');
  const parts = C.geometry({ type: 'cfxOptionRight' }).parts;
  near(C.bounds([parts[0]]).x1 - C.bounds([parts[0]]).x0, 8 * IN, 1e-9, '8" line');
  near(C.bounds([parts[0]]).y1, 15, 1e-9, "15' to the point of diverge");
  const headA = C.bounds([parts[2]]);
  near(headA.x1 - headA.x0, 3.5, 1e-9, 'head A width'); near(headA.y1 - headA.y0, 25, 1e-9, 'head A length');
});

test('bicycle markings (FDOT Standard Plans 711-002 sheet 1)', () => {
  const bicyclist = size({ type: 'bicyclist' }), arrow = size({ type: 'bikeArrow' }), sharrow = size({ type: 'sharrow' });
  near(bicyclist.length, 6, 0.02, 'bicyclist 6\'-0"'); near(bicyclist.width, 40 * IN, 0.05, 'bicyclist 3\'-4"');
  near(arrow.length, 6, 0.01, 'arrow 6\'-0"'); near(arrow.width, 2, 0.01, 'arrow 2\'-0"');
  near(sharrow.length, 9 + 4 * IN, 0.02, 'sharrow 9\'-4"'); near(sharrow.width, 40 * IN, 0.05, 'sharrow 3\'-4"');
  // Sheet 2: the symbol, 6', then the arrow.
  near(size({ type: 'bikeLane' }).length, 18, 0.05, 'symbol + 6\' + arrow');
  // 711-001 sheet 2: one yield triangle in a bike lane.
  const g = C.geometry({ type: 'yieldLine' }, [{ left: -6, right: 6 }, { left: 6, right: 11, bike: true }]);
  assert.equal(g.parts.length, 6);
});

test('colored pavement preserves the common 2-4 phase across clipped segments',()=>{
 assert.deepEqual(C.stretches('dotted',12,1),[[0,1],[5,7],[11,12]]);
 const a=C.stretches('dotted',7,1),b=C.stretches('dotted',5,8).map(([x,y])=>[x+7,y+7]);
 assert.deepEqual([...a,...b],C.stretches('dotted',12,1));
});

// White paint and optional black contrast are separate dimensions.
test('emphasis bar is 24 inches, with 4-inch contrast on each side',()=>{
 const g=C.crosswalk({type:'crosswalkSpecial',width:10,contrast:true},{x:0,y:0},{x:20,y:0},[{x:10,y:0,t:{x:0,y:1},width:C.CROSSWALK.bar}]);
 const white=g.parts.filter(p=>p.fill==='#ffffff').at(-1);
 const black=g.parts.filter(p=>p.fill==='#000000').at(-1);
 const span=part=>Math.max(...part.rings[0].map(p=>p[0]))-Math.min(...part.rings[0].map(p=>p[0]));
 near(span(white)*12,24,1e-9,'white width');
 near(span(black)*12,32,1e-9,'white plus black surround');
});

test('forced crosswalk bars remain visible without usable lane directions',()=>{
 const a={x:0,y:0},b={x:24,y:18},m={type:'crosswalk',enhanced:true,width:10};
 const unusable=[{x:12,y:9,t:{x:.8,y:.6}}];
 assert.equal(C.crosswalk(m,a,b).parts.length,2);
 assert.equal(C.crosswalk(m,a,b,unusable).parts.length,2,'parallel traffic cannot supply automatic bars');
 const forced={...m,barDirection:'perpendicular',contrast:true},g=C.crosswalk(forced,a,b,unusable);
 assert.deepEqual(g,C.crosswalk(forced,a,b),'override ignores unavailable or unsuitable tracks');
 const bars=g.parts.filter(p=>p.fill==='#ffffff').slice(2);
 assert.ok(bars.length>=5);
 for(const part of bars) {
  const [p,q]=part.rings[0],d=[q[0]-p[0],q[1]-p[1]];
  near(d[0]*.8+d[1]*.6,0,1e-9,'bars all perpendicular to the crossing');
 }
 const middle=bars[Math.floor(bars.length/2)],stations=middle.rings[0].map(([x,y])=>x*.8+y*.6);
 near(Math.max(...stations)-Math.min(...stations),2,1e-9,'full bar width');
 assert.deepEqual(C.crosswalk({...m,barDirection:'perpendicular',enhanced:false},a,b),C.crosswalk({...m,enhanced:false},a,b),'standard crossings remain two lines');
 assert.deepEqual(C.crosswalk({...m,barDirection:'perpendicular',forceBars:false},a,b),C.crosswalk(m,a,b),'turning force off restores automatic bars');
});

test('forced bars rotate through every angle, remain visible, and retain their true width',()=>{
 const a={x:0,y:0},b={x:24,y:0},m={type:'crosswalk',enhanced:true,width:10};
 for(const angle of [-90,-89,-45,0,30,89,90]) {
  const rad=angle*Math.PI/180,t={x:-Math.sin(rad),y:Math.cos(rad)},p={x:-t.y,y:t.x};
  const bars=C.crosswalk({...m,forceBars:true,barAngle:angle},a,b).parts.slice(2);
  assert(bars.length>0,`visible at ${angle} degrees`);
  assert(bars.every(part=>area(part.rings[0])>0));
  assert(bars.every(part=>part.rings[0].every(([x,y])=>Number.isFinite(x)&&Number.isFinite(y)&&x>=-1e-9&&x<=24+1e-9&&Math.abs(y)<=5+1e-9)));
  assert(bars.some(part=>part.rings[0].some((a,i,ring)=>{const b=ring[(i+1)%ring.length],dx=b[0]-a[0],dy=b[1]-a[1];return Math.hypot(dx,dy)>1&&Math.abs(dx*t.y-dy*t.x)<1e-9;})),`bar edges follow ${angle} degrees`);
  const widths=bars.map(part=>{const n=part.rings[0].map(([x,y])=>x*p.x+y*p.y);return Math.max(...n)-Math.min(...n);});
  near(Math.max(...widths),2,1e-9,'24-inch width measured across the rotated bar');
 }
 const traffic=[{x:12,y:0,t:{x:.6,y:.8}}];
 assert.deepEqual(C.crosswalk({...m,forceBars:false,barAngle:40},a,b,traffic),C.crosswalk(m,a,b,traffic),'unchecked stays lane-following');
});

test('forced crosswalk bars and contrast stay inside skewed curb ends',()=>{
 const a={x:0,y:0,t:{x:1,y:1}},b={x:24,y:0,t:{x:1,y:1}};
 for(const barAngle of [-90,-45,0,30,90]) {
 const parts=C.crosswalk({type:'crosswalkSpecial',forceBars:true,barAngle,width:10,contrast:true},a,b).parts;
 for(const color of ['#ffffff','#000000'])for(const part of parts.filter(p=>p.fill===color).slice(2))for(const [x,y]of part.rings[0]) {
  assert.ok(x>=y-1e-9&&x<=24+y+1e-9,'bars stop at both skewed curbs');
  assert.ok(Math.abs(y)<=5+1e-9,'bars meet transverse lines');
 }
 }
});

test('all traffic-calming and area variants produce finite vector paint', () => {
  for (const [type, variants] of Object.entries(C.VARIANTS)) for (const [variant] of variants) {
    const g = C.build({type, variant});
    assert.ok(g.parts.length && g.length > 0, `${type}/${variant}`);
    assert.ok(g.parts.flatMap(p=>p.rings.flat()).every(p=>p.every(Number.isFinite)));
  }
});

test('Do Not Block A–D retain outlines, messages and six-inch hatching', () => {
  const lanes = [{left:-12,right:0},{left:0,right:12}];
  const a = C.geometry({type:'doNotBlock',variant:'outline'},lanes);
  assert.equal(a.parts.length,1); assert.equal(a.parts[0].rings.length,2);
  assert.equal(C.bounds(a.parts).x1-C.bounds(a.parts).x0,24);
  const inner=C.bounds([{rings:[a.parts[0].rings[1]]}]); assert.equal(inner.x0,-11);
  for(const variant of ['outlineWords','crosshatch','cross','words']) {
    const g=C.geometry({type:'doNotBlock',variant},lanes);
    assert.ok(g.parts.length>1); assert.equal(g.parts[0].rings[0].length===4 && g.parts[0].rings.length===2,variant!=='words');
  }
  for(const message of ['doNotBlock','keepClear']) for(const extent of [10,40,120]) for(const variant of ['outlineWords','words']) {
    const g=C.geometry({type:'doNotBlock',variant,message,extent});
    assert.equal(g.length,extent);
    const ink=C.bounds(variant==='words'?g.parts:g.parts.slice(1));
    near(ink.y0,variant==='words'?0:1,1e-8,'message begins at the box interior');
    near(ink.y1,extent-(variant==='words'?0:1),1e-8,'message fills the box length');
  }
});

test('speed reduction ticks keep the specified dimensions and decrease spacing', () => {
  const g=C.geometry({type:'speedReduction',count:12,extent:150});
  const stations=g.parts.map(p=>p.unit);
  for(const p of g.parts) for(const r of p.rings) {
    const b=C.bounds([{rings:[r]}]); near(b.x1-b.x0,1.5,1e-8,'18 inches into lane'); near(b.y1-b.y0,1,1e-8,'12 inches wide');
  }
  const gaps=stations.slice(1).map((p,i)=>p-stations[i]);
  for(let i=1;i<gaps.length;i++) assert.ok(gaps[i]<gaps[i-1]);
  assert.equal(g.parts.length,12); near(C.bounds(g.parts).y1,150,1e-8,'series length');
});

test('humps and advance warning bars follow the dimensioned options', () => {
  const a=C.geometry({type:'speedHump',variant:'humpA'}),b=C.geometry({type:'speedHump',variant:'humpB'}),c=C.geometry({type:'speedHump',variant:'humpC'});
  assert.equal(a.length,12); assert.equal(a.parts.length,2); assert.equal(b.parts.length,4);
  assert.equal(C.bounds(a.parts).x1-C.bounds(a.parts).x0,6);
  assert.equal(C.bounds(a.parts).y1,6,'A marks the approach half only');
  assert.equal(C.bounds(b.parts).y1,12,'B marks both halves');
  const outer=a.parts[0].rings[0],inner=a.parts[1].rings[0];
  assert.equal(inner.length,3,'the inner triangle from Figure 3B-26 is present');
  near((outer[1][1]-outer[4][1])/Math.sqrt(5),1,1e-8,'12-inch diagonal band');
  near((outer[4][1]-inner[1][1])/Math.sqrt(5),1,1e-8,'12-inch clear diagonal gap');
  near(C.bounds(c.parts).x1-C.bounds(c.parts).x0,9.5,1e-8,'option C width');
  assert.equal(c.parts.length,3);
  near(C.bounds([c.parts[2]]).x1-C.bounds([c.parts[2]]).x0,10.4/12,1e-8,'option C terminal triangle');
  for(const variant of ['tableA','tableB']) {
    const table=C.geometry({type:'speedHump',variant,tableWidth:14});
    assert.equal(table.length,26);
    assert.equal(table.parts.length,variant==='tableA'?2:4);
    for(const part of table.parts) {
      const box=C.bounds([part]);
      assert.ok(box.y1<=6 || box.y0>=20,'no paint in the table center');
    }
  }
  const g=C.geometry({type:'speedHump',variant:'advance'});
  assert.equal(g.parts.length,8);
  g.parts.forEach((p,i)=>{const b=C.bounds([p]);assert.equal(b.x1-b.x0,i+1);assert.equal(b.y1-b.y0,1);assert.equal(g.length-p.unit,100-C.HUMP.advance[i]);});
  assert.equal(C.geometry({type:'speedHump',variant:'crosswalkB',tableWidth:14}).length,28);
  assert.deepEqual(C.VARIANTS.speedHump.map(([id])=>id),['humpA','humpB','humpC','tableA','tableB','advance']);
});

test('aesthetic treatments fill the crossing to the transverse lines on skewed ends', () => {
  for(const [variant] of C.VARIANTS.crosswalkAesthetic) {
    const a={x:0,y:0,t:{x:0.2,y:1}},b={x:30,y:0,t:{x:-0.15,y:1}};
    const g=C.crosswalk({type:'crosswalkAesthetic',variant,width:10},a,b);
    const white=g.parts.filter(p=>p.fill==='#ffffff'),surface=g.parts.filter(p=>p.fill!=='#ffffff');
    assert.equal(white.length,2);
    for(const p of surface.flatMap(p=>p.rings.flat())) {
      assert.ok(Math.abs(p[1])<=5+1e-8);
      assert.ok(p[0]>=0.2*p[1]-1e-8 && p[0]<=30-0.15*p[1]+1e-8,'texture stays inside skewed ends');
    }
  }
});


test('crosswalk treatment toggles preserve white markings and accept custom colors', () => {
  assert.ok(!C.catalog.some(m => m.id === 'crosswalkAesthetic'));
  const a={x:0,y:0},b={x:30,y:0},bars=[{x:15,y:0,t:{x:0,y:1}}];
  for(const type of ['crosswalk','crosswalkSpecial']) {
    const base={type,width:10,variant:'solid',tone:'custom',aestheticColor:'#346b85'};
    const plain=C.crosswalk(base,a,b,bars),painted=C.crosswalk({...base,aesthetic:true},a,b,bars);
    assert.deepEqual(painted.parts.filter(p=>p.fill==='#ffffff'),plain.parts);
    assert.equal(painted.parts[0].fill,'#346b85');
    assert.equal(C.crosswalk({...base,aesthetic:true,aestheticColor:'bad'},a,b).parts[0].fill,C.AESTHETIC.colors.brick);
  }
  assert.deepEqual(C.crosswalk({type:'crosswalkAesthetic',variant:'stone',tone:'tan'},a,b),
    C.crosswalk({type:'crosswalk',aesthetic:true,variant:'stone',tone:'tan'},a,b));
});

test('yellow crosswalks recolor all stripes while preserving geometry, contrast and treatment', () => {
  const a = { x: 0, y: 0 }, b = { x: 40, y: 0 };
  const bars = [{ x: 20, y: 0, t: { x: 0, y: 1 } }];
  for (const options of [{}, { enhanced: true }, { enhanced: true, forceBars: true, barAngle: 30 },
    { type: 'crosswalkSpecial' }, { aesthetic: true, variant: 'solid', tone: 'custom', aestheticColor: '#346b85' }]) {
    const marking = { type: 'crosswalk', contrast: true, ...options };
    const white = C.crosswalk(marking, a, b, bars);
    const yellow = C.crosswalk({ ...marking, crosswalkColor: 'yellow' }, a, b, bars);
    assert(white.parts.some(p => p.fill === '#ffffff'));
    assert.deepEqual(yellow, { ...white, parts: white.parts.map(p => ({ ...p, fill: p.fill === '#ffffff' ? '#ffc72c' : p.fill })) });
    assert.deepEqual(C.crosswalk({ ...marking, crosswalkColor: 'invalid' }, a, b, bars), white);
  }
});

test('crosswalk transverse lines can be hidden without changing emphasis paint', () => {
 const a={x:0,y:0},b={x:36,y:0},bars=[{x:18,y:0,t:{x:0,y:1}}];
 for(const contrast of [false,true]) {
  const m={type:'crosswalk',enhanced:true,contrast};
  const g=C.crosswalk(m,a,b,bars),hidden=C.crosswalk({...m,hideTransverse:true},a,b,bars);
  assert.equal(hidden.parts.length,contrast?2:1);
  assert.deepEqual(hidden.parts.filter(p=>!p.contrast),g.parts.filter(p=>!p.contrast).slice(2));
 }
 assert.equal(C.crosswalk({type:'crosswalk',hideTransverse:true},a,b).parts.length,0);
});

test('even crosswalk bars use adjustable center spacing and retain old defaults', () => {
 const a={x:0,y:0},b={x:36,y:0},m={type:'crosswalk',enhanced:true};
 assert.deepEqual(C.crosswalk(m,a,b),C.crosswalk({...m,hideTransverse:false,evenBars:false,barStyle:'single'},a,b));
 const centers=spacing=>C.crosswalk({...m,hideTransverse:true,evenBars:true,barSpacing:spacing},a,b).parts
  .map(p=>p.rings[0]).filter(r=>Math.max(...r.map(p=>p[0]))-Math.min(...r.map(p=>p[0]))>1.99)
  .map(r=>r.reduce((s,p)=>s+p[0],0)/r.length).sort((a,b)=>a-b);
 for(const spacing of [2.5,3,4,6,8,12]) {const c=centers(spacing);assert(c.length>1);for(let i=1;i<c.length;i++)near(c[i]-c[i-1],spacing,1e-9);}
});

test('paired crosswalk bars divide the original footprint into painted-clear-painted thirds', () => {
 const a={x:0,y:0},b={x:36,y:0},bar={x:18,y:0,t:{x:0,y:1}};
 const m={type:'crosswalk',enhanced:true,hideTransverse:true,barStyle:'pair'};
 for(const width of [2,3]) {
  const parts=C.crosswalk(m,a,b,[{...bar,width}]).parts;
  assert.equal(parts.length,2);
  const bounds=parts.map(p=>{const xs=p.rings[0].map(p=>p[0]);return [Math.min(...xs),Math.max(...xs)];}).sort((a,b)=>a[0]-b[0]);
  bounds.forEach(([a,b])=>near(b-a,width/3,1e-9));
  near(bounds[1][0]-bounds[0][1],width/3,1e-9);
  near(bounds[0][0],18-width/2,1e-9);near(bounds[1][1],18+width/2,1e-9);
 }
 for(const angle of [-90,-45,0,45,90]) {
  const g=C.crosswalk({...m,evenBars:true,barSpacing:3,barAngle:angle,contrast:true},a,b);
  assert(g.parts.length>0);assert(g.parts.every(p=>p.rings.flat().flat().every(Number.isFinite)));
 }
 const even=C.crosswalk({...m,evenBars:true,barSpacing:3},a,b).parts;
 for(const part of even) {
  const xs=part.rings[0].map(p=>p[0]);
  near(Math.max(...xs)-Math.min(...xs),2/3,1e-9,'each evenly spaced pair uses eight-inch bars');
 }
});

test('fish-hook arrows (Ohio TC-71.10) and the U-turn and left turn arrow (Caltrans 3B-24(CA) Type IX)', () => {
  const lane = [{ left: -6, right: 6 }];
  // Ohio's overall-dimension table (right alone is drawn 6.07 ft wide; the
  // table's 7.0 matches its through + right row).
  const sizes = { turnLeft: [14.67, 6.5], through: [20.67, 3.83], turnRight: [8.0, 6.07], throughLeft: [20.67, 6.5],
    leftRight: [14.67, 9.67], throughRight: [20.67, 7.0], throughLeftRight: [20.67, 9.67] };
  for (const [type, [length, width]] of Object.entries(sizes)) {
    assert(C.find(type).fishhook, type);
    const g = C.geometry({ type, fishhook: true }, lane), b = C.bounds(g.parts);
    near(b.y1 - b.y0, length, 0.06, `${type} length`);
    near(b.x1 - b.x0, width, 0.06, `${type} width`);
    assert(b.x0 >= -5.5 && b.x1 <= 5.5, `${type} stays within the lane`);
    const dotted = C.geometry({ type, fishhook: true, dot: true }, lane);
    const oval = C.bounds([dotted.parts.at(-1)]);
    near(oval.x1 - oval.x0, 2.33, 0.03, `${type} dot width`); near(oval.y1 - oval.y0, 3.33, 0.03, `${type} dot height`);
  }
  for (const type of ['uTurn', 'uTurnLeft', 'mergeLeft']) assert(!C.find(type).fishhook, type);
  const t6 = C.geometry({ type: 'uTurnLeft' }, lane), b = C.bounds(t6.parts);
  near(b.y1 - b.y0, 19.06, 0.05, 'Type IX length'); near(b.x1 - b.x0, 7.74, 0.05, 'Type IX width');
});

test('words and arrows shrink on lanes narrower than 12 ft, never grow', () => {
  const lane = w => [{ left: -w / 2, right: w / 2 }];
  const dims = (marking, w) => { const g = C.geometry(marking, lane(w)), b = C.bounds(g.parts); return { width: b.x1 - b.x0, length: g.length, g }; };
  for (const marking of [{ type: 'word', text: 'LEFT\nONLY', gap: 40 }, { type: 'turnLeft' }, { type: 'throughRight' }, { type: 'twoWayLeft' }, { type: 'through', fishhook: true }]) {
    const full = dims(marking, 12);
    for (const w of [14, 20]) {
      const wide = dims(marking, w);
      near(wide.width, full.width, 1e-9, `${marking.type} unchanged at ${w} ft`); near(wide.length, full.length, 1e-9, `${marking.type} length at ${w} ft`);
    }
    for (const w of [9, 6, 3]) {
      const small = dims(marking, w);
      near(small.width, full.width * w / 12, 1e-9, `${marking.type} width at ${w} ft`);
      near(small.length, full.length * w / 12, 1e-9, `${marking.type} length at ${w} ft`);
    }
  }
  // Message lines keep their pivots in step with the letters.
  const units = dims({ type: 'word', text: 'LEFT\nONLY', gap: 40 }, 6).g.parts.map(p => p.unit);
  near(Math.max(...units), (8 + 40 + 4) / 2, 1e-9, 'second line pivot');
  // A composed arrow already fitted to its lane isn't shrunk twice.
  const lr = dims({ type: 'leftRight' }, 9), lrFull = dims({ type: 'leftRight' }, 12);
  assert(lr.width <= 9 && lr.width >= Math.min(lrFull.width * 9 / 12, 8) - 1e-9, `left-right arrow ${lr.width}`);
  // Other symbols keep their size.
  near(dims({ type: 'diamond' }, 6).length, dims({ type: 'diamond' }, 12).length, 1e-9, 'diamond unchanged');
});

test('contrast width and alternative black-white-black contrast', () => {
  const stroke = m => C.build(m).parts.find(p => p.contrast).stroke;
  assert.equal(stroke({ type: 'through', contrast: 'border', contrastWidth: 3 }), 6 * IN, 'own width: 3" each side');
  assert.equal(stroke({ type: 'through', contrast: 'alternative' }), 3 * IN, 'alternative: 1.5" each side');
  assert.equal(C.build({ type: 'through', contrast: 'alternative' }).parts.find(p => p.contrast).join, 'miter', 'square corners');
  assert.equal(C.build({ type: 'through', contrast: 'border' }).parts.find(p => p.contrast).join, undefined, 'border keeps round corners');
  assert.equal(stroke({ type: 'through', contrast: 'alternative', contrastWidth: 2 }), 4 * IN);
  assert.equal(stroke({ type: 'through', contrast: 'border', contrastWidth: 99 }), 2 * C.CONTRAST_WIDTH.max * IN, 'clamped');
  // Block margin follows the width.
  const plain = C.build({ type: 'through' }), wide = C.build({ type: 'through', contrast: 'block', contrastWidth: 4 });
  const pb = C.bounds(plain.parts), bb = C.bounds(wide.parts.filter(p => p.contrast));
  near(pb.x0 - bb.x0, 4 * IN, 1e-9, 'block margin');
  // Stop lines: black on both long sides at the width (default 4", alternative 1.5").
  const lane = [{ left: -6, right: 6 }];
  const sides = m => { const g = C.build(m, lane), w = C.bounds(g.parts.filter(p => !p.contrast)), b = C.bounds(g.parts.filter(p => p.contrast)); return [w.y0 - b.y0, b.x0 - w.x0]; };
  near(sides({ type: 'stopLine', contrast: 'border' })[0], 4 * IN, 1e-9, 'stop line default');
  near(sides({ type: 'stopLine', contrast: 'alternative' })[0], 1.5 * IN, 1e-9, 'stop line alternative');
  near(sides({ type: 'stopLine', contrast: 'border', contrastWidth: 6 })[0], 6 * IN, 1e-9, 'stop line own width');
  near(sides({ type: 'stopLine', contrast: 'alternative' })[1], 0, 1e-9, 'no black past the ends');
  // Alternative yield triangles are outlined rather than blocked.
  const yields = C.build({ type: 'yieldLine', contrast: 'alternative' }, lane).parts.filter(p => p.contrast);
  assert(yields.every(p => p.stroke === 3 * IN));
  // Crosswalk bars and lines take the width too.
  const walk = w => { const g = C.crosswalk({ type: 'crosswalkSpecial', contrast: 'border', contrastWidth: w, width: 10 }, { x: 0, y: 0 }, { x: 0, y: 12 }); return C.bounds(g.parts.filter(p => p.contrast)); };
  assert(walk(1).x1 - walk(1).x0 < walk(6).x1 - walk(6).x0);
});
