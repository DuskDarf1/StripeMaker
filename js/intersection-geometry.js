/* Intersection geometry is in feet relative to the object's sheet-pixel origin.
   These are editable layout defaults, not pavement-marking standards. No paint
   is generated here. Road attachment dimensions come from the road renderer. */
(() => {
  const id = () => globalThis.crypto.randomUUID();
  const add = (a, b) => ({ x: a.x + b.x, y: a.y + b.y });
  const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y });
  const mul = (a, k) => ({ x: a.x * k, y: a.y * k });
  const dot = (a, b) => a.x * b.x + a.y * b.y;
  const cross = (a, b) => a.x * b.y - a.y * b.x;
  const length = (a) => Math.hypot(a.x, a.y);
  const unit = (a) => mul(a, 1 / (length(a) || 1));
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const degrees = (a) => ((a % 360) + 360) % 360;
  const axes = (a) => {
    const t = (a.angle * Math.PI) / 180;
    return { u: { x: Math.cos(t), y: Math.sin(t) }, n: { x: -Math.sin(t), y: Math.cos(t) } };
  };
  // Two-way approaches keep the same centerline spacing as two-way roads: two
  // 6" double yellow lines with a 4" gap, dimensioned to the centerline of the
  // markings (FDOT Standard Plans Index 711-001, "Double Solid Lines"), so a
  // road's lanes line up with an approach's lanes. A median adds to it.
  const DOUBLE_YELLOW_FEET = (6 + 4) / 12;
  const gap = (a) => (a.incoming && a.outgoing ? (a.gap ?? (a.median ?? 0) + DOUBLE_YELLOW_FEET) : 0);
  const width = (a, incoming, index) => a.laneDetails?.[(incoming ? a.inLanes : a.outLanes)?.[index]]?.width ?? (incoming ? a.width : (a.outWidth ?? a.width));
  const widthsBefore = (a,incoming,count) => Array.from({length:count},(_,i)=>width(a,incoming,i)).reduce((sum,w)=>sum+w,0);
  const local = (a, d, along = 0) => {
    const {p,n}=approachFrame(a,along,d);
    return add(p,mul(n,d));
  };
  // The approach anchor is the divider/left edge. Curve the physical middle
  // of the whole opening, so a one-way approach does not pivot around its edge.
  const centerOffset=a=>(side(a,true)+side(a,false))/2;
  const approachCenter=a=>add(a,mul(axes(a).n,centerOffset(a)));
  const baseApproach=a=>{
    if(!a.approachCurve)return a.sideCurves?{...a,sideCurves:null}:a;
    const axis=a.approachCurve.axis,n=axes({angle:axis}).n;
    return {...a,...sub(approachCenter(a),mul(n,centerOffset(a))),angle:axis,approachCurve:null,sideCurves:null};
  };
  function conflictHub(item) {
    const approaches=item.approaches.map(baseApproach),centers=approaches.map(approachCenter),hits=[];
    const widths=approaches.map(a=>Math.abs(side(a,false)-side(a,true))),pad=Math.max(1,...widths);
    const x0=Math.min(...centers.map(p=>p.x))-pad,x1=Math.max(...centers.map(p=>p.x))+pad;
    const y0=Math.min(...centers.map(p=>p.y))-pad,y1=Math.max(...centers.map(p=>p.y))+pad;
    for(let i=0;i<approaches.length;i++)for(let j=i+1;j<approaches.length;j++) {
      const u=mul(axes(approaches[i]).u,-1),v=mul(axes(approaches[j]).u,-1),den=cross(u,v);
      // Nearly parallel continuations do not locate a conflict; their remote
      // line intersection would pull a skewed merge away from the actual junction.
      if(Math.abs(den)<.02)continue;
      const d=sub(centers[j],centers[i]),s=cross(d,v)/den,t=cross(d,u)/den;
      if(s<0||t<0)continue;
      const p=add(centers[i],mul(u,s));
      if(p.x>=x0&&p.x<=x1&&p.y>=y0&&p.y<=y1)hits.push(p);
    }
    const points=hits.length?hits:centers;
    return mul(points.reduce(add,{x:0,y:0}),1/points.length);
  }
  function approachCurveConfig(item,a) {
    const base=baseApproach(a),center=approachCenter(a),end=conflictHub(item);
    let endAngle=base.angle;
    if(base.incoming&&!base.outgoing) {
      const targetIds=new Set((item.movements??[]).filter(m=>m.from===a.id).map(m=>m.to));
      const candidates=item.approaches.filter(b=>b.id!==a.id&&b.outgoing&&(!targetIds.size||targetIds.has(b.id)));
      if(candidates.length===1)endAngle=degrees(baseApproach(candidates[0]).angle+180);
    }
    return {axis:a.approachCurve?.axis??a.angle,end,endAngle,span:Math.max(.1,length(sub(center,end)))};
  }
  function curveControls(a) {
    const curve=a.approachCurve,mouth=approachCenter(a),u=axes(a).u,inner=axes({angle:curve.endAngle??curve.axis}).u;
    return [mouth,sub(mouth,mul(u,curve.pull)),add(curve.end,mul(inner,curve.span/3)),curve.end];
  }
  function baseFrame(a,along=0) {
    const mouth=axes(a),curve=a.approachCurve;
    if(!curve||along>=0)return {p:add(a,mul(mouth.u,along)),...mouth};
    const inner=axes({angle:curve.endAngle??curve.axis}),span=curve.span,c=centerOffset(a);
    if(along<=-span)return {p:sub(add(curve.end,mul(inner.u,along+span)),mul(inner.n,c)),...inner};
    const t=-along/span,z=1-t,points=curveControls(a),center=sample(points,t);
    const derivative=add(add(mul(sub(points[1],points[0]),3*z*z),mul(sub(points[2],points[1]),6*z*t)),mul(sub(points[3],points[2]),3*t*t));
    const u=mul(unit(derivative),-1),n={x:-u.y,y:u.x};
    return {p:sub(center,mul(n,c)),u,n};
  }
  // Each direction of a two-way approach can carry its own curve, with one
  // handle that works like the whole approach's: a.sideCurves = { span,
  // incoming?: edit, outgoing?: edit }, edit = { turn, pull } (degrees from
  // the approach angle, feet). The direction's mouth turns about the middle of
  // its own carriageway to that tangent, and the handle's pull sets the first
  // control point. The rest of the curve follows the shared centerline (the
  // whole-approach approachCurve, or the straight approach) offset to that
  // middle, plus the cubic Bernstein displacement of that control point, so
  // the inner end stays put and an unedited direction is exactly as before.
  // The span (mouth to conflict area) is kept current by normalize(). Editing
  // geometry, not a prescribed alignment.
  const twoWay=a=>a.incoming>0&&a.outgoing>0;
  const curveSpan=a=>a.approachCurve?.span??a.sideCurves?.span??0;
  const sideCurved=a=>Boolean(twoWay(a)&&a.sideCurves&&(a.sideCurves.incoming||a.sideCurves.outgoing)&&a.sideCurves.span>0);
  const isCurved=a=>Boolean(a.approachCurve||sideCurved(a));
  const sideEdit=(a,incoming)=>sideCurved(a)?a.sideCurves[incoming?'incoming':'outgoing']:null;
  // The mouth tangent of one direction (where its road attaches).
  const sideAngle=(a,incoming)=>degrees(a.angle+(sideEdit(a,incoming)?.turn??0));
  // Middle of one direction's carriageway, as an offset from the anchor.
  const carriageCenter=(a,incoming)=>(incoming?-gap(a)/2+side(a,true):gap(a)/2+side(a,false))/2;
  function baseCenter(a,t) {
    if(a.approachCurve) {
      const points=curveControls(a),z=1-t;
      const derivative=add(add(mul(sub(points[1],points[0]),3*z*z),mul(sub(points[2],points[1]),6*z*t)),mul(sub(points[3],points[2]),3*t*t));
      const u=mul(unit(derivative),-1);
      return {p:sample(points,t),u,n:{x:-u.y,y:u.x}};
    }
    const {u,n}=axes(a);
    return {p:sub(approachCenter(a),mul(u,t*a.sideCurves.span)),u,n};
  }
  const offsetCenter=(a,incoming,t)=>{const base=baseCenter(a,t);return add(base.p,mul(base.n,carriageCenter(a,incoming)-centerOffset(a)));};
  // The unedited first control vector of a direction's curve: a third of its
  // derivative at the mouth, as a cubic's would be.
  const defaultControl=(a,incoming)=>mul(sub(offsetCenter(a,incoming,1e-4),offsetCenter(a,incoming,0)),1/3e-4);
  function sideCenter(a,incoming,t) {
    let p=offsetCenter(a,incoming,t);
    const edit=sideEdit(a,incoming);
    if(edit) {
      const z=1-t,u=axes({angle:sideAngle(a,incoming)}).u;
      const shift=sub(mul(u,-(edit.pull??0)),defaultControl(a,incoming));
      p=add(p,mul(shift,3*z*z*t));
    }
    return p;
  }
  function sideFrame(a,incoming,along) {
    const span=curveSpan(a),c=carriageCenter(a,incoming);
    if(along>=0) {
      const {u,n}=axes({angle:sideAngle(a,incoming)});
      return {p:sub(add(sideCenter(a,incoming,0),mul(u,along)),mul(n,c)),u,n};
    }
    const t=clamp(-along/span,0,1),h=1e-4,p=sideCenter(a,incoming,t);
    const u=unit(sub(sideCenter(a,incoming,Math.max(0,t-h)),sideCenter(a,incoming,Math.min(1,t+h)))),n={x:-u.y,y:u.x};
    const point=-along>span?add(p,mul(u,along+span)):p;
    return {p:sub(point,mul(n,c)),u,n};
  }
  // `d` (the offset across the approach) picks the direction's own curve.
  // Inside the gap between them (the double yellow or median) the two
  // curves blend, so the median and its nose stay in one piece.
  function approachFrame(a,along=0,d) {
    if(d==null||!sideCurved(a))return baseFrame(a,along);
    const pick=incoming=>sideEdit(a,incoming)?sideFrame(a,incoming,along):baseFrame(a,along);
    const g=gap(a)/2;
    if(d<=-g||g<1e-9&&d<0)return pick(true);
    if(d>=g||g<1e-9)return pick(false);
    // Within a foot of either edge (the edge line and the surface's 8-inch
    // padding inside it) the frame stays rigid to that direction's own curve;
    // a smoothstep across the rest of the gap does all the stretching, so the
    // padding is even on both sides however far the directions spread.
    const rigid=Math.min(1,g/4),f=clamp((d+g-rigid)/(2*(g-rigid)),0,1),w=f*f*(3-2*f),fi=pick(true),fo=pick(false);
    const point=add(mul(add(fi.p,mul(fi.n,d)),1-w),mul(add(fo.p,mul(fo.n,d)),w));
    const u=unit(add(mul(fi.u,1-w),mul(fo.u,w))),n={x:-u.y,y:u.x};
    return {p:sub(point,mul(n,d)),u,n};
  }
  function approachLine(a,d,from=0,to=-curveSpan(a)) {
    const count=isCurved(a)?Math.min(256,Math.max(16,Math.ceil(Math.abs(to-from)/2))):1;
    return Array.from({length:count+1},(_,i)=>{
      const along=from+(to-from)*i/count,frame=approachFrame(a,along,d);
      return {...add(frame.p,mul(frame.n,d)),tangent:mul(frame.u,to>=from?1:-1)};
    });
  }
  function localLine(a,coordinates) {
    if(!isCurved(a))return coordinates.map(([d,along=0])=>local(a,d,along));
    const out=[];
    for(let i=0;i<coordinates.length;i++) {
      const p=coordinates[Math.max(0,i-1)],q=coordinates[i];
      const count=i?Math.min(128,Math.max(1,Math.ceil(Math.hypot(q[0]-p[0],(q[1]??0)-(p[1]??0))/2))):1;
      for(let j=i?1:0;j<=count;j++) {
        if(!i&&j)continue;
        const f=j/count;out.push(local(a,p[0]+(q[0]-p[0])*f,(p[1]??0)+((q[1]??0)-(p[1]??0))*f));
      }
    }
    return out;
  }
  const approachSpan=(item,a)=>approachCurveConfig(item,a).span;
  function approachBezierHandle(item,a) {
    const span=a.approachCurve?.span??approachSpan(item,a),pull=a.approachCurve?.pull??span/3,from=approachCenter(a);
    return {from,p:sub(from,mul(axes(a).u,pull))};
  }
  function boundPull(a) {
    const c=a.approachCurve,chord=sub(approachCenter(a),c.end),outward=unit(chord),u=axes(a).u;
    const projection=dot(u,outward);
    if(projection<=.05)return false;
    const inner=axes({angle:c.endAngle??c.axis}).u;
    const room=Math.max(.1,length(chord)-dot(inner,outward)*c.span/3);
    // Ordered control-point projections stop long drags from folding back into
    // an S-shaped return before reaching the shared conflict area.
    c.pull=Math.max(.1,Math.min(c.pull,room/projection));return true;
  }
  function setApproachBezier(item,a,delta) {
    const baseline=item.approaches.find(b=>b.id===a.id)??a,h=approachBezierHandle(item,baseline),outward=sub(h.from,add(h.p,delta));
    const pull=length(outward);if(pull<.1)return;
    const config=approachCurveConfig(item,baseline),angle=degrees(Math.atan2(outward.y,outward.x)*180/Math.PI);
    const proposed={...a,angle,approachCurve:{...config,pull}};
    Object.assign(proposed,sub(h.from,mul(axes(proposed).n,centerOffset(proposed))));
    if(!boundPull(proposed))return;
    Object.assign(a,{x:proposed.x,y:proposed.y,angle,approachCurve:proposed.approachCurve});
  }
  function straightenApproach(a) {
    delete a.sideCurves;
    if(!a.approachCurve)return;
    const center=approachCenter(a);a.angle=a.approachCurve.axis;
    Object.assign(a,sub(center,mul(axes(a).n,centerOffset(a))));delete a.approachCurve;
  }
  const withSpan=(item,a)=>({...a,sideCurves:{...a.sideCurves,span:a.sideCurves?.span||approachSpan(item,a)}});
  // One square handle per direction, beside the whole approach's handle: it
  // sits on that direction's mouth tangent at its pull.
  function sideCurveHandle(item,a,incoming) {
    const b=withSpan(item,a),from=sideCenter(b,incoming,0),edit=sideEdit(b,incoming);
    const control=edit?mul(axes({angle:sideAngle(b,incoming)}).u,-edit.pull):defaultControl(b,incoming);
    return {from,p:add(from,control)};
  }
  // Neither direction may fold over itself or cross the other one.
  function validSides(a) {
    if(!sideCurved(a))return true;
    const span=curveSpan(a),g=gap(a)/2,count=48;
    const offsets=[side(a,true),-g,g,side(a,false)];
    const lines=offsets.map(d=>Array.from({length:count+1},(_,i)=>local(a,d,-span*i/count)));
    for(let i=0;i<=count;i++) {
      const frame=baseFrame(a,-span*i/count);
      for(let j=1;j<lines.length;j++)if(dot(sub(lines[j][i],lines[j-1][i]),frame.n)< -1e-6)return false;
      if(i)for(const line of lines)if(dot(sub(line[i],line[i-1]),frame.u)>=-1e-9)return false;
    }
    return true;
  }
  const MAX_SIDE_TURN=75;
  function setSideCurve(item,a,incoming,delta) {
    if(!twoWay(a))return false;
    const baseline=withSpan(item,item.approaches.find(b=>b.id===a.id)??a),key=incoming?'incoming':'outgoing';
    const h=sideCurveHandle(item,baseline,incoming),outward=sub(h.from,add(h.p,delta)),pull=length(outward);
    if(pull<.5)return false;
    const turn=((Math.atan2(outward.y,outward.x)*180/Math.PI-baseline.angle)%360+540)%360-180;
    const next={turn:clamp(turn,-MAX_SIDE_TURN,MAX_SIDE_TURN),pull:Math.min(pull,curveSpan(baseline)*1.5)};
    const sideCurves={...baseline.sideCurves,[key]:next};
    if(!validSides({...baseline,sideCurves}))return false;
    a.sideCurves=sideCurves;return true;
  }
  function resetSideCurve(a,incoming) {
    if(!a.sideCurves)return;
    delete a.sideCurves[incoming?'incoming':'outgoing'];
    if(!a.sideCurves.incoming&&!a.sideCurves.outgoing)delete a.sideCurves;
  }
  // Besides the center median between the two directions, an approach can split
  // lanes going the same way with more medians (channelizing islands):
  // a.splits = [{ id, incoming, after, width, nose, surface }], a median between
  // lane `after - 1` and lane `after` of that side, counted from the center.
  const splits = (a, incoming) =>
    (a.splits ?? [])
      .filter((s) => s.incoming === incoming && s.after > 0 && s.after < (incoming ? a.incoming : a.outgoing))
      .sort((x, y) => x.after - y.after);
  const splitWidth = (a, incoming, below = Infinity) =>
    splits(a, incoming).reduce((sum, s) => sum + (s.after <= below && !s.inset ? s.width : 0), 0);
  const side = (a, incoming, margin = 0) =>
    (incoming ? -1 : 1) *
    (gap(a) / 2 +
      widthsBefore(a,incoming,incoming ? a.incoming : a.outgoing) +
      splitWidth(a, incoming) +
      margin);
  const edge = (a, incoming, margin = 0) => local(a, side(a, incoming, margin));
  const lane = (a, incoming, index) =>
    local(
      a,
      (incoming ? -1 : 1) *
        (gap(a) / 2 + widthsBefore(a,incoming,index) + width(a,incoming,index)/2 + splitWidth(a, incoming, index)),
    );
  const ridingLane = (a,incoming,index) => {
    const p=lane(a,incoming,index),shift=a.laneDetails?.[(incoming?a.inLanes:a.outLanes)?.[index]]?.centerShift??0;
    return add(p,mul(axes(a).n,(incoming?-1:1)*shift));
  };
  // Center offset of a split median, and the lane boundary it sits on.
  const splitCenter = (a, s) =>
    (s.incoming ? -1 : 1) *
    (gap(a) / 2 + widthsBefore(a,s.incoming,s.after) + splitWidth(a, s.incoming, s.after - 1) + (s.inset ? 0 : s.width / 2));
  const boundary = (a, incoming, after) =>
    (incoming ? -1 : 1) * (gap(a) / 2 + widthsBefore(a,incoming,after) + splitWidth(a, incoming, after - 1));
  function normalize(item) {
    item.movements ??= [];
    item.rotation ??= 0;
    for (const a of item.approaches) {
      if (!Number.isFinite(a.x) || !Number.isFinite(a.y)) Object.assign(a, mul(axes(a).u, a.distance ?? 100));
      a.radius ??= 20;
      a.nose ??= Math.max(20, length(a) - 40);
      a.surface ??= "grass";
      a.inLanes ??= [];
      a.outLanes ??= [];
      while (a.inLanes.length < a.incoming) a.inLanes.push(id());
      while (a.outLanes.length < a.outgoing) a.outLanes.push(id());
      a.inLanes.length = a.incoming;
      a.outLanes.length = a.outgoing;
      a.outWidth ??= a.width;
      if (a.splits) {
        a.splits = a.splits.filter((s) => s.after > 0 && s.after < (s.incoming ? a.incoming : a.outgoing));
        for (const s of a.splits) {
          s.id ??= id();
          s.nose ??= 50;
          s.surface ??= "concrete";
        }
        if (!a.splits.length) delete a.splits;
      }
    }
    const configs=item.approaches.map(a=>a.approachCurve?approachCurveConfig(item,a):null);
    item.approaches.forEach((a,i)=>{if(configs[i]){a.approachCurve={...a.approachCurve,...configs[i]};boundPull(a);}});
    for(const a of item.approaches)if(a.sideCurves) {
      if(!twoWay(a)||!a.sideCurves.incoming&&!a.sideCurves.outgoing)delete a.sideCurves;
      else a.sideCurves.span=approachSpan(item,a);
    }
    for (const m of item.movements) {
      const a = item.approaches.find((a) => a.id === m.from),
        b = item.approaches.find((a) => a.id === m.to);
      m.id ??= id();
      m.input ??= a?.inLanes[m.lane];
      m.output ??= b?.outLanes[m.out];
      m.pullIn ??= m.pull ?? 50;
      m.pullOut ??= m.pull ?? 50;
    }
    item.movements = item.movements.filter(
      (m) =>
        item.approaches.some((a) => a.id === m.from && a.inLanes.includes(m.input)) &&
        item.approaches.some((a) => a.id === m.to && a.outLanes.includes(m.output)),
    );
    return item;
  }
  // New openings sit this far (ft) from the center: past a 20 ft corner radius
  // with room for the lane arrows, so a default intersection stays compact.
  const REACH = 55;
  function approach(angle) {
    const a = {
      id: id(),
      angle,
      incoming: 1,
      outgoing: 1,
      width: 12,
      outWidth: 12,
      median: 0,
      radius: 20,
      nose: 60,
      surface: "grass",
      ...mul(axes({ angle }).u, REACH),
    };
    return a;
  }
  function movement(a, i, b, j) {
    return {
      id: id(),
      from: a.id,
      input: a.inLanes[i],
      to: b.id,
      output: b.outLanes[j],
      pullIn: 50,
      pullOut: 50,
      autoCurve: true,
    };
  }
  function auto(item, only = null) {
    normalize(item);
    for (const a of item.approaches)
      for (let i = 0; i < a.incoming; i++) {
        if (only && !only.has(a.inLanes[i])) continue;
        for (const b of item.approaches) {
          if (a === b || !b.outgoing) continue;
          const turn = degrees(b.angle - a.angle - 180);
          const through = turn < 45 || turn > 315;
          if (through || (turn > 180 ? i === 0 : i === a.incoming - 1)) {
            const j = through ? Math.min(i, b.outgoing - 1) : turn > 180 ? 0 : b.outgoing - 1;
            if (!item.movements.some((m) => m.input === a.inLanes[i] && m.output === b.outLanes[j]))
              item.movements.push(movement(a, i, b, j));
          }
        }
      }
  }
  function create() {
    const item = {
      id: id(),
      name: "Intersection",
      x: 0,
      y: 0,
      rotation: 0,
      approaches: [0, 90, 180, 270].map(approach),
      movements: [],
    };
    return item;
  }
  const ordered = (item) => [...item.approaches].sort((a, b) => Math.atan2(a.y, a.x) - Math.atan2(b.y, b.x));
  // The concave corner is the intersection of neighboring approach edge rays.
  // A circular fillet is sampled into M/L/Z paths for the vector PDF writer.
  function straightCorner(a, b, margin = 0) {
    const p = edge(a, false, margin),
      q = edge(b, true, margin),
      u = axes(a).u,
      v = axes(b).u;
    const den = cross(u, v);
    if (Math.abs(den) < 1e-6) return { points: [p, q], center: mul(add(p, q), 0.5), radius: 0 };
    const t = cross(sub(q, p), v) / den,
      s = cross(sub(q, p), u) / den;
    const at = add(p, mul(u, t));
    if (t > 0 || s > 0 || length(at) > Math.max(length(a), length(b)) * 2)
      return { points: [p, q], center: mul(add(p, q), 0.5), radius: 0 };
    const theta = Math.acos(clamp(dot(u, v), -1, 1));
    const radius = Math.min(a.radius, Math.max(0, Math.min(-t, -s) * 0.9 * Math.tan(theta / 2)));
    if (radius < 0.001) return { points: [p, at, q], center: at, radius: 0 };
    const d = radius / Math.tan(theta / 2),
      start = add(at, mul(u, d)),
      end = add(at, mul(v, d));
    const center = add(at, mul(unit(add(u, v)), radius / Math.sin(theta / 2)));
    let delta =
      Math.atan2(end.y - center.y, end.x - center.x) - Math.atan2(start.y - center.y, start.x - center.x);
    while (delta > Math.PI) delta -= 2 * Math.PI;
    while (delta < -Math.PI) delta += 2 * Math.PI;
    const angle = Math.atan2(start.y - center.y, start.x - center.x),
      points = [p];
    for (let i = 0; i <= 24; i++) {
      const t = angle + (delta * i) / 24;
      points.push(add(center, { x: Math.cos(t) * radius, y: Math.sin(t) * radius }));
    }
    points.push(q);
    return { points, center: points[13], radius };
  }
  const curvedCorners=new WeakMap();
  function measured(points) {
    const along=[0];for(let i=1;i<points.length;i++)along.push(along[i-1]+length(sub(points[i],points[i-1])));
    return {points,along};
  }
  function pathStation(path,s) {
    s=clamp(s,0,path.along.at(-1));
    const i=Math.max(1,path.along.findIndex(v=>v>=s));
    const end=i<path.points.length?i:path.points.length-1,from=end-1;
    const f=clamp((s-path.along[from])/(path.along[end]-path.along[from]||1),0,1);
    return {p:add(path.points[from],mul(sub(path.points[end],path.points[from]),f)),index:end,u:unit(sub(path.points[end],path.points[from]))};
  }
  function boundaryMeeting(a,b) {
    let best=null;
    for(let i=1;i<a.points.length;i++)for(let j=1;j<b.points.length;j++) {
      const p=a.points[i-1],q=b.points[j-1],u=sub(a.points[i],p),v=sub(b.points[j],q);
      if(Math.max(p.x,a.points[i].x)+1e-7<Math.min(q.x,b.points[j].x)||Math.max(q.x,b.points[j].x)+1e-7<Math.min(p.x,a.points[i].x)||Math.max(p.y,a.points[i].y)+1e-7<Math.min(q.y,b.points[j].y)||Math.max(q.y,b.points[j].y)+1e-7<Math.min(p.y,a.points[i].y))continue;
      const den=cross(u,v),d=sub(q,p);
      let t,f;
      if(Math.abs(den)>1e-9){t=cross(d,v)/den;f=cross(d,u)/den;}
      else {
        // Coincident tangents at a merge still have a theoretical meeting point.
        const pairs=[[0,0],[0,1],[1,0],[1,1]].find(([s,r])=>length(sub(add(p,mul(u,s)),add(q,mul(v,r))))<1e-6);
        if(!pairs)continue;[t,f]=pairs;
      }
      if(t< -1e-7||t>1+1e-7||f< -1e-7||f>1+1e-7)continue;
      t=clamp(t,0,1);f=clamp(f,0,1);
      const sa=a.along[i-1]+length(u)*t,sb=b.along[j-1]+length(v)*f;
      if(!best||sa+sb<best.sa+best.sb)best={p:add(p,mul(u,t)),sa,sb,ua:unit(u),ub:unit(v)};
    }
    return best;
  }
  function curvedCorner(a,b,margin) {
    const span=Math.max(curveSpan(a),curveSpan(b),length(sub(a,b))),extension=Math.max(Math.abs(side(a,true)-side(a,false)),Math.abs(side(b,true)-side(b,false)))*2;
    const edgePath=(approach,incoming)=>{
      const d=side(approach,incoming,margin);
      if(!isCurved(approach))return measured([edge(approach,incoming,margin),local(approach,d,-(span+extension))]);
      const points=approachLine(approach,d);points.push(local(approach,d,-curveSpan(approach)-extension));return measured(points);
    };
    const pa=edgePath(a,false),pb=edgePath(b,true),hit=boundaryMeeting(pa,pb);
    if(!hit) {
      const p=pa.points[0],q=pb.points[0],pullA=a.approachCurve?.pull??length(sub(p,q))/3,pullB=b.approachCurve?.pull??length(sub(p,q))/3;
      const c=[p,sub(p,mul(axes(a).u,pullA)),sub(q,mul(axes(b).u,pullB)),q];
      const points=Array.from({length:65},(_,i)=>sample(c,i/64));return {points,center:points[32],radius:0};
    }
    const theta=Math.acos(clamp(dot(hit.ua,hit.ub),-1,1)),tangent=Math.tan(theta/2);
    const trim=tangent>1e-6?Math.min((a.radius??0)/tangent/.9,hit.sa*.9,hit.sb*.9):0;
    const sa=pathStation(pa,Math.max(0,hit.sa-trim)),sb=pathStation(pb,Math.max(0,hit.sb-trim));
    const before=pa.points.slice(0,sa.index).concat([sa.p]),after=pb.points.slice(0,sb.index).concat([sb.p]).reverse();
    let middle=[hit.p],center=hit.p,radius=0;
    if(trim>.001) {
      const virtual=(source,at)=>({...source,x:at.p.x,y:at.p.y,angle:degrees(Math.atan2(-at.u.y,-at.u.x)*180/Math.PI),incoming:0,outgoing:0,approachCurve:null,sideCurves:null});
      const fillet=straightCorner(virtual(a,sa),virtual(b,sb),0);middle=fillet.points;center=fillet.center;radius=fillet.radius;
    }
    const points=[...before,...middle,...after].filter((p,i,all)=>!i||length(sub(p,all[i-1]))>1e-8);
    return {points,center,radius};
  }
  function corner(a,b,margin=0) {
    let byOther=curvedCorners.get(a);if(!byOther)curvedCorners.set(a,byOther=new WeakMap());
    let byMargin=byOther.get(b);if(!byMargin)byOther.set(b,byMargin=new Map());
    const key=JSON.stringify([a,b,margin]),cached=byMargin.get(margin);
    if(cached?.key===key)return cached.result;
    const result=isCurved(a)||isCurved(b)?curvedCorner(a,b,margin):straightCorner(a,b,margin);byMargin.set(margin,{key,result});return result;
  }
  const outlineCache=new WeakMap();
  function outline(item, margin = 0) {
    const key=JSON.stringify([item.approaches,margin]),hit=outlineCache.get(item);
    if(hit?.key===key)return hit.points;
    const roads = ordered(item),
      points = [];
    for (let i = 0; i < roads.length; i++) {
      const a = roads[i],
        b = roads[(i + 1) % roads.length];
      // A direction turned at its own mouth breaks the opening's straight line
      // at the gap between the two directions.
      if (sideCurved(a)) points.push(edge(a, true, margin), local(a, -gap(a) / 2, 0), local(a, gap(a) / 2, 0), ...corner(a, b, margin).points);
      else points.push(edge(a, true, margin), ...corner(a, b, margin).points);
    }
    outlineCache.set(item,{key,points});return points;
  }
  // How far a median reaches in from the mouth: its nose setback, kept 5 ft
  // inside the approach and at least as long as its rounded tip.
  const reach = (a, half, nose) => clamp(nose, half, Math.max(half, length(a) - 5));
  // A median band from the mouth inward, with a rounded nose.
  function band(a, center, half, noseLength, mouthHalf = half) {
    const nose = reach(a, half, noseLength),bend=Math.min((nose-half)/2,Math.max(half,6));
    const coordinates=[[center-mouthHalf,0]];
    if(mouthHalf!==half)coordinates.push([center-half,-bend]);
    coordinates.push([center-half,-nose+half]);
    for(let i=0;i<=24;i++) {
      const t=Math.PI*i/24;
      coordinates.push([center-Math.cos(t)*half,-nose+half-Math.sin(t)*half]);
    }
    if(mouthHalf!==half)coordinates.push([center+half,-bend]);
    coordinates.push([center+mouthHalf,0]);
    const points=localLine(a,coordinates);
    return points;
  }
  function median(a) {
    if (!a.incoming || !a.outgoing || !(a.median > 0.01)) return [];
    return band(a, 0, a.median / 2, a.nose, a.medianInset ? (a.medianMouth??0)/2 : a.median/2);
  }
  // Every median of an approach: the center one and any splits.
  function medians(a) {
    const list = [];
    const center = median(a);
    if (center.length)
      list.push({ key: "median", points: center, surface: a.surface, nose: a.nose, center: 0 });
    for (const incoming of [true, false])
      for (const s of splits(a, incoming))
        if (s.width > 0.01)
          list.push({
            key: `split-${s.id}`,
            split: s,
            points: band(a, splitCenter(a, s), s.width / 2, s.nose, s.inset ? 0 : s.width/2),
            surface: s.surface,
            nose: s.nose,
            center: splitCenter(a, s),
          });
    return list;
  }
  // Independent intersection medians use feet relative to the intersection.
  // Anchors use the same approach edges as the sheet median snapping tools.
  // Same 8-inch pavement margin as elements.js (FDOT 711-001 dimensions).
  function medianEdge(item, on, margin = 2 / 3) {
    const a = item.approaches.find(a => a.id === on?.approach);
    if (!a) return null;
    if (on.side === "mouth") return [edge(a, true, margin), edge(a, false, margin)];
    if (on.side === "corner") {
      const list = ordered(item);
      return corner(a, list[(list.indexOf(a) + 1) % list.length], margin).points;
    }
    const lane = /^lane:(in|out):(.+):(L|R)$/.exec(on.side);
    if (lane) {
      const incoming=lane[1]==='in',ids=incoming?a.inLanes:a.outLanes,index=ids.indexOf(lane[2]);
      if(index<0)return null;
      // Use the same lane boundaries and mouth-to-throat span as laneTracks.
      const offset=boundary(a,incoming,index)+(lane[3]==='R'?(incoming?-1:1)*width(a,incoming,index):0);
      const reach=Math.max(1,dot(a,axes({angle:a.approachCurve?.axis??a.angle}).u)-throat(item,a));
      return approachLine(a,offset,0,-reach);
    }
    const m = medians(a).find(m => m.key === on.side);
    return m ? medianSurface(a, m, margin) : null;
  }
  function islandLaneEdges(item) {
    return item.approaches.flatMap(a=>[true,false].flatMap(incoming=>(incoming?a.inLanes:a.outLanes).flatMap(id=>['L','R'].map(side=>{
      const on={approach:a.id,side:`lane:${incoming?'in':'out'}:${id}:${side}`};
      return {on,points:medianEdge(item,on)};
    }))));
  }
  // Check whole segments, not just vertices: a chord between two approaches
  // can cross the empty space outside a concave intersection corner.
  function islandPathInside(item, points, closed = true) {
    if(!points.length)return true;
    const polygon=outline(item,2/3),query=polygonQuery(polygon);
    const inside=p=>{const q=query(p);return q.inside||q.boundary;};
    if(!points.every(inside))return false;
    const count=closed?points.length:points.length-1;
    for(let i=0;i<count;i++) {
      const a=points[i],b=points[(i+1)%points.length],u=sub(b,a),cuts=[0,1];
      for(let j=0;j<polygon.length;j++) {
        const c=polygon[j],v=sub(polygon[(j+1)%polygon.length],c),den=cross(u,v);
        if(Math.abs(den)<1e-10)continue;
        const delta=sub(c,a),t=cross(delta,v)/den,s=cross(delta,u)/den;
        if(t>0&&t<1&&s>=0&&s<=1)cuts.push(t);
      }
      cuts.sort((a,b)=>a-b);
      for(let j=1;j<cuts.length;j++)if(!inside(add(a,mul(u,(cuts[j-1]+cuts[j])/2))))return false;
    }
    return true;
  }
  const islandWithin = (item, median) => islandPathInside(item,islandOutline(item,median));
  function atFraction(points, f) {
    const lengths = points.slice(1).map((p, i) => length(sub(p, points[i])));
    let distance = clamp(f, 0, 1) * lengths.reduce((a,b) => a+b, 0);
    for (let i = 0; i < lengths.length; i++) {
      if (distance <= lengths[i]) return add(points[i], mul(sub(points[i+1], points[i]), distance / (lengths[i] || 1)));
      distance -= lengths[i];
    }
    return {...points.at(-1)};
  }
  function islandPoint(item, p) {
    const points = p.on && medianEdge(item, p.on);
    return points?.length ? {...p, ...atFraction(points, p.on.f)} : p;
  }
  function islandOutline(item, median) {
    const points = median.points.map(p => islandPoint(item, p)), result = [];
    for (let i = 0; i < points.length; i++) {
      const p = points[i], q = points[(i+1)%points.length];
      result.push({x:p.x,y:p.y});
      if (p.on && q.on && p.on.approach === q.on.approach && p.on.side === q.on.side) {
        const edge = medianEdge(item, p.on);
        if (edge?.length) {
          const lengths=[0];for(let j=1;j<edge.length;j++)lengths.push(lengths.at(-1)+length(sub(edge[j],edge[j-1])));
          const total=lengths.at(-1)||1,lo=Math.min(p.on.f,q.on.f),hi=Math.max(p.on.f,q.on.f);
          const between=edge.filter((_,j)=>lengths[j]/total>lo&&lengths[j]/total<hi);
          result.push(...(q.on.f<p.on.f?between.reverse():between));
        }
      } else if (p.curve || q.curve) {
        const controls=[p,add(p,p.curve?.out??{x:0,y:0}),add(q,q.curve?.in??{x:0,y:0}),q];
        for(let j=1;j<32;j++)result.push(sample(controls,j/32));
      }
    }
    return result;
  }
  // Rounded median noses. A sharp corner pulled back `setback` along its
  // bisector gets a nose tangent to both legs (a circle on straight legs:
  // radius r = L·sinθ/(1 − sinθ) for half-angle θ). The surface takes the
  // rounded outline; the area ahead of the nose, between the original legs,
  // is a painted gore. Units are the caller's (feet or sheet pixels).
  // `stops` are the median's corners; a nose uses at most 45% of each leg.
  const NOSE_MAX_ANGLE = 175 * Math.PI / 180;
  function noseCorner(points, i) {
    const n = points.length, p = points[i];
    const a = unit(sub(points[(i + n - 1) % n], p)), b = unit(sub(points[(i + 1) % n], p));
    const angle = Math.acos(clamp(dot(a, b), -1, 1));
    return angle > 1e-3 && angle < NOSE_MAX_ANGLE ? { angle, axis: unit(add(a, b)) } : null;
  }
  function roundCorners(points, tips, stops = points, tolerance = 1e-4) {
    let out = points.map(p => ({ x: p.x, y: p.y }));
    const gores = [];
    const near = (p, q) => Math.abs(p.x - q.x) <= tolerance && Math.abs(p.y - q.y) <= tolerance;
    // Distance s along a path, with the segment it falls in and its direction.
    const along = (path, s) => {
      for (let k = 0; k + 1 < path.length; k++) {
        const v = sub(path[k + 1], path[k]), l = length(v);
        if (s <= l || k + 2 === path.length) return { p: add(path[k], mul(v, clamp(s / (l || 1), 0, 1))), dir: unit(v), seg: k };
        s -= l;
      }
      return { p: path[0], dir: { x: 0, y: 0 }, seg: 0 };
    };
    const legLength = path => {
      let total = 0;
      for (let k = 1; k < path.length; k++) {
        total += length(sub(path[k], path[k - 1]));
        if (stops.some(q => near(q, path[k]))) return total;
      }
      return total / 2;
    };
    for (const tip of tips) {
      const setback = Number(tip.setback);
      if (!(setback > 0)) continue;
      const i = out.findIndex(p => near(p, tip)), n = out.length;
      if (i < 0 || n < 3) continue;
      const corner = noseCorner(out, i);
      if (!corner) continue;
      const ring = [...out.slice(i), ...out.slice(0, i)];
      const forward = [...ring, ring[0]], backward = [ring[0], ...ring.slice(1).reverse(), ring[0]];
      const half = corner.angle / 2, sin = Math.sin(half), cos = Math.cos(half);
      const t = Math.min(setback * cos / (1 - sin), 0.45 * legLength(forward), 0.45 * legLength(backward));
      if (!(t > tolerance)) continue;
      const p2 = along(forward, t), p1 = along(backward, t);
      if (p2.seg + 1 > n - p1.seg - 1) continue;
      // Cubic from P1 to P2, tangent to each leg; a circular arc on straight legs.
      const d1 = mul(p1.dir, -1), d2 = p2.dir, chord = length(sub(p2.p, p1.p));
      const turn = Math.acos(clamp(dot(d1, d2), -1, 1));
      const handle = turn < 1e-3 ? chord / 3 : chord / (2 * Math.sin(turn / 2)) * 4 / 3 * Math.tan(turn / 4);
      const controls = [p1.p, add(p1.p, mul(d1, handle)), sub(p2.p, mul(d2, handle)), p2.p];
      const arc = [];
      for (let j = 1; j < 24; j++) arc.push(sample(controls, j / 24));
      out = [p1.p, ...arc, p2.p, ...ring.slice(p2.seg + 1, n - p1.seg)];
      gores.push({
        tip: { x: tip.x, y: tip.y }, key: tip.key, axis: corner.axis, angle: corner.angle,
        setback: t * (1 - sin) / cos, radius: t * sin / cos,
        polygon: [ring[0], ...ring.slice(1, p2.seg + 1), p2.p, ...arc.slice().reverse(), p1.p,
          ...ring.slice(n - p1.seg)],
        // The original outline bordering the gore: P1, the tip, P2.
        edge: [p1.p, ...ring.slice(n - p1.seg), ring[0], ...ring.slice(1, p2.seg + 1), p2.p],
      });
    }
    return { outline: out, gores };
  }
  // Painted gore markings ahead of a rounded nose (711-001 sheet 8): white
  // chevrons point at the tip; yellow diagonals cross it at 45°. Each stroke
  // is long enough to be clipped to the gore polygon by the caller.
  // Chevrons sit on the gore's middle, spaced back from the farthest one
  // whose arms still land on the gore's sides (its edge, not the nose), so
  // every chevron reaches both edge lines.
  function noseStripes(gore, paint, spacing, whitePattern = "chevron") {
    if (paint !== "white" && paint !== "yellow") return [];
    const w = gore.axis, n = { x: -w.y, y: w.x };
    let reach = 0, depth = 0;
    for (const p of gore.polygon) {
      const v = sub(p, gore.tip);
      depth = Math.max(depth, dot(v, w));
      reach = Math.max(reach, Math.abs(dot(v, n)));
    }
    reach += depth;
    if (!(depth > 0) || !(spacing > 0)) return [];
    if (paint === "white" && whitePattern !== "diagonal") {
      const chevrons = noseChevrons(gore, spacing, depth, reach);
      if (chevrons) return chevrons;
    }
    const count = Math.max(1, Math.floor(depth / spacing)), first = (depth - (count - 1) * spacing) / 2;
    const result = [];
    for (let k = 0; k < count; k++) {
      const v = add(gore.tip, mul(w, first + k * spacing));
      if (paint === "white" && whitePattern !== "diagonal") result.push([add(v, mul(add(w, n), reach)), v, add(v, mul(sub(w, n), reach))]);
      else result.push([sub(v, mul(add(w, n), reach)), add(v, mul(add(w, n), reach))]);
    }
    return result;
  }
  // Median padding: the surface is set back `padding` inside the outline and
  // the band between is flush pavement. A mitered inset, orientation-free.
  // `distance` is a number or, per edge, a function (a, b) of its two ends
  // (0 keeps that edge in place). Where the outline is narrower than twice
  // the distance the inset folds over itself; `trim` drops those vertices
  // (closer to an edge than its distance), so the surface ends there, and
  // returns [] when nothing is left.
  function insetRing(points, distance, trim = true) {
    const n = points.length, area = points.reduce((sum, p, i) => { const q = points[(i + 1) % n]; return sum + p.x * q.y - q.x * p.y; }, 0);
    const inward = v => area > 0 ? { x: -v.y, y: v.x } : { x: v.y, y: -v.x };
    const d = points.map((p, i) => typeof distance === 'function' ? distance(p, points[(i + 1) % n]) : distance);
    const inset = points.map((p, i) => {
      const prev = points[(i - 1 + n) % n], next = points[(i + 1) % n], d1 = d[(i - 1 + n) % n], d2 = d[i];
      const n1 = inward(unit(sub(p, prev))), n2 = inward(unit(sub(next, p))), det = cross(n1, n2);
      // The point d1 from the edge before and d2 from the edge after.
      if (Math.abs(det) < 0.05) return add(p, mul(unit(add(n1, n2)), (d1 + d2) / 2));
      const x = { x: (d1 * n2.y - d2 * n1.y) / det, y: (n1.x * d2 - n2.x * d1) / det };
      const limit = 4 * Math.max(d1, d2);
      return add(p, length(x) > limit ? mul(unit(x), limit) : x);
    });
    if (!trim) return inset;
    const kept = inset.filter(q => points.every((p, j) => !(d[j] > 0) || distanceToPolyline([p, points[(j + 1) % n]], q) >= d[j] * 0.98));
    return kept.length >= 3 ? kept : [];
  }
  // Optional padding markings, one run of the outline per side: `runs` are
  // { from, to, color, flow } with outline indices (to may wrap past from),
  // the color of the line beside that side, and flow +1/-1 when traffic
  // beside it runs with/against the outline's order (0 unknown). White sides
  // get chevrons pointing back at approaching traffic, yellow sides (and
  // white ones of unknown direction) 45° diagonals, as gore and separation
  // markings do (711-001 sheet 8). Each run comes with its strip polygon to
  // clip to; the caller also clips everything to the band itself.
  function paddingStripes(outline, runs, padding, spacing, whitePattern = "chevron") {
    const n = outline.length, out = [];
    if (!(padding > 0) || n < 3) return out;
    const area = outline.reduce((sum, p, i) => { const q = outline[(i + 1) % n]; return sum + p.x * q.y - q.x * p.y; }, 0);
    const inward = v => area > 0 ? { x: -v.y, y: v.x } : { x: v.y, y: -v.x };
    // Each side's strip reaches the padding inward, or halfway across where
    // the median is narrower, so opposite sides split a narrow band at its
    // middle instead of overlapping.
    const inner = outline.map((p, i) => {
      const prev = outline[(i - 1 + n) % n], next = outline[(i + 1) % n];
      const normal = unit(add(inward(unit(sub(p, prev))), inward(unit(sub(next, p)))));
      const hit = polygonHit(outline, add(p, mul(normal, padding * 1e-3)), normal);
      return add(p, mul(normal, Math.min(padding, hit ? hit.t / 2 : padding)));
    });
    for (const run of runs) {
      if (run.color !== 'white' && run.color !== 'yellow') continue;
      const step = spacing[run.color], index = [];
      for (let i = run.from; ; i = (i + 1) % n) { index.push(i); if (i === run.to || index.length > n) break; }
      if (index.length < 2 || !(step > 0)) continue;
      const path = index.map(i => outline[i]), clip = [...path, ...index.map(i => inner[i]).reverse()];
      const along = [0];
      for (let k = 1; k < path.length; k++) along.push(along[k - 1] + length(sub(path[k], path[k - 1])));
      const total = along.at(-1), strokes = [];
      // One-direction option: white sides get parallel 45° diagonals leaning
      // with traffic (single-direction transverse stripes) instead of chevrons.
      const chevron = run.color === 'white' && run.flow && whitePattern !== 'diagonal';
      const oneWay = run.color === 'white' && run.flow && whitePattern === 'diagonal';
      for (let s = (total % step) / 2 || step / 2; s < total; s += step) {
        let k = 1;
        while (k < path.length - 1 && along[k] < s) k++;
        const a = path[k - 1], b = path[k], t = unit(sub(b, a)), f = (s - along[k - 1]) / ((along[k] - along[k - 1]) || 1);
        const nrm = inward(t), v = add(add(a, mul(sub(b, a), f)), mul(nrm, padding / 2));
        if (chevron) {
          const down = mul(t, run.flow);
          strokes.push([add(v, mul(sub(down, nrm), padding * 2)), v, add(v, mul(add(down, nrm), padding * 2))]);
        } else if (oneWay) {
          const d = unit(add(mul(t, run.flow), nrm));
          strokes.push([sub(v, mul(d, padding * 2)), add(v, mul(d, padding * 2))]);
        } else {
          const d = unit(add(t, nrm));
          strokes.push([sub(v, mul(d, padding * 2)), add(v, mul(d, padding * 2))]);
        }
      }
      if (strokes.length) out.push({ color: run.color, clip, strokes });
    }
    return out;
  }
  const validPadding = m => (m.padding == null || Number.isFinite(m.padding) && m.padding >= 0 && m.padding <= 50) &&
    (m.paddingPaint == null || typeof m.paddingPaint === 'boolean');
  // Ray from o along d against a closed polygon: the nearest crossing.
  function polygonHit(polygon, o, d) {
    let best = null;
    for (let i = 0; i < polygon.length; i++) {
      const a = polygon[i], b = polygon[(i + 1) % polygon.length], e = sub(b, a), den = cross(d, e);
      if (Math.abs(den) < 1e-12) continue;
      const t = cross(sub(a, o), e) / den, u = cross(sub(a, o), d) / den;
      if (t > 1e-9 && u >= -1e-9 && u <= 1 + 1e-9 && (!best || t < best.t)) best = { t, p: add(o, mul(d, t)) };
    }
    return best;
  }
  function distanceToPolyline(line, p) {
    let best = Infinity;
    for (let i = 0; i + 1 < line.length; i++) {
      const a = line[i], e = sub(line[i + 1], a), l = dot(e, e);
      const q = l ? add(a, mul(e, clamp(dot(sub(p, a), e) / l, 0, 1))) : a;
      best = Math.min(best, length(sub(p, q)));
    }
    return best;
  }
  function noseChevrons(gore, spacing, depth, reach) {
    if (!gore.edge || gore.edge.length < 2) return null;
    const w = gore.axis, n = { x: -w.y, y: w.x }, a = unit(add(w, n)), b = unit(sub(w, n));
    const tolerance = Math.max(depth * 1e-4, 1e-9);
    // The gore's middle at distance d along the axis: halfway across the
    // polygon on the line square to the axis there.
    const middle = d => {
      const o = add(gore.tip, mul(w, d)), left = polygonHit(gore.polygon, o, n), right = polygonHit(gore.polygon, o, mul(n, -1));
      return left && right ? { v: mul(add(left.p, right.p), 0.5), width: left.t + right.t } : null;
    };
    const chevron = d => {
      const m = middle(d);
      if (!m) return null;
      const ha = polygonHit(gore.polygon, m.v, a), hb = polygonHit(gore.polygon, m.v, b);
      if (!ha || !hb || distanceToPolyline(gore.edge, ha.p) > tolerance || distanceToPolyline(gore.edge, hb.p) > tolerance) return null;
      return [add(m.v, mul(a, ha.t + reach * 0.05)), m.v, add(m.v, mul(b, hb.t + reach * 0.05))];
    };
    let far = null;
    for (let k = 0; k <= 400 && far === null; k++) {
      const d = depth * (1 - k / 400);
      if (d > 0 && chevron(d)) far = d;
    }
    if (far === null) return null;
    const result = [];
    for (let d = far; d >= Math.min(far, spacing * 0.25); d -= spacing) {
      const c = chevron(d);
      if (c) result.push(c);
    }
    return result.length ? result : null;
  }
  // Match a road median anchored to pavement edges: its surface stops at
  // the pavement margin inside the edge-line center. Keep the nose's arc
  // center and the open mouth fixed so the attached median meets it flush.
  function medianSurface(a, m, pavementMargin) {
    const half = (m.split ? m.split.width : a.median) / 2;
    const lineOffset = m.split ? 0 : DOUBLE_YELLOW_FEET / 2;
    const inset = Math.min(half, Math.max(0, pavementMargin - lineOffset));
    const mouthHalf = m.split ? (m.split.inset ? 0 : half)
      : (a.medianInset ? (a.medianMouth ?? 0) / 2 : half);
    return band(a, m.center, half - inset, reach(a, half, m.nose) - inset,
      Math.max(0, mouthHalf - inset));
  }
  function pulls(item, m) {
    if (!m.autoCurve) return [m.pullIn, m.pullOut];
    const a = item.approaches.find((a) => a.id === m.from),
      b = item.approaches.find((a) => a.id === m.to);
    const p = ridingLane(a, true, a.inLanes.indexOf(m.input)),
      q = ridingLane(b, false, b.outLanes.indexOf(m.output));
    const u = axes(a).u,
      v = axes(b).u,
      den = cross(u, v);
    if (a === b) return [Math.max(30, a.nose + 20), Math.max(30, a.nose + 20)];
    if (Math.abs(den) < 0.01) return [length(sub(p, q)) / 3, length(sub(p, q)) / 3];
    return [
      clamp(-cross(sub(q, p), v) / den, 10, 2 * length(p)),
      clamp(-cross(sub(q, p), u) / den, 10, 2 * length(q)),
    ];
  }
  function curve(item, m) {
    const a = item.approaches.find((a) => a.id === m.from),
      b = item.approaches.find((a) => a.id === m.to);
    if (!a || !b) return null;
    const i = a.inLanes.indexOf(m.input),
      j = b.outLanes.indexOf(m.output);
    if (i < 0 || j < 0) return null;
    const p = ridingLane(a, true, i),
      q = ridingLane(b, false, j),
      [entry, exit] = pulls(item, m);
    return [p, sub(p, mul(axes(a).u, entry)), sub(q, mul(axes(b).u, exit)), q];
  }
  function sample(c, t) {
    const u = 1 - t;
    return add(
      add(mul(c[0], u * u * u), mul(c[1], 3 * u * u * t)),
      add(mul(c[2], 3 * u * t * t), mul(c[3], t * t * t)),
    );
  }
  function intersects(a, b, c, d) {
    if(Math.max(a.x,b.x)<Math.min(c.x,d.x)||Math.max(c.x,d.x)<Math.min(a.x,b.x)||Math.max(a.y,b.y)<Math.min(c.y,d.y)||Math.max(c.y,d.y)<Math.min(a.y,b.y))return false;
    const u = sub(b, a),
      v = sub(d, c),
      den = cross(u, v);
    if (Math.abs(den) < 1e-8) return false;
    const t = cross(sub(c, a), v) / den,
      s = cross(sub(c, a), u) / den;
    return t > 1e-6 && t < 1 - 1e-6 && s > 1e-6 && s < 1 - 1e-6;
  }
  // Lane routes are geometry, not clipped artwork. Fit tangent arcs to the
  // available pavement (including median noses), with a visibility-path fallback
  // for skewed/multi-leg layouts. No segment is discarded at the pavement edge.
  function contains(p, polygon) {
    let inside = false;
    for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
      const a = polygon[i],
        b = polygon[j];
      if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
    }
    return inside;
  }
  function distanceToSegment(p, a, b) {
    const d = sub(b, a),
      t = clamp(dot(sub(p, a), d) / (dot(d, d) || 1), 0, 1);
    return length(sub(p, add(a, mul(d, t))));
  }
  // How far from the center an approach's curbs start curving into its
  // neighbors: turning paths begin and end inside that, like real turns.
  function throat(item, a) {
    const list=ordered(item),i=list.indexOf(a),next=list[(i+1)%list.length],prev=list[(i+list.length-1)%list.length],base=baseApproach(a),u=axes(base).u;
    const after=straightCorner(base,baseApproach(next)).points,
      before=straightCorner(baseApproach(prev),base).points;
    return Math.max(
      dot(after[Math.min(1, after.length - 1)], u),
      dot(before[Math.max(0, before.length - 2)], u),
    );
  }
  // Geometry is independent of selection, pan/zoom and movement edits. Reuse
  // the same sampled pavement and query index throughout a render/drag frame.
  const routingCache = new WeakMap();
  function polygonQuery(poly) {
    const edges=poly.map((a,i)=>{const b=poly[(i+1)%poly.length];return {a,b,minX:Math.min(a.x,b.x),maxX:Math.max(a.x,b.x),minY:Math.min(a.y,b.y),maxY:Math.max(a.y,b.y)};});
    const lo=Math.min(...poly.map(p=>p.y)),hi=Math.max(...poly.map(p=>p.y)),step=Math.max((hi-lo)/64,.01);
    const bins=Array.from({length:65},()=>[]);
    for(const e of edges)for(let i=Math.max(0,Math.floor((e.minY-lo-.002)/step));i<=Math.min(64,Math.floor((e.maxY-lo+.002)/step));i++)bins[i].push(e);
    return point=>{
      if(point.y<lo-.002||point.y>hi+.002)return {inside:false,boundary:false};
      let inside=false,boundary=false;
      for(const {a,b,minX,maxX,minY,maxY} of bins[Math.max(0,Math.min(64,Math.floor((point.y-lo)/step)))]) {
        if(a.y>point.y!==b.y>point.y && point.x<(b.x-a.x)*(point.y-a.y)/(b.y-a.y)+a.x)inside=!inside;
        if(point.x>=minX-.002&&point.x<=maxX+.002&&point.y>=minY-.002&&point.y<=maxY+.002&&distanceToSegment(point,a,b)<.002)boundary=true;
      }
      return {inside,boundary};
    };
  }
  // `extra`: additional drivable pavement (polygons in the item's local feet,
  // such as U-turn loons) that movement paths may use beyond the outline.
  function routing(item, margin = 0, extra = []) {
    // Custom medians are visual geometry; users shape their movements explicitly.
    const key=JSON.stringify([item.approaches,margin,extra]),hit=routingCache.get(item);
    if(hit?.key===key)return hit.value;
    const polygon=outline(item,margin),holes=item.approaches.flatMap(a=>medians(a).map(m=>m.points));
    const outer=polygonQuery(polygon),inner=holes.map(polygonQuery),added=extra.filter(e=>e.length>2).map(polygonQuery);
    const paved=point=>{const p=outer(point);if(p.inside||p.boundary)return true;return added.some(query=>{const q=query(point);return q.inside||q.boundary;});};
    const value={polygon,holes,extra,inside(point){return paved(point)&&!inner.some(query=>{const h=query(point);return h.inside&&!h.boundary;});}};
    routingCache.set(item,{key,value});return value;
  }
  // Follow the actual lane offsets into the conflict area. Join their inner
  // tangents with a cubic, rather than treating a curved approach as a ray.
  function curvedMovement(item,m,a,b,inside) {
    if(!isCurved(a)&&!isCurved(b))return null;
    const laneLine=(end,incoming,f)=>{
      const index=(incoming?end.inLanes:end.outLanes).indexOf(incoming?m.input:m.output);
      const offset=dot(sub(ridingLane(end,incoming,index),end),axes(end).n);
      const span=curveSpan(end)||Math.max(0,dot(end,axes(end).u)-throat(item,end));
      return approachLine(end,offset,0,-span*f);
    };
    for(const fraction of [1,.85,.65,.45,.35,.25,.15]) {
      const entry=laneLine(a,true,fraction),exit=laneLine(b,false,fraction).reverse();
      const p=entry.at(-1),q=exit[0],distance=length(sub(q,p))/3;
      const u=unit(sub(p,entry.at(-2))),v=unit(sub(exit[1],q));
      // Stop before the receiving lane's station. A connector that travels
      // backward here produces a small hook even if every sample is paved.
      const chord=sub(q,p);
      if(dot(chord,u)<=1e-6||dot(chord,v)<=1e-6)continue;
      if(!entry.every(inside)||!exit.every(inside))continue;
      for(const pull of [1,.65,.35,.15]) {
        const handles=m.autoCurve===false?pulls(item,m).map(v=>Math.min(v,distance*3)): [distance,distance];
        const c=[p,add(p,mul(u,handles[0]*pull)),sub(q,mul(v,handles[1]*pull)),q];
        const middle=Array.from({length:65},(_,i)=>sample(c,i/64));
        if(middle.every(inside))return [...entry,...middle.slice(1),...exit.slice(1)];
      }
    }
    return null;
  }
  function route(item,m,region=routing(item)) {
    // Pointer previews have fresh IDs on every frame; retaining them would
    // grow this cache for the entire duration of a linking gesture.
    if(!item.movements.some(existing=>existing.id===m.id))return buildRoute(item,m,region);
    const key=JSON.stringify(m);
    const cache=region.routes??=new Map();
    const hit=cache.get(m.id);
    if(hit?.key===key)return hit.points;
    const points=buildRoute(item,m,region);cache.set(m.id,{key,points});return points;
  }
  function buildRoute(item, m, region) {
    const a = item.approaches.find((a) => a.id === m.from),
      b = item.approaches.find((a) => a.id === m.to),
      c = curve(item, m);
    if (!c) return [];
    const p = c[0],
      q = c[3],
      u = axes(a).u,
      v = axes(b).u;
    const nearBoundary = (point, poly) =>
      poly.some((x, i) => distanceToSegment(point, x, poly[(i + 1) % poly.length]) < 0.002);
    const inside = region.inside ?? ((point) =>
      (contains(point, region.polygon) || nearBoundary(point, region.polygon)) &&
      !region.holes.some((h) => contains(point, h) && !nearBoundary(point, h)));
    const safe = (points) => points.every(inside);
    const curved = curvedMovement(item,m,a,b,inside);
    if(curved && safe(curved))return curved;
    const sampleLine = (p, q) => {
      const count = Math.max(2, Math.ceil(length(sub(q, p)) / 2));
      return Array.from({ length: count + 1 }, (_, i) => add(p, mul(sub(q, p), i / count)));
    };
    const joinLines = (points) => points.flatMap((p, i) => (i ? sampleLine(points[i - 1], p).slice(1) : [p]));
    const bezierPoints = Array.from({ length: 129 }, (_, i) => sample(c, i / 128));
    if (!m.autoCurve && safe(bezierPoints)) return bezierPoints;
    const den = cross(u, v);
    if (Math.abs(den) > 0.01) {
      const t = cross(sub(q, p), v) / den,
        s = cross(sub(q, p), u) / den;
      const at = add(p, mul(u, t)),
        theta = Math.acos(clamp(dot(u, v), -1, 1));
      if (t < 0 && s < 0 && inside(at)) {
        // The largest safe tangent arc tracks the actual pavement corner. Keep
        // a lane-center clearance from its edge rather than hugging the outline.
        const clearance = Math.min(width(a, true), width(b, false)) * 0.4;
        const clear = (point) => {
          if (!inside(point)) return false;
          for (let i = 0; i < region.polygon.length; i++) {
            const x = region.polygon[i],
              y = region.polygon[(i + 1) % region.polygon.length];
            const onMouth = [a, b].some(
              (end) =>
                Math.abs(dot(sub(x, end), axes(end).u)) < 0.01 &&
                Math.abs(dot(sub(y, end), axes(end).u)) < 0.01,
            );
            if (!onMouth && distanceToSegment(point, x, y) < clearance) return false;
          }
          return !region.holes.some((h) =>
            h.some((x, i) => distanceToSegment(point, x, h[(i + 1) % h.length]) < clearance),
          );
        };
        const max = Math.max(
          0,
          Math.min(-t * 0.98, -s * 0.98, throat(item, a) - dot(at, u), throat(item, b) - dot(at, v)),
        );
        for (let k = 24; k >= 0; k--) {
          const d = (max * k) / 24,
            r = d * Math.tan(theta / 2);
          let points;
          if (d < 0.001) points = joinLines([p, at, q]);
          else {
            const start = add(at, mul(u, d)),
              end = add(at, mul(v, d)),
              center = add(at, mul(unit(add(u, v)), r / Math.sin(theta / 2)));
            const angle = Math.atan2(start.y - center.y, start.x - center.x);
            let delta = Math.atan2(end.y - center.y, end.x - center.x) - angle;
            while (delta > Math.PI) delta -= 2 * Math.PI;
            while (delta < -Math.PI) delta += 2 * Math.PI;
            const arc = Array.from({ length: 49 }, (_, i) =>
              add(center, {
                x: Math.cos(angle + (delta * i) / 48) * r,
                y: Math.sin(angle + (delta * i) / 48) * r,
              }),
            );
            points = [...sampleLine(p, start), ...arc.slice(1), ...sampleLine(end, q).slice(1)];
          }
          if (points.every(clear)) return points;
        }
        if (safe(joinLines([p, at, q]))) return rounded(joinLines([p, at, q]), inside);
      }
    }
    if (safe(bezierPoints)) return bezierPoints;
    // A shortest visible path around concave corners and median noses. Vertices
    // are nudged into pavement so the following corner smoothing stays inside.
    const entry = sub(p, mul(u, Math.min(10, length(a) / 4))),
      exit = sub(q, mul(v, Math.min(10, length(b) / 4)));
    const vertices=region.visibilityNodes??[];
    if(!region.visibilityNodes)for (const poly of [region.polygon, ...region.holes])
      for (let i = 0; i < poly.length; i++) {
        const at = poly[i],
          prev = poly[(i + poly.length - 1) % poly.length],
          next = poly[(i + 1) % poly.length];
        if (Math.abs(cross(unit(sub(at, prev)), unit(sub(next, at)))) < 0.001) continue;
        for (const d of [
          { x: 1, y: 0 },
          { x: -1, y: 0 },
          { x: 0, y: 1 },
          { x: 0, y: -1 },
        ]) {
          const candidate = add(at, mul(d, 0.3));
          if (inside(candidate)) {
            vertices.push(candidate);
            break;
          }
        }
      }
    region.visibilityNodes=vertices;
    const nodes=[entry,exit,...vertices];
    const visibility=region.visibility??=new WeakMap();
    const visible=(a,b)=>{
      let peers=visibility.get(a);if(!peers)visibility.set(a,peers=new WeakMap());
      if(peers.has(b))return peers.get(b);
      const result=safe(sampleLine(a,b));peers.set(b,result);
      let back=visibility.get(b);if(!back)visibility.set(b,back=new WeakMap());back.set(a,result);return result;
    };
    const distances = nodes.map(() => Infinity),
      previous = nodes.map(() => -1),
      visited = new Set();
    distances[0] = 0;
    for (let count = 0; count < nodes.length; count++) {
      let best = -1;
      for (let i = 0; i < nodes.length; i++)
        if (!visited.has(i) && (best < 0 || distances[i] < distances[best])) best = i;
      if (best < 0 || !Number.isFinite(distances[best])) break;
      if (best === 1) break;
      visited.add(best);
      for (let j = 0; j < nodes.length; j++) {
        if (visited.has(j) || j === best) continue;
        const d = distances[best] + length(sub(nodes[j], nodes[best]));
        if (d < distances[j] && visible(nodes[best], nodes[j])) {
          distances[j] = d;
          previous[j] = best;
        }
      }
    }
    if (Number.isFinite(distances[1])) {
      const points = [];
      for (let i = 1; i !== -1; i = previous[i]) points.unshift(nodes[i]);
      return rounded([p, ...points, q], inside);
    }
    // Valid layouts ordinarily have a connected central pavement. Preserve a
    // continuous route through its center if a nearly degenerate opening cannot
    // support the preferred smoothing.
    return rounded([p, entry, { x: 0, y: 0 }, exit, q], inside);
  }
  // Movements between the same two approaches (two or three throughs, dual
  // turns) must not cross or crowd each other. When automatic routes do, each is
  // redrawn as an offset of one shared base route, easing from its lane offset at
  // the entry to its lane offset at the exit, so the group stays parallel.
  function polylineDistance(p, q) {
    let best = Infinity;
    for (const x of p)
      for (let i = 1; i < q.length; i++) {
        const a=q[i-1],b=q[i],dx=Math.max(Math.min(a.x,b.x)-x.x,0,x.x-Math.max(a.x,b.x)),dy=Math.max(Math.min(a.y,b.y)-x.y,0,x.y-Math.max(a.y,b.y));
        if(dx*dx+dy*dy<best*best)best=Math.min(best,distanceToSegment(x,a,b));
      }
    return best;
  }
  function crosses(p, q) {
    for (let i = 1; i < p.length; i++)
      for (let j = 1; j < q.length; j++) if (intersects(p[i - 1], p[i], q[j - 1], q[j])) return true;
    return false;
  }
  // The middle part of a route, away from the lane ends where neighbors are
  // exactly one lane apart by construction.
  function middle(points) {
    const n = points.length;
    return n < 6 ? points : points.slice(Math.floor(n * 0.15), Math.ceil(n * 0.85));
  }
  function offsetRoute(base, start, end) {
    const lengths = [0];
    for (let i = 1; i < base.length; i++) lengths.push(lengths[i - 1] + length(sub(base[i], base[i - 1])));
    const total = lengths.at(-1) || 1;
    return base.map((p, i) => {
      const before = base[Math.max(0, i - 1)],
        after = base[Math.min(base.length - 1, i + 1)],
        t = unit(sub(after, before)),
        n = { x: -t.y, y: t.x },
        f = lengths[i] / total,
        eased = f * f * (3 - 2 * f);
      return add(p, mul(n, start + (end - start) * eased));
    });
  }
  function routes(item, region = routing(item)) {
    const key=JSON.stringify(item.movements);
    if(region.grouped?.key===key)return region.grouped.paths;
    const paths = new Map(item.movements.map((m) => [m.id, route(item, m, region)]));
    const groups = new Map();
    for (const m of item.movements) {
      const key = `${m.from}>${m.to}`;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(m);
    }
    for (const group of groups.values()) {
      const automatic = group.filter((m) => m.autoCurve && paths.get(m.id)?.length > 1);
      if (automatic.length < 2) continue;
      const a = item.approaches.find((x) => x.id === group[0].from),
        b = item.approaches.find((x) => x.id === group[0].to);
      const spacing = Math.min(width(a, true), width(b, false)) * 0.6;
      const conflict = automatic.some((m, i) =>
        automatic.slice(i + 1).some((k) => {
          const p = paths.get(m.id),
            q = paths.get(k.id);
          return crosses(p, q) || polylineDistance(middle(p), middle(q)) < spacing;
        }),
      );
      if (!conflict) continue;
      // The base is the innermost route of a turn (the middle one for throughs):
      // offsets toward the outside of a curve stay smooth, while offsets toward
      // the inside can fold back on a tight corner.
      const sorted = [...automatic].sort((m, k) => a.inLanes.indexOf(m.input) - a.inLanes.indexOf(k.input));
      const u = axes(a).u,
        v = axes(b).u,
        turn = cross(mul(u, -1), v),
        towardCenter = { x: u.y, y: -u.x },
        offsetOf = (m) => dot(curve(item, m)[0], towardCenter);
      if (Math.abs(turn) > 0.1) sorted.sort((m, k) => (offsetOf(k) - offsetOf(m)) * Math.sign(turn));
      const base = paths.get(sorted[Math.abs(turn) > 0.1 ? 0 : Math.floor((sorted.length - 1) / 2)].id);
      const startNormal = (() => {
          const t = unit(sub(base[1], base[0]));
          return { x: -t.y, y: t.x };
        })(),
        endNormal = (() => {
          const t = unit(sub(base.at(-1), base.at(-2)));
          return { x: -t.y, y: t.x };
        })();
      const inside = (point) =>
        contains(point, region.polygon) && !region.holes.some((h) => contains(point, h));
      for (const m of automatic) {
        const c = curve(item, m);
        const offset = offsetRoute(
          base,
          dot(sub(c[0], base[0]), startNormal),
          dot(sub(c[3], base.at(-1)), endNormal),
        );
        offset[0] = c[0];
        offset[offset.length - 1] = c[3];
        if (middle(offset).every(inside)) paths.set(m.id, offset);
      }
    }
    region.grouped={key,paths};
    return paths;
  }
  function rounded(points, inside) {
    // Simplify collinear samples, then round each waypoint only as far as the
    // pavement permits. Endpoints and their lane-direction leads stay fixed.
    const line = points.filter(
      (p, i) =>
        !i ||
        i === points.length - 1 ||
        Math.abs(cross(unit(sub(p, points[i - 1])), unit(sub(points[i + 1], p)))) > 0.001,
    );
    const result = [line[0]];
    for (let i = 1; i < line.length - 1; i++) {
      const p = line[i],
        before = line[i - 1],
        after = line[i + 1];
      let accepted = null;
      for (let fraction = 0.4; fraction > 0.005; fraction /= 2) {
        const d = Math.min(length(sub(p, before)), length(sub(after, p))) * fraction,
          start = add(p, mul(unit(sub(before, p)), d)),
          end = add(p, mul(unit(sub(after, p)), d));
        const curve = Array.from({ length: 25 }, (_, i) => {
          const t = i / 24,
            u = 1 - t;
          return add(add(mul(start, u * u), mul(p, 2 * u * t)), mul(end, t * t));
        });
        if (curve.every(inside)) {
          accepted = curve;
          break;
        }
      }
      result.push(...(accepted ?? [p]));
    }
    result.push(line.at(-1));
    return result;
  }

  function validIsland(m) {
    return m && typeof m.id === 'string' && ['grass','concrete','painted'].includes(m.type) &&
      (m.color == null || ['yellow','white','none'].includes(m.color)) &&
      (m.lean == null || ['left','right'].includes(m.lean)) &&
      (m.spacing == null || Number.isFinite(m.spacing) && m.spacing >= 10 && m.spacing <= 40) &&
      Array.isArray(m.points) && m.points.length >= 3 && m.points.every(p => p && Number.isFinite(p.x) && Number.isFinite(p.y) &&
        (!p.on || typeof p.on.approach === 'string' && typeof p.on.side === 'string' && Number.isFinite(p.on.f) && p.on.f >= 0 && p.on.f <= 1) &&
        (!p.curve || ['in','out'].every(side => p.curve[side] && Number.isFinite(p.curve[side].x) && Number.isFinite(p.curve[side].y))) &&
        validNose(p.nose)) && validPadding(m);
  }
  // point.nose: { setback (ft, > 0), paint } for a rounded median corner.
  const validNose = nose => nose == null || typeof nose === 'object' && Number.isFinite(nose.setback) && nose.setback > 0 &&
    nose.setback <= 500 && (nose.paint == null || ['white','yellow','none'].includes(nose.paint));
  function validate(item) {
    if(item.medians != null && (!Array.isArray(item.medians) || item.medians.some(m=>!validIsland(m))))return "Enter valid intersection median points and surface settings.";
    if((item.medians??[]).some(m=>!islandWithin(item,m)))return "Keep intersection medians inside the intersection pavement.";
    if (item.approaches.length < 2) return "Keep at least two approaches.";
    for (const a of item.approaches) {
      if (
        ![a.x, a.y, a.angle, a.width, a.outWidth, a.incoming, a.outgoing, a.median, a.radius, a.nose].every(
          Number.isFinite,
        )
      )
        return "Enter valid approach dimensions.";
      if (!a.incoming && !a.outgoing) return "Each approach needs at least one lane.";
      if ((a.splits ?? []).some((s) => ![s.width, s.nose].every(Number.isFinite) || s.width < 0))
        return "Enter valid median dimensions.";
      if (a.sideCurves != null && (typeof a.sideCurves !== "object" || ["incoming", "outgoing"].some((k) => {
        const e = a.sideCurves[k];
        return e != null && ![e.turn, e.pull].every(Number.isFinite);
      }))) return "Enter valid approach curves.";
      if (length(a) < 20 || dot(unit(a), axes(a).u) < 0.25)
        return "Keep approach openings outside the center and facing outward.";
    }
    // Check the last lane-width of each opening as oriented rectangles, including
    // parallel/collinear overlaps that a segment-crossing test alone misses.
    const rectangles = item.approaches.map((a) => [
      edge(a, true),
      edge(a, false),
      sub(edge(a, false), mul(axes(a).u, Math.max(a.width, a.outWidth))),
      sub(edge(a, true), mul(axes(a).u, Math.max(a.width, a.outWidth))),
    ]);
    for (let i = 0; i < rectangles.length; i++)
      for (let j = i + 1; j < rectangles.length; j++) {
        const a = rectangles[i],
          b = rectangles[j],
          axesToTest = [
            axes(item.approaches[i]).u,
            axes(item.approaches[i]).n,
            axes(item.approaches[j]).u,
            axes(item.approaches[j]).n,
          ];
        const separate = axesToTest.some((axis) => {
          const aa = a.map((p) => dot(p, axis)),
            bb = b.map((p) => dot(p, axis));
          return Math.max(...aa) <= Math.min(...bb) + 0.01 || Math.max(...bb) <= Math.min(...aa) + 0.01;
        });
        if (!separate) return "Approach openings overlap. Move them apart or reduce their widths.";
      }
    const points = outline(item);
    for (let i = 0; i < points.length; i++)
      for (let j = i + 2; j < points.length; j++)
        if (
          intersects(points[i], points[(i + 1) % points.length], points[j], points[(j + 1) % points.length])
        )
          return "Approach openings overlap. Move them apart or reduce their widths.";
    return "";
  }
  const api = {
    id,
    add,
    sub,
    mul,
    dot,
    length,
    unit,
    clamp,
    degrees,
    axes,
    gap,
    width,
    local,
    localLine,
    approachCenter,
    conflictHub,
    approachFrame,
    approachLine,
    approachSpan,
    approachBezierHandle,
    setApproachBezier,
    straightenApproach,
    isCurved,
    sideCurved,
    sideCurveHandle,
    sideAngle,
    setSideCurve,
    resetSideCurve,
    validSides,
    side,
    edge,
    lane,
    ridingLane,
    splits,
    splitCenter,
    boundary,
    normalize,
    approach,
    movement,
    auto,
    create,
    ordered,
    corner,
    outline,
    median,
    medians,
    medianSurface,
    medianEdge, islandPoint, islandOutline, noseCorner, roundCorners, noseStripes, validNose, insetRing, paddingStripes, validPadding, atFraction, validIsland, islandLaneEdges, islandPathInside, islandWithin,
    pulls,
    curve,
    sample,
    validate,
    contains,
    routing,
    route,
    routes,
    throat,
    reach,
    REACH,
  };
  (globalThis.StripeMaker ??= {}).intersectionGeometry = api;
  if (typeof module !== "undefined") module.exports = api;
})();
