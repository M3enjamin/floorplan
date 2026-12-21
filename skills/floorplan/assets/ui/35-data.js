// Data view: a project's database tables and the links between them, from graph.entities (the project's
// floorplan/entities.json, checked by scripts/lib/entities.mjs). It draws over the map in its own layer, with
// the ELK engine already in the page, and talks to the viewer only through window.Floorplan.
(() => {
  const SC = window.Floorplan;
  if (!SC) return;
  const E = SC.graph.entities;
  if (!E?.entities?.length || typeof ELK === 'undefined') return;
  const { h, hk, iconI } = SC;
  const NS = 'http://www.w3.org/2000/svg';

  const style = document.createElement('style');
  style.textContent = `
#data-view { position: absolute; inset: 0; z-index: 4; background-color: var(--bg); background-image: radial-gradient(var(--grid) 1px, transparent 1px); background-size: 24px 24px; display: none; }
#data-view.open { display: block; }
#dv-svg { width: 100%; height: 100%; display: block; cursor: grab; user-select: none; touch-action: none; }
#dv-svg.dragging { cursor: grabbing; }
#dv-bar { position: absolute; top: calc(var(--hh, 64px) + 8px); left: 16px; right: 16px; display: flex; align-items: center; gap: 8px; padding: 6px; border-radius: 16px; z-index: 2; flex-wrap: wrap; }
body:not(.no-panel) #dv-bar { right: calc(var(--panel-w) + 32px); }
#dv-bar .dv-crumbs { display: flex; align-items: center; gap: 4px; font-size: 14px; min-width: 0; flex: 1; }
#dv-bar .dv-crumbs button { border: 0; background: none; color: var(--text-2); font: inherit; padding: 4px 6px; border-radius: 8px; cursor: pointer; }
#dv-bar .dv-crumbs button:hover { background: rgba(var(--ink), .07); color: var(--text); }
#dv-bar .dv-crumbs b { font-weight: 600; padding: 4px 6px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
#dv-bar .dv-crumbs .sep { color: var(--text-4); }
#dv-zoom { position: absolute; left: 16px; bottom: 16px; display: flex; gap: 2px; padding: 4px; border-radius: 14px; z-index: 2; }
#dv-zoom button { width: 32px; height: 32px; border: 0; border-radius: 10px; background: none; color: var(--text-2); cursor: pointer; display: grid; place-items: center; }
#dv-zoom button:hover { background: rgba(var(--ink), .07); color: var(--text); }
#dv-zoom svg, #dv-bar svg.i { width: 16px; height: 16px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
.dv-node foreignObject { overflow: visible; }
.dv-node .card { cursor: pointer; padding: 14px 16px; gap: 6px; }
.dv-node:hover .card { background: var(--surface-hover); transform: translateY(-2px); box-shadow: 0 1px 0 rgba(var(--ink), .05) inset, var(--shadow-lift); }
.dv-node.sel .card { background: var(--surface-hover); box-shadow: 0 0 0 1.5px rgba(var(--ink), .5), 0 0 0 6px rgba(var(--ink), .05), var(--shadow-lift); }
.dv-edge path { fill: none; stroke: currentColor; stroke-width: 1.5; }
.dv-edge { color: var(--text-4); }
.dv-elabel { font-family: var(--mono); font-size: 11px; fill: var(--text-2); paint-order: stroke; stroke: var(--bg); stroke-width: 4px; stroke-linejoin: round; }
`;
  document.head.appendChild(style);

  // ---------- model ----------
  function buildModel(E) {
    const byId = new Map(E.entities.map((e) => [e.id, e]));
    const count = new Map();
    for (const e of E.entities) count.set(e.group, (count.get(e.group) || 0) + 1);
    const groups = E.groups.filter((g) => count.get(g.id)).map((g) => ({ ...g, count: count.get(g.id) }));
    const rels = E.relations.map((r, i) => ({
      i, from: r.from.entity, to: r.to.entity || null, external: r.to.external || null,
      fromCols: r.from.columns || [], toCols: r.to.columns || [], kind: r.kind,
      parents: r.card?.parents || '', children: r.card?.children || '', note: r.note || '', stats: r.stats || [],
    }));
    const pair = new Map();
    for (const r of rels) {
      if (!r.to) continue;
      const a = byId.get(r.to).group, b = byId.get(r.from).group; // parent's group → child's group
      if (a === b) continue;
      const k = a + '\u0000' + b;
      pair.set(k, (pair.get(k) || 0) + 1);
    }
    const groupLinks = [...pair].map(([k, count]) => { const [a, b] = k.split('\u0000'); return { a, b, count }; });
    return { byId, groups, rels, groupLinks };
  }
  const model = buildModel(E);
  const groupOf = new Map(model.groups.map((g) => [g.id, g]));

  // ---------- layout and drawing ----------
  const elk = new ELK();
  async function layout({ nodes, edges }, options = {}) {
    return elk.layout({
      id: 'root',
      layoutOptions: {
        'elk.algorithm': 'layered', 'elk.direction': 'DOWN',
        'elk.spacing.nodeNode': '36', 'elk.layered.spacing.nodeNodeBetweenLayers': '80',
        'elk.spacing.edgeLabel': '4', 'elk.layered.spacing.edgeNodeBetweenLayers': '24',
        'elk.edgeRouting': 'SPLINES', 'elk.layered.nodePlacement.strategy': 'BRANDES_KOEPF',
        ...options,
      },
      children: nodes,
      edges: edges.map((e) => ({ id: e.id, sources: [e.source], targets: [e.target], labels: e.labels || [] })),
    });
  }
  const pathOf = (e) => {
    const s = e.sections?.[0];
    if (!s) return '';
    const pts = [s.startPoint, ...(s.bendPoints || []), s.endPoint];
    return 'M' + pts.map((p) => `${p.x},${p.y}`).join(' L');
  };
  function draw(vp, laid, { nodeHtml, nodeClass = () => '', edgeClass = () => '', edgeAttrs = () => '', onNode }) {
    let out = '';
    for (const e of laid.edges || []) {
      out += `<g class="dv-edge ${edgeClass(e)}" data-e="${hk(e.id)}"><path d="${pathOf(e)}" ${edgeAttrs(e)}/>`;
      for (const l of e.labels || []) out += `<text class="dv-elabel" x="${l.x + l.width / 2}" y="${l.y + l.height - 3}" text-anchor="middle">${h(l.text)}</text>`;
      out += '</g>';
    }
    for (const n of laid.children || []) {
      out += `<g class="dv-node ${nodeClass(n.id)}" data-id="${hk(n.id)}" transform="translate(${n.x},${n.y})"><foreignObject width="${n.width}" height="${n.height}"><div xmlns="http://www.w3.org/1999/xhtml" style="width:100%;height:100%">${nodeHtml(n.id)}</div></foreignObject></g>`;
    }
    vp.innerHTML = out;
    vp.querySelectorAll('.dv-node').forEach((g) => g.addEventListener('click', (ev) => { ev.stopPropagation(); if (!view.moved) onNode?.(g.dataset.id); }));
    const xs = (laid.children || []).flatMap((n) => [n.x, n.x + n.width]), ys = (laid.children || []).flatMap((n) => [n.y, n.y + n.height]);
    bounds = xs.length ? { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) } : null;
  }

  // ---------- overlay ----------
  const stage = document.getElementById('stage') || document.body;
  const root = document.createElement('div');
  root.id = 'data-view';
  root.setAttribute('role', 'region');
  root.setAttribute('aria-label', 'Database tables');
  root.innerHTML = `<svg id="dv-svg"><defs></defs><g id="dv-vp"></g></svg>
<div id="dv-bar" class="glass"><button class="btn icon" id="dv-back" title="Back (Escape)" aria-label="Back">${iconI('left')}</button><nav class="dv-crumbs"></nav><span class="dv-tools"></span><button class="btn icon" id="dv-close" title="Close the data view" aria-label="Close">${iconI('x')}</button></div>
<div id="dv-zoom" class="glass"><button id="dv-zo" title="Zoom out (−)"><svg viewBox="0 0 24 24"><path d="M5 12h14"/></svg></button><button id="dv-fit" title="Fit (F)">${iconI('fit')}</button><button id="dv-zi" title="Zoom in (+)"><svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg></button></div>`;
  stage.appendChild(root);
  const svg = root.querySelector('#dv-svg'), vp = root.querySelector('#dv-vp');
  const state = { level: 'overview', group: null, entity: null };
  let bounds = null;
  const view = { x: 0, y: 0, k: 1, moved: false };
  const apply = () => vp.setAttribute('transform', `translate(${view.x},${view.y}) scale(${view.k})`);

  function freeRect() {
    const r = root.getBoundingClientRect();
    const bar = root.querySelector('#dv-bar').getBoundingClientRect();
    const panelOpen = !document.body.classList.contains('no-panel') && innerWidth > 700;
    const right = panelOpen ? (document.getElementById('panel')?.offsetWidth || 360) + 32 : 0;
    const top = bar.bottom - r.top + 16;
    return { x: 16, y: top, w: Math.max(200, r.width - right - 32), h: Math.max(140, r.height - top - 72) };
  }
  function fit() {
    if (!bounds) return;
    const a = freeRect();
    const k = Math.min(1.1, a.w / (bounds.w + 40), a.h / (bounds.h + 40));
    view.k = Math.max(0.1, k);
    view.x = a.x + (a.w - bounds.w * view.k) / 2 - bounds.x * view.k;
    view.y = a.y + (a.h - bounds.h * view.k) / 2 - bounds.y * view.k;
    apply();
  }
  function zoomAt(f, cx, cy) {
    const r = svg.getBoundingClientRect();
    if (cx == null) { const a = freeRect(); cx = a.x + a.w / 2; cy = a.y + a.h / 2; } else { cx -= r.left; cy -= r.top; }
    const k = Math.min(3, Math.max(0.08, view.k * f));
    view.x = cx - (cx - view.x) * (k / view.k); view.y = cy - (cy - view.y) * (k / view.k); view.k = k;
    apply();
  }
  svg.addEventListener('wheel', (ev) => { ev.preventDefault(); zoomAt(Math.exp(-ev.deltaY * (ev.ctrlKey ? 0.01 : 0.0018)), ev.clientX, ev.clientY); }, { passive: false });
  let drag = null;
  svg.addEventListener('pointerdown', (ev) => { if (ev.button !== 0) return; drag = { x: ev.clientX, y: ev.clientY, vx: view.x, vy: view.y }; view.moved = false; });
  window.addEventListener('pointermove', (ev) => {
    if (!drag) return;
    const dx = ev.clientX - drag.x, dy = ev.clientY - drag.y;
    if (!view.moved && Math.hypot(dx, dy) < 4) return;
    view.moved = true; svg.classList.add('dragging');
    view.x = drag.vx + dx; view.y = drag.vy + dy; apply();
  });
  window.addEventListener('pointerup', () => { drag = null; svg.classList.remove('dragging'); setTimeout(() => { view.moved = false; }, 0); });
  root.querySelector('#dv-zi').onclick = () => zoomAt(1.25);
  root.querySelector('#dv-zo').onclick = () => zoomAt(0.8);
  root.querySelector('#dv-fit').onclick = fit;
  root.querySelector('#dv-close').onclick = () => closeData();
  root.querySelector('#dv-back').onclick = () => back();

  function renderCrumbs() {
    const c = root.querySelector('.dv-crumbs');
    const parts = [`<button data-c="top">${h(E.title)}</button>`];
    if (state.group) parts.push('<span class="sep">›</span>', `<b>${h(groupOf.get(state.group)?.label || state.group)}</b>`);
    else parts[0] = `<b>${h(E.title)}</b>`;
    c.innerHTML = parts.join('');
    c.querySelector('[data-c="top"]')?.addEventListener('click', () => openData({}));
    root.querySelector('#dv-back').style.display = state.level === 'overview' ? 'none' : '';
  }

  // ---------- level 1: the groups ----------
  const plural = (n, one, many = one + 's') => `${n.toLocaleString()} ${n === 1 ? one : many}`;
  async function renderOverview() {
    const nodes = model.groups.map((g) => ({ id: g.id, width: 280, height: g.summary ? 132 : 96 }));
    const edges = model.groupLinks.map((l, i) => ({ id: 'g' + i, source: l.a, target: l.b, labels: [{ id: 'gl' + i, text: plural(l.count, 'link'), width: 8 + 7 * plural(l.count, 'link').length, height: 16 }] }));
    const laid = await layout({ nodes, edges });
    draw(vp, laid, {
      nodeHtml: (id) => { const g = groupOf.get(id); return `<div class="card"><div class="head"><div class="ico" style="--c:var(--n-data)">${SC.icon('data')}</div><div class="title">${h(g.label)}</div></div>${g.summary ? `<div class="desc">${h(g.summary)}</div>` : ''}<div class="foot"><span class="meta">${plural(g.count, 'table')}</span></div></div>`; },
      onNode: (id) => openData({ group: id }),
    });
    fit();
  }

  // ---------- level 2: one group (filled in by renderGroup) ----------
  async function renderGroup(groupId) {
    const list = E.entities.filter((e) => e.group === groupId);
    const laid = await layout({ nodes: list.map((e) => ({ id: e.id, width: 220, height: 84 })), edges: [] });
    draw(vp, laid, { nodeHtml: (id) => `<div class="card"><div class="title mono">${h(model.byId.get(id).label)}</div></div>` });
    fit();
  }

  // ---------- opening, closing, Escape ----------
  let btn = null;
  const isOpen = () => root.classList.contains('open');
  async function openData(target = {}, { push = true } = {}) {
    const group = target.entity && model.byId.has(target.entity) ? model.byId.get(target.entity).group : groupOf.has(target.group) ? target.group : null;
    state.level = group ? 'group' : 'overview'; state.group = group; state.entity = group && model.byId.has(target.entity) ? target.entity : null;
    root.classList.add('open'); btn?.classList.add('on');
    SC.closeMenus?.();
    renderCrumbs();
    if (push) writeHash();
    if (state.level === 'overview') await renderOverview(); else await renderGroup(state.group, state.entity);
  }
  function closeData({ push = true } = {}) {
    if (!isOpen()) return;
    root.classList.remove('open'); btn?.classList.remove('on');
    state.level = 'overview'; state.group = null; state.entity = null;
    if (push) writeHash();
  }
  function back() { if (state.level === 'group') openData({}); else closeData(); }

  // the view's place goes in the URL next to the map's own (v=, s=): #…&data=GROUP or data=GROUP/ENTITY
  function writeHash() {
    const p = new URLSearchParams(location.hash.slice(1));
    if (isOpen()) p.set('data', state.entity ? `${state.group}/${state.entity}` : state.group || '');
    else p.delete('data');
    const s = p.toString();
    try { if (location.hash.slice(1) !== s) history.pushState(null, '', s ? '#' + s : location.pathname + location.search); } catch {}
  }
  function readHash() {
    const p = new URLSearchParams(location.hash.slice(1));
    if (!p.has('data')) return null;
    const v = p.get('data') || '';
    const cut = v.indexOf('/');
    return cut < 0 ? { group: v } : { group: v.slice(0, cut), entity: v.slice(cut + 1) };
  }
  window.addEventListener('popstate', () => { const t = readHash(); if (t) openData(t, { push: false }); else closeData({ push: false }); });

  // while the view is open, keys belong to it, not to the map underneath
  window.addEventListener('keydown', (ev) => {
    if (!isOpen()) return;
    const typing = ev.target.tagName === 'INPUT' || ev.target.tagName === 'TEXTAREA';
    if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); if (typing) ev.target.blur(); else back(); return; }
    if (typing) return;
    if (ev.key === 'f' || ev.key === 'F') fit();
    else if (ev.key === '=' || ev.key === '+') zoomAt(1.2);
    else if (ev.key === '-') zoomAt(0.83);
    else if (ev.key === 'Backspace') back();
    else if (ev.key !== 'Enter' && !ev.key.startsWith('Arrow')) return; // the rest (P for details, / for search) still reach the map
    ev.preventDefault(); ev.stopPropagation();
  }, true);

  btn = SC.addHeaderButton({ id: 'data-btn', label: 'Data', icon: 'data', title: 'Database tables and how they link', onClick: () => (isOpen() ? closeData() : openData({})) });
  SC.on('ready', () => { const t = readHash(); if (t) openData(t, { push: false }); });
})();
