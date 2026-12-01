/* Measure (toolbar, icon only, right of Select): click one point and then the
   next, or press and drag, to measure the distance between them. Points snap
   to road pavement edges and corners (as medians do: shoulders, intersection
   curbs, gores, medians) and to lane and edge lines; Shift holds the line to
   45° steps. Each measurement stays on the sheet, drawn over it on screen
   (never in downloads), until removed or hidden with Settings › Show
   measurements. Stored per sheet as `measurements: [{ id, a: { x, y },
   b: { x, y }, unit }]` (sheet pixels; unit ft, ft-in, in, yd, mi, m or
   km), saved, undoable, cleared by Clear all, and kept in project JSON. */
(() => {
  const SVG = 'http://www.w3.org/2000/svg';
  const CLICK_PIXELS = 5, SNAP_PIXELS = 10;
  const UNITS = {
    ft: { feet: 1, digits: 1, suffix: ' ft' },
    'ft-in': { feet: 1 },
    in: { feet: 1 / 12, digits: 1, suffix: ' in' },
    yd: { feet: 3, digits: 2, suffix: ' yd' },
    mi: { feet: 5280, digits: 3, suffix: ' mi' },
    m: { feet: 1 / 0.3048, digits: 2, suffix: ' m' },
    km: { feet: 1000 / 0.3048, digits: 3, suffix: ' km' },
  };
  // A length in feet written in a unit.
  function format(feet, unit = 'ft') {
    if (unit === 'ft-in') {
      let whole = Math.floor(feet), inches = Math.round((feet - whole) * 12);
      if (inches === 12) { whole += 1; inches = 0; }
      return `${whole.toLocaleString()}′ ${inches}″`;
    }
    const u = UNITS[unit] ?? UNITS.ft;
    return `${(feet / u.feet).toLocaleString(undefined, { minimumFractionDigits: u.digits, maximumFractionDigits: u.digits })}${u.suffix}`;
  }
  // The point at 45° steps from `a` nearest the pointer.
  function constrain(a, p) {
    const angle = Math.round(Math.atan2(p.y - a.y, p.x - a.x) / (Math.PI / 4)) * (Math.PI / 4);
    const u = { x: Math.cos(angle), y: Math.sin(angle) }, d = Math.max(0, (p.x - a.x) * u.x + (p.y - a.y) * u.y);
    return { x: a.x + u.x * d, y: a.y + u.y * d };
  }
  if (typeof module === 'object') module.exports = { format, constrain, UNITS };
  if (typeof window === 'undefined') return;
  const app = window.StripeMaker ??= {};
  const svg = (tag, attrs, parent) => {
    const e = document.createElementNS(SVG, tag);
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
    parent?.append(e);
    return e;
  };

  document.addEventListener('DOMContentLoaded', () => {
    const sheets = app.sheets, settings = app.settings;
    const get = id => document.getElementById(id);
    const workspace = get('workspace'), panel = get('measureEditor'), unitField = get('measureUnit');
    const overlay = document.createElement('div');
    overlay.className = 'markingOverlay measureOverlay';
    sheets.addOverlay(overlay);
    // Redrawn on every change; a handle being dragged lives outside it so it
    // keeps its pointer capture.
    const layer = document.createElement('div');
    layer.className = 'measureLayer';
    overlay.append(layer);
    // `draft` is a measurement being made: its first point and the pointer.
    let selected = null, draft = null, drag = null, unit = 'ft';

    const active = () => !panel.hidden && Boolean(sheets.selected);
    const visible = () => active() || settings.get('showMeasurements') !== false;
    const tell = text => { get('measureStatus').textContent = text; };
    const list = () => sheets.selected?.measurements ?? [];
    const current = () => list().find(m => m.id === selected) ?? null;
    const pointOf = event => sheets.toImage(event.clientX, event.clientY);
    const feet = (a, b) => { const s = sheets.selected; return s?.inchesPerPixel ? Math.hypot(b.x - a.x, b.y - a.y) * s.inchesPerPixel / 12 : null; };
    const label = m => { const f = feet(m.a, m.b); return f == null ? 'Set the sheet scale' : format(f, m.unit ?? 'ft'); };

    // Road pavement edges and corners (the median snaps), then lane and edge
    // lines, whichever is nearer.
    function snap(point) {
      const sheet = sheets.selected;
      if (!sheet?.inchesPerPixel) return { point, snapped: false };
      const radius = SNAP_PIXELS / sheet.view.scale, found = [];
      const edge = app.roadEditor?.snapMedian?.(sheet, point);
      if (edge) found.push({ x: edge.x, y: edge.y, corner: true });
      const line = app.longitudinal?.nearestPoint?.(point, radius);
      if (line) found.push(line);
      const best = found.map(p => ({ ...p, d: Math.hypot(p.x - point.x, p.y - point.y) })).filter(p => p.d <= radius)
        .sort((a, b) => a.d - b.d)[0];
      return best ? { point: { x: best.x, y: best.y }, snapped: true } : { point, snapped: false };
    }
    // The second point: 45° steps with Shift, otherwise snapped.
    const endPoint = (a, raw, shift) => shift ? { point: constrain(a, raw), snapped: false } : snap(raw);

    function refresh() {
      layer.replaceChildren();
      const sheet = sheets.selected;
      overlay.classList.toggle('measureEditing', active());
      if (!sheet || !visible()) return;
      const root = svg('svg', { 'aria-hidden': 'true' }, layer);
      const items = [...list().map(m => ({ m, own: true })), ...(draft?.b ? [{ m: { a: draft.a, b: draft.b, unit }, own: false }] : [])];
      for (const { m, own } of items) {
        const a = sheets.toScreen(m.a), b = sheets.toScreen(m.b), chosen = own && m.id === selected && active();
        const len = Math.hypot(b.x - a.x, b.y - a.y) || 1, n = { x: -(b.y - a.y) / len * 6, y: (b.x - a.x) / len * 6 };
        const g = svg('g', { class: `measureLine${chosen ? ' selected' : ''}${own ? '' : ' draft'}` }, root);
        const d = `M${a.x} ${a.y}L${b.x} ${b.y}M${a.x - n.x} ${a.y - n.y}L${a.x + n.x} ${a.y + n.y}M${b.x - n.x} ${b.y - n.y}L${b.x + n.x} ${b.y + n.y}`;
        svg('path', { d, class: 'measureCasing' }, g);
        svg('path', { d, class: 'measureStroke' }, g);
        const text = document.createElement(own && active() ? 'button' : 'div');
        text.className = `measureLabel${chosen ? ' selected' : ''}`;
        text.textContent = label(m);
        Object.assign(text.style, { left: `${(a.x + b.x) / 2}px`, top: `${(a.y + b.y) / 2}px` });
        if (own && active()) {
          text.type = 'button'; text.dataset.measure = m.id;
          text.setAttribute('aria-label', `Measurement, ${label(m)}. Delete removes it.`);
        }
        layer.append(text);
        if (chosen) for (const end of ['a', 'b']) {
          if (drag?.handle && drag.end === end) { const p = sheets.toScreen(m[end]); Object.assign(drag.handle.style, { left: `${p.x}px`, top: `${p.y}px` }); continue; }
          const p = sheets.toScreen(m[end]), h = document.createElement('button');
          h.type = 'button'; h.className = 'markingHandle measureEnd'; h.dataset.end = end;
          h.setAttribute('aria-label', `Measurement ${end === 'a' ? 'start' : 'end'}. Drag to move it, or use the arrow keys (Shift for 10 ft).`);
          Object.assign(h.style, { left: `${p.x}px`, top: `${p.y}px` });
          layer.append(h);
        }
        // Any measurement's ends take a press too: it selects that measurement
        // and drags the end.
        else if (own && active() && !drag?.handle) for (const end of ['a', 'b']) {
          const p = sheets.toScreen(m[end]), h = document.createElement('button');
          h.type = 'button'; h.className = 'measureEnd measureEndHit'; h.dataset.end = end; h.dataset.owner = m.id; h.tabIndex = -1;
          h.setAttribute('aria-label', `Measurement ${end === 'a' ? 'start' : 'end'}, ${label(m)}. Drag to move it.`);
          Object.assign(h.style, { left: `${p.x}px`, top: `${p.y}px` });
          layer.append(h);
        }
      }
      if (draft && active()) {
        const p = sheets.toScreen(draft.a), dot = document.createElement('div');
        dot.className = 'measureDot'; Object.assign(dot.style, { left: `${p.x}px`, top: `${p.y}px` });
        layer.append(dot);
      }
      updatePanel();
    }
    function updatePanel() {
      const m = current();
      unitField.value = m?.unit ?? unit;
      get('removeMeasure').disabled = !m;
      get('removeAllMeasures').disabled = !list().length;
      get('measureReadout').textContent = m ? label(m) : draft?.b ? label({ a: draft.a, b: draft.b, unit }) : '';
    }
    function select(id) { selected = id; refresh(); }
    function commit(message) {
      const sheet = sheets.selected;
      sheets.save(sheet);
      app.history.record();
      refresh();
      if (message) tell(message);
    }
    function finish(b) {
      const sheet = sheets.selected, a = draft.a;
      draft = null;
      if (Math.hypot(b.x - a.x, b.y - a.y) * sheet.view.scale < 1) { refresh(); return tell('Click a second point to measure to.'); }
      const m = { id: crypto.randomUUID(), a: { x: a.x, y: a.y }, b: { x: b.x, y: b.y }, unit };
      (sheet.measurements ??= []).push(m);
      selected = m.id;
      commit(`Measured ${label(m)}. Click or drag to measure again.`);
    }

    // Measuring: press for the first point; drag and release for the second,
    // or release in place and click the second point.
    workspace.addEventListener('pointerdown', event => {
      if (!active() || event.button !== 0 || !event.isPrimary) return;
      if (event.target.closest('.measureOverlay button')) return;
      event.preventDefault(); event.stopImmediatePropagation();
      const raw = pointOf(event);
      drag = { pointer: event.pointerId, x: event.clientX, y: event.clientY, moved: false, second: Boolean(draft) };
      if (!draft) { draft = { a: snap(raw).point, b: null }; selected = null; }
      workspace.setPointerCapture(event.pointerId);
      refresh();
    }, true);
    workspace.addEventListener('pointermove', event => {
      if (!active() || !draft || drag?.handle) return;
      if (drag && event.pointerId !== drag.pointer) return;
      if (drag && !drag.moved && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) > CLICK_PIXELS) drag.moved = true;
      if (drag) { event.preventDefault(); event.stopImmediatePropagation(); }
      draft.b = endPoint(draft.a, pointOf(event), event.shiftKey).point;
      tell(drag?.moved ? 'Release to finish. Hold Shift for 45° steps.' : 'Click the second point. Hold Shift for 45° steps.');
      refresh();
    }, true);
    workspace.addEventListener('pointerup', event => {
      if (!drag || drag.handle || event.pointerId !== drag.pointer) return;
      const d = drag;
      drag = null;
      if (workspace.hasPointerCapture(event.pointerId)) workspace.releasePointerCapture(event.pointerId);
      if (!draft) return;
      // A drag ends where it's released; a click starts or finishes a measurement.
      if (d.moved || d.second) finish(endPoint(draft.a, pointOf(event), event.shiftKey).point);
      else { tell('Click the second point, or drag from the first. Hold Shift for 45° steps.'); refresh(); }
    }, true);
    workspace.addEventListener('pointercancel', event => { if (drag && !drag.handle && drag.pointer === event.pointerId) { drag = null; draft = null; refresh(); } }, true);

    // Selecting (label) and moving ends (handles).
    overlay.addEventListener('pointerdown', event => {
      const labelButton = event.target.closest('button[data-measure]'), handle = event.target.closest('button[data-end]');
      if (event.button !== 0 || (!labelButton && !handle)) return;
      event.preventDefault(); event.stopPropagation();
      if (labelButton) { draft = null; select(labelButton.dataset.measure); overlay.querySelector(`button[data-measure="${selected}"]`)?.focus({ preventScroll: true }); return; }
      // An end of an unselected measurement: select it and drag that end.
      if (handle.dataset.owner) { draft = null; selected = handle.dataset.owner; handle.className = 'markingHandle measureEnd'; delete handle.dataset.owner; handle.tabIndex = 0; }
      const m = current();
      if (!m) return;
      drag = { handle, end: handle.dataset.end, pointer: event.pointerId, before: { a: { ...m.a }, b: { ...m.b } }, moved: false };
      overlay.append(handle);
      handle.setPointerCapture(event.pointerId);
      handle.focus({ preventScroll: true });
      refresh();
    });
    overlay.addEventListener('pointermove', event => {
      if (!drag?.handle || event.pointerId !== drag.pointer) return;
      const m = current();
      if (!m) return;
      const other = m[drag.end === 'a' ? 'b' : 'a'];
      m[drag.end] = endPoint(other, pointOf(event), event.shiftKey).point;
      drag.moved = true;
      refresh();
    });
    const endHandle = (event, cancel) => {
      if (!drag?.handle || event.pointerId !== drag.pointer) return;
      const d = drag, m = current();
      drag = null;
      if (d.handle.hasPointerCapture(event.pointerId)) d.handle.releasePointerCapture(event.pointerId);
      d.handle.remove();
      if (cancel && m) Object.assign(m, d.before);
      if (d.moved && !cancel) commit('Measurement moved.'); else refresh();
      overlay.querySelector(`button[data-end="${d.end}"]`)?.focus({ preventScroll: true });
    };
    overlay.addEventListener('pointerup', event => endHandle(event, false));
    overlay.addEventListener('pointercancel', event => endHandle(event, true));
    overlay.addEventListener('keydown', event => {
      const handle = event.target.closest('button[data-end]'), m = current();
      const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
      if (!handle || !m || !step) return;
      event.preventDefault(); event.stopPropagation();
      const sheet = sheets.selected, px = (event.shiftKey ? 10 : 1) * (sheet.inchesPerPixel ? 12 / sheet.inchesPerPixel : 1 / sheet.view.scale);
      m[handle.dataset.end] = { x: m[handle.dataset.end].x + step[0] * px, y: m[handle.dataset.end].y + step[1] * px };
      commit('Measurement moved.');
      overlay.querySelector(`button[data-end="${handle.dataset.end}"]`)?.focus({ preventScroll: true });
    });
    function remove(all = false) {
      const sheet = sheets.selected;
      if (!sheet) return;
      sheet.measurements = all ? [] : list().filter(m => m.id !== selected);
      selected = null;
      commit(all ? 'Measurements removed.' : 'Measurement removed.');
    }
    document.addEventListener('keydown', event => {
      if (!active() || event.target.closest?.('input, textarea, select')) return;
      if (event.key === 'Escape' && (draft || current())) {
        event.preventDefault(); event.stopImmediatePropagation();
        if (draft) { draft = null; tell('Measurement canceled.'); } else selected = null;
        refresh();
      } else if ((event.key === 'Delete' || event.key === 'Backspace') && current()) {
        event.preventDefault(); event.stopImmediatePropagation();
        remove();
      }
    }, true);
    unitField.addEventListener('change', () => {
      unit = unitField.value;
      const m = current();
      if (m) { m.unit = unit; commit(); } else refresh();
    });
    get('removeMeasure').addEventListener('click', () => remove());
    get('removeAllMeasures').addEventListener('click', () => remove(true));
    document.addEventListener('sheetview', refresh);
    document.addEventListener('settingschange', event => { if (event.detail?.key === 'showMeasurements') refresh(); });
    for (const event of ['sheetchange', 'sheethistory', 'sheetlistchange', 'projectchange']) document.addEventListener(event, () => {
      if (drag?.handle) return;
      if (selected && !current()) selected = null;
      refresh();
    });
    new MutationObserver(() => {
      if (panel.hidden) { draft = null; drag = null; selected = null; }
      else tell(sheets.selected?.inchesPerPixel ? 'Click one point, then the next, or drag between them. Hold Shift for 45° steps.' : 'Set the sheet scale first (Sheets › Set Scale).');
      workspace.classList.toggle('measuring', !panel.hidden);
      refresh();
    }).observe(panel, { attributes: true, attributeFilter: ['hidden'] });
    app.measure = { refresh, format, diagnostics: () => ({ selected, draft: structuredClone(draft), unit }) };
    refresh();
  });
})();
