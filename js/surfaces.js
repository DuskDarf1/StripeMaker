/* Colored pavement (green bike lanes, red bus lanes): with a Colored pavement
   item chosen in the Markings panel's Lateral tab, drag along a lane from
   where it starts to where it ends. Lanes run on across road nodes and
   through ordinary intersections (approach lanes and the movement between
   them), and a piece can sit on an approach lane or movement path alone.
   Click an existing one to select it: its two end handles drag (or take the
   arrow keys) to move its ends, re-routing between them; Delete removes it.
   Stored per sheet as
   surfaces: [{ id, span?, order?, group?, on, from, to, color, pattern }]
   where `on` is a road lane { road, lane }, an approach lane { intersection,
   approach, incoming, lane } or a movement { intersection, movement, lane }
   (as lateral markings), from/to are fractions along that lane's track,
   pieces sharing `span` are one run in travel order, and pieces sharing
   `group` were placed together across all lanes (Shift). Road pieces draw
   under the lane's lines (road editor), intersection pieces under the
   intersection's lines (drawIntersection), in the item's pattern
   (js/marking-catalog.js). */
(() => {
  const SVG = 'http://www.w3.org/2000/svg';
  // Road lanes only, by explicit lane links (kept for the unit tests and
  // older callers; the editor routes with markings.surfaceRoute).
  function routeBetween(sheet, start, end) {
    function forward(a,b) {
      const queue=[{road:a.road,lane:a.lane,path:[]}], seen=new Set();
      while(queue.length) {
        const current=queue.shift(), key=`${current.road.id}:${current.lane}`;
        if(seen.has(key))continue;seen.add(key);
        if(current.road===b.road && current.lane===b.lane) {
          if(!current.path.length && b.f<a.f)return null;
          return [...current.path,{road:current.road,lane:current.lane,from:current.path.length?0:a.f,to:b.f}];
        }
        const joint=sheet.joints.find(j=>j.id===current.road.ends[1].joint);
        for(const l of joint?.links??[]) {
          if(l.pair||l.beside||typeof l.ai!=='number'||typeof l.bi!=='number')continue;
          const other=l.a===current.road.id&&l.ai===current.lane ? [l.b,l.bi] : l.b===current.road.id&&l.bi===current.lane ? [l.a,l.ai] : null;
          const road=other&&sheet.roads.find(r=>r.id===other[0]);
          if(!road||road.ends[0].joint!==joint.id)continue;
          queue.push({road,lane:other[1],path:[...current.path,{road:current.road,lane:current.lane,from:current.path.length?0:a.f,to:1}]});
        }
      }
      return null;
    }
    return forward(start,end)??forward(end,start);
  }
  if(typeof module==='object')module.exports={routeBetween};
  if(typeof window==='undefined')return;
  const app = window.StripeMaker ??= {};
  const CLICK_PIXELS = 5;
  const BIKE = ['bike', 'bufferedBike', 'twoWayBike'];
  const svg = (tag, attrs, parent) => {
    const e = document.createElementNS(SVG, tag);
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
    parent?.append(e);
    return e;
  };
  const pathData = points => `M${points.map(p => `${p.x.toFixed(2)} ${p.y.toFixed(2)}`).join('L')}Z`;
  const sameOn = (a, b) => JSON.stringify([a.road, a.intersection, a.approach, a.incoming, a.movement, a.lane]) === JSON.stringify([b.road, b.intersection, b.approach, b.incoming, b.movement, b.lane]);
  const inside = (p, ring) => {
    let hit = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const a = ring[i], b = ring[j];
      if ((a.y > p.y) !== (b.y > p.y) && p.x < (b.x - a.x) * (p.y - a.y) / (b.y - a.y) + a.x) hit = !hit;
    }
    return hit;
  };

  // A piece's outline (sheet pixels).
  function strip(sheet, surface) {
    if (surface.on?.road != null) {
      const road = sheet.roads.find(r => r.id === surface.on.road);
      return road && surface.on.lane < road.lanes ? app.roadEditor.laneStrip(sheet, road, surface.on.lane, surface.from, surface.to, surface.color) : [];
    }
    return app.markings?.surfaceStrip?.(sheet, surface.on, surface.from, surface.to) ?? [];
  }
  const feet = (sheet, surface) => app.markings?.surfaceFeet?.(sheet, surface) ?? 0;
  // A piece's run (same span, travel order) and its placement (same group).
  const spanOf = (sheet, surface) => surface.span ? (sheet.surfaces ?? []).filter(s => s.span === surface.span).sort((a, b) => (a.order ?? 0) - (b.order ?? 0)) : [surface];
  const groupOf = (sheet, surface) => surface.group ? (sheet.surfaces ?? []).filter(s => s.group === surface.group) : spanOf(sheet, surface);
  // Intersection pieces exist while their lane track does.
  const valid = (sheet, surface) => surface.on?.road != null || Boolean(app.markings?.surfaceLane?.(sheet, surface.on));

  // Draws one intersection's pieces (approach lanes and movements) under its
  // edge lines. Patterns run along the whole run, as on roads.
  function drawIntersection(sheet, item, parent) {
    const C = app.markingCatalog, ppf = 12 / sheet.inchesPerPixel;
    for (const surface of sheet.surfaces ?? []) {
      if (surface.on?.intersection !== item.id || !valid(sheet, surface)) continue;
      const span = spanOf(sheet, surface), lengths = span.map(s => feet(sheet, s));
      const before = lengths.slice(0, span.indexOf(surface)).reduce((a, b) => a + b, 0), total = lengths.reduce((a, b) => a + b, 0);
      const own = feet(sheet, surface), found = app.markings.surfaceLane(sheet, surface.on), length = found.track.length;
      for (const [p0, p1] of C.stretches(surface.pattern === 'conflict' ? 'solid' : surface.pattern, total, 0)) {
        const s0 = Math.max(0, p0 - before), s1 = Math.min(own, p1 - before);
        if (s1 <= s0) continue;
        const from = surface.from + s0 * ppf / length, to = surface.from + s1 * ppf / length;
        const ring = app.markings.surfaceStrip(sheet, surface.on, from, to);
        if (ring.length > 2) svg('path', { d: pathData(ring.map(p => app.itemTransform.apply(surface, p))), fill: C.SURFACE[surface.color] ?? C.SURFACE.green, class: 'laneSurface', 'data-surface': surface.id }, parent);
      }
    }
  }

  // The lanes a route segment covers: its own, or with Shift every travel
  // lane going that way (bike facilities excluded); through an intersection,
  // every movement between the same two approaches, over the same stretch.
  function lanesFor(sheet, segment, all) {
    const on = segment.on;
    if (!all) return [{ on, from: segment.from, to: segment.to }];
    if (on.road != null) {
      const road = sheet.roads.find(r => r.id === on.road);
      return Array.from({ length: road.lanes }, (_, lane) => lane).filter(lane => !BIKE.includes(road.laneTypes?.[lane]?.type))
        .map(lane => ({ on: { road: on.road, lane }, from: segment.from, to: segment.to }));
    }
    const M = app.markings, track = segment.track;
    if (on.movement == null) return track.lanes.map((id, k) => ({ id, k })).filter(({ k }) => !BIKE.includes(track.laneDetails?.[k]?.type))
      .map(({ id }) => ({ on: { ...on, lane: id }, from: segment.from, to: segment.to }));
    const item = sheet.intersections.find(i => i.id === on.intersection), m = item?.movements.find(x => x.id === on.movement);
    if (!m) return [{ on, from: segment.from, to: segment.to }];
    const a = M.surfacePoint(sheet, on, segment.from), b = M.surfacePoint(sheet, on, segment.to);
    return item.movements.filter(x => x.from === m.from && x.to === m.to).map(x => {
      const other = { intersection: item.id, movement: x.id, lane: x.id };
      if (x.id === m.id) return { on, from: segment.from, to: segment.to };
      const from = M.surfaceProject(sheet, other, a), to = M.surfaceProject(sheet, other, b);
      return from != null && to != null && to > from ? { on: other, from, to } : null;
    }).filter(Boolean);
  }
  // Pieces for a route. `keep` reuses a run's span (or a placement's group).
  function build(sheet, route, style, all, keep = {}) {
    const spans = new Map(), group = all ? keep.group ?? crypto.randomUUID() : undefined;
    let first = null;
    const pieces = route.filter(s => s.to - s.from > 1e-4).flatMap((segment, order) => lanesFor(sheet, segment, all).map((lane, k) => {
      const key = all ? k : 'route';
      if (!spans.has(key)) spans.set(key, !all && keep.span ? keep.span : crypto.randomUUID());
      const piece = { id: crypto.randomUUID(), span: spans.get(key), order, ...(group ? { group } : {}), on: lane.on, from: lane.from, to: lane.to, color: style.color, pattern: style.pattern };
      if (!first && sameOn(lane.on, segment.on)) first = piece;
      return piece;
    }));
    return { pieces, first: first ?? pieces[0] ?? null };
  }

  document.addEventListener('DOMContentLoaded', () => {
    const sheets = app.sheets, C = app.markingCatalog;
    const get = id => document.getElementById(id);
    const workspace = get('workspace'), panel = get('markingsEditor');
    const overlay = document.createElement('div');
    overlay.className = 'markingOverlay surfaceOverlay';
    sheets.addOverlay(overlay);
    let selected = null, drag = null, frame = 0;

    const item = () => C.find(app.markings?.draftType?.());
    const active = () => !panel.hidden && app.markings?.tab() === 'lateral' && item()?.kind === 'surface' && Boolean(sheets.selected?.inchesPerPixel);
    const tell = text => { const status = get('markingStatus'); if (status) status.textContent = text; };
    const current = () => (active() && selected && sheets.selected?.surfaces?.find(s => s.id === selected)) || null;
    const anchor = point => app.markings.surfaceAnchor(sheets.selected, point);
    const pointOf = event => sheets.toImage(event.clientX, event.clientY);
    const nameOf = s => s.color === 'red' ? 'Red bus lane' : 'Green bike lane';
    function hitAt(point) {
      const sheet = sheets.selected;
      for (const surface of [...(sheet?.surfaces ?? [])].reverse()) {
        if (!valid(sheet, surface)) continue;
        const ring = strip(sheet, surface).map(p => app.itemTransform.apply(surface, p));
        if (ring.length > 2 && inside(point, ring)) return surface;
      }
      return null;
    }
    // The selected run's two ends, as anchors.
    function ends(surface) {
      const run = spanOf(sheets.selected, surface), first = run[0], last = run.at(-1);
      return { start: { on: first.on, f: first.from }, end: { on: last.on, f: last.to } };
    }
    function select(id) {
      selected = id;
      refresh();
      app.selection?.editorChanged?.();
    }
    function refresh() {
      if (drag?.handle) return;
      overlay.replaceChildren();
      const sheet = sheets.selected;
      if (!active()) return;
      const root = svg('svg', { 'aria-hidden': 'true' }, overlay);
      const view = svg('g', { transform: `translate(${sheet.view.x} ${sheet.view.y}) scale(${sheet.view.scale})` }, root);
      const color = C.SURFACE[item().color];
      for (const piece of drag?.preview ?? []) {
        const ring = strip(sheet, piece);
        if (ring.length > 2) svg('path', { d: pathData(ring), fill: color, opacity: '0.6', stroke: '#ffdf00', 'stroke-width': '2', 'vector-effect': 'non-scaling-stroke' }, view);
      }
      const surface = current();
      if (!surface) return;
      for (const piece of groupOf(sheet, surface)) {
        const ring = strip(sheet, piece).map(p => app.itemTransform.apply(piece, p));
        if (ring.length > 2) svg('path', { d: pathData(ring), fill: 'none', stroke: '#ffdf00', 'stroke-width': '2', 'vector-effect': 'non-scaling-stroke' }, view);
      }
      const { start, end } = ends(surface);
      for (const [which, at] of [['start', start], ['end', end]]) {
        const p = app.markings.surfacePoint(sheet, at.on, at.f);
        if (!p) continue;
        const s = sheets.toScreen(app.itemTransform.apply(surface, p)), b = document.createElement('button');
        b.type = 'button'; b.className = 'markingHandle surfaceEnd'; b.dataset.end = which;
        b.setAttribute('aria-label', `${nameOf(surface)} ${which}. Drag along the lane, or use the arrow keys (Shift for 10 ft); Delete removes it.`);
        b.title = `${nameOf(surface)} ${which}`;
        Object.assign(b.style, { left: `${s.x}px`, top: `${s.y}px` });
        overlay.append(b);
      }
    }
    function commit(message) {
      const sheet = sheets.selected;
      app.roadEditor.render();
      sheets.save(sheet);
      app.history.record();
      refresh();
      if (message) tell(message);
    }
    // Moves one end of the selected run to `at`, re-routing between the ends.
    // Returns false (and changes nothing) when no lane route joins them.
    function moveEnd(which, at, base = drag?.base) {
      const sheet = sheets.selected, surface = current();
      if (!surface) return false;
      const fixed = ends(surface)[which === 'start' ? 'end' : 'start'];
      const route = which === 'start' ? app.markings.surfaceRoute(sheet, at, fixed) : app.markings.surfaceRoute(sheet, fixed, at);
      if (!route) return false;
      const old = groupOf(sheet, surface), all = Boolean(surface.group);
      const made = build(sheet, route, surface, all, { span: surface.span ?? crypto.randomUUID(), group: surface.group });
      if (!made.pieces.length) return false;
      // Keep any move and other properties the pieces carried.
      const extra = Object.fromEntries(Object.entries(base ?? surface).filter(([k]) => !['id', 'span', 'order', 'group', 'on', 'from', 'to'].includes(k)));
      for (const p of made.pieces) Object.assign(p, extra);
      sheet.surfaces = [...sheet.surfaces.filter(s => !old.includes(s)), ...made.pieces];
      selected = made.first.id;
      return true;
    }
    function draw() {
      cancelAnimationFrame(frame); frame = 0;
      app.roadEditor.render();
      if (drag?.handle) {
        const surface = current(), at = surface && ends(surface)[drag.end];
        const p = at && app.markings.surfacePoint(sheets.selected, at.on, at.f);
        if (p) { const s = sheets.toScreen(app.itemTransform.apply(surface, p)); Object.assign(drag.handle.style, { left: `${s.x}px`, top: `${s.y}px` }); }
      }
    }

    // Placing: press on a lane and drag to where it ends. A click selects
    // the colored pavement under the pointer instead.
    workspace.addEventListener('pointerdown', event => {
      if (!active() || event.button !== 0 || !event.isPrimary) return;
      if (event.target.closest('.markingOverlay button')) return;
      const point = pointOf(event), at = anchor(point), hit = hitAt(point);
      if (!at && !hit) return;   // off the lanes a drag pans
      event.preventDefault(); event.stopImmediatePropagation();
      drag = { pointer: event.pointerId, x: event.clientX, y: event.clientY, start: at, hit, moved: false, all: event.shiftKey, preview: null };
      workspace.setPointerCapture(event.pointerId);
    }, true);
    workspace.addEventListener('pointermove', event => {
      if (!active()) return;
      if (!drag || drag.handle || event.pointerId !== drag.pointer) {
        if (!drag) workspace.classList.toggle('markingPlacing', Boolean(anchor(pointOf(event))));
        return;
      }
      event.preventDefault(); event.stopImmediatePropagation();
      if (!drag.moved && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) <= CLICK_PIXELS) return;
      drag.moved = true;
      if (!drag.start) return;
      drag.all = drag.all || event.shiftKey;
      const at = anchor(pointOf(event)), route = at && app.markings.surfaceRoute(sheets.selected, drag.start, at);
      if (route) { drag.route = route; drag.preview = build(sheets.selected, route, item(), drag.all).pieces; }
      tell(route ? 'Release where it ends. Hold Shift for all lanes.' : 'Drag along this lane, or a lane it connects to.');
      refresh();
    }, true);
    workspace.addEventListener('pointerup', event => {
      if (!drag || drag.handle || event.pointerId !== drag.pointer) return;
      const d = drag, sheet = sheets.selected;
      drag = null;
      if (workspace.hasPointerCapture(event.pointerId)) workspace.releasePointerCapture(event.pointerId);
      if (!d.moved) {
        if (d.hit) { select(d.hit.id); tell(`${nameOf(d.hit)} selected. Drag its ends to move them; Delete removes it.`); }
        else { select(null); tell('Drag along a lane from where the colored pavement starts to where it ends.'); }
        return;
      }
      if (!d.route) { refresh(); return tell('Drag along a lane, or a lane it connects to.'); }
      const kind = item(), made = build(sheet, d.route, kind, d.all);
      if (!made.pieces.length) return refresh();
      (sheet.surfaces ??= []).push(...made.pieces);
      selected = made.first.id;
      commit(`${kind.name} added. Drag its ends to adjust, or drag along another lane to add more.`);
      app.selection?.editorChanged?.();
    }, true);
    workspace.addEventListener('pointercancel', event => {
      if (!drag || drag.handle || event.pointerId !== drag.pointer) return;
      drag = null; refresh();
    }, true);

    // End handles.
    overlay.addEventListener('pointerdown', event => {
      const handle = event.target.closest('button[data-end]');
      if (!handle || event.button !== 0 || !current()) return;
      event.preventDefault(); event.stopPropagation();
      const sheet = sheets.selected;
      drag = { pointer: event.pointerId, handle, end: handle.dataset.end, before: structuredClone(sheet.surfaces), base: structuredClone(current()), selectedBefore: selected, moved: false };
      handle.setPointerCapture(event.pointerId);
      handle.focus({ preventScroll: true });
    });
    overlay.addEventListener('pointermove', event => {
      if (!drag?.handle || event.pointerId !== drag.pointer) return;
      const at = anchor(pointOf(event));
      if (at && moveEnd(drag.end, at)) {
        drag.moved = true;
        frame ||= requestAnimationFrame(draw);
      }
    });
    const endDrag = (event, cancel) => {
      if (!drag?.handle || event.pointerId !== drag.pointer) return;
      const d = drag;
      drag = null;
      if (d.handle.hasPointerCapture(event.pointerId)) d.handle.releasePointerCapture(event.pointerId);
      cancelAnimationFrame(frame); frame = 0;
      if (cancel && d.moved) { sheets.selected.surfaces = d.before; selected = d.selectedBefore; app.roadEditor.render(); refresh(); }
      else if (d.moved) commit('Colored pavement moved.');
      else refresh();
      overlay.querySelector(`button[data-end="${d.end}"]`)?.focus({ preventScroll: true });
    };
    overlay.addEventListener('pointerup', event => endDrag(event, false));
    overlay.addEventListener('pointercancel', event => endDrag(event, true));
    // Arrow keys move a focused end along its lane (1 ft, Shift 10 ft);
    // Up/Right go with traffic.
    overlay.addEventListener('keydown', event => {
      const handle = event.target.closest('button[data-end]'), surface = current();
      if (!handle || !surface) return;
      const step = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1 }[event.key];
      if (step) {
        event.preventDefault(); event.stopPropagation();
        const sheet = sheets.selected, at = ends(surface)[handle.dataset.end], found = app.markings.surfaceLane(sheet, at.on);
        if (!found) return;
        const f = Math.max(0, Math.min(1, at.f + step * (event.shiftKey ? 10 : 1) * (12 / sheet.inchesPerPixel) / found.track.length));
        if (moveEnd(handle.dataset.end, { on: at.on, f }, surface)) {
          commit('Colored pavement moved.');
          overlay.querySelector(`button[data-end="${handle.dataset.end}"]`)?.focus({ preventScroll: true });
        }
      }
    });
    document.addEventListener('keydown', event => {
      if (!active() || event.target.closest?.('input, textarea, select')) return;
      if (event.key === 'Escape' && drag && !drag.handle) {
        event.preventDefault(); event.stopImmediatePropagation();
        drag = null; refresh(); tell('Colored pavement canceled.');
      } else if (event.key === 'Escape' && current()) {
        event.preventDefault(); event.stopImmediatePropagation();
        select(null);
      } else if ((event.key === 'Delete' || event.key === 'Backspace') && current()) {
        event.preventDefault(); event.stopImmediatePropagation();
        const sheet = sheets.selected, old = groupOf(sheet, current());
        sheet.surfaces = sheet.surfaces.filter(s => !old.includes(s));
        selected = null;
        commit('Colored pavement removed.');
        app.selection?.editorChanged?.();
      }
    }, true);
    document.addEventListener('sheetview', refresh);
    for (const event of ['sheetchange', 'sheethistory']) document.addEventListener(event, () => {
      if (drag?.handle) return;
      drag = null;
      if (selected && !sheets.selected?.surfaces?.some(s => s.id === selected)) selected = null;
      refresh();
    });
    new MutationObserver(() => { if (panel.hidden) { drag = null; selected = null; } refresh(); }).observe(panel, { attributes: true, attributeFilter: ['hidden'] });
    // Choosing another colored pavement item restyles the selected one.
    app.surfaces = {
      strip, drawIntersection, valid, refresh, hitAt,
      selectedItem: () => current() ? { kind: 'surfaces', id: selected } : null,
      restyle(kind) {
        const surface = current();
        if (!surface) return false;
        for (const piece of groupOf(sheets.selected, surface)) Object.assign(piece, { color: kind.color, pattern: kind.pattern });
        commit(`${kind.name} applied.`);
        return true;
      },
      // Opens a piece in the Markings panel, selected with its end handles.
      focus(id) {
        const surface = sheets.selected?.surfaces?.find(s => s.id === id);
        if (!surface) return;
        app.showEditor?.('markingsEditor'); app.markings?.showTab?.('lateral');
        const kind = C.catalog.find(k => k.kind === 'surface' && k.color === surface.color && k.pattern === surface.pattern) ?? C.catalog.find(k => k.kind === 'surface' && k.color === surface.color);
        if (kind) app.markings.setDraftType(kind.id);
        select(id);
      },
      diagnostics: () => ({ selected, dragging: Boolean(drag) }),
    };
  });
})();
