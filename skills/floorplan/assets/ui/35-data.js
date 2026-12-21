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
.dv-edge .dv-hit { stroke: transparent; stroke-width: 12; }
.dv-edge:hover path:not(.dv-hit) { stroke-width: 2.5; }
.dv-fk { color: var(--k-data); }
.dv-logical { color: var(--k-queue); }
.dv-logical path:not(.dv-hit) { stroke-dasharray: 6 5; }
.dv-inherit { color: var(--k-call); }
.dv-tri-s { fill: var(--bg); stroke: var(--k-call); stroke-width: 1.5; }
.dv-fk-s { stroke: var(--k-data); stroke-width: 2; } .dv-logical-s { stroke: var(--k-queue); stroke-width: 2; stroke-dasharray: 6 4; } .dv-inherit-s { stroke: var(--k-call); stroke-width: 2; }
.dv-node .card .dv-stat { font-size: 12px; color: var(--text-3); font-variant-numeric: tabular-nums; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.dv-node .card.dv-faded { opacity: .55; background: var(--dir-bg); box-shadow: inset 0 0 0 1px rgba(var(--ink), .08); }
.dv-node .card .dv-grp { font-size: 11px; color: var(--text-3); }
.dv-node .card.dv-more { background: transparent; box-shadow: inset 0 0 0 1.5px rgba(var(--ink), .1); justify-content: center; }
.dv-node .card.dv-more .title { font-size: 13px; color: var(--text-2); font-weight: 500; }
.dv-node .card.dv-external .title { font-size: 13px; color: var(--text-2); }
.dv-node .card .title.mono { -webkit-line-clamp: 1; }
#dv-bar .dv-tools { display: flex; align-items: center; gap: 4px; flex-wrap: wrap; }
.dv-chip { border: 0; height: 28px; padding: 0 10px; border-radius: 999px; font: inherit; font-size: 12.5px; cursor: pointer; background: transparent; color: var(--text-3); box-shadow: inset 0 0 0 1px rgba(var(--ink), .12); }
.dv-chip.on { background: rgba(var(--ink), .09); color: var(--text); box-shadow: none; }
.dv-q { width: 170px; height: 30px; border: 0; border-radius: 10px; padding: 0 10px; background: rgba(var(--ink), .06); color: var(--text); font: inherit; font-size: 13px; outline: none; margin-left: 4px; }
.dv-q:focus { box-shadow: 0 0 0 1px rgba(var(--ink), .18); }
.dv-q.miss { box-shadow: 0 0 0 1.5px var(--sev-high); }
#dv-legend { position: absolute; left: 160px; bottom: 16px; padding: 8px 12px; border-radius: 14px; z-index: 2; font-size: 12px; color: var(--text-2); display: none; gap: 4px 16px; flex-wrap: wrap; align-items: center; max-width: 620px; }
#data-view.lv-group #dv-legend { display: flex; }
.dv-lg { display: flex; align-items: center; gap: 6px; } .dv-lg svg { overflow: visible; } .dv-lg-n { color: var(--text-3); flex-basis: 100%; }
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
  function draw(vp, laid, { nodeHtml, nodeClass = () => '', edgeClass = () => '', edgeAttrs = () => '', edgeTitle = () => '', onNode }) {
    let out = '';
    for (const e of laid.edges || []) {
      const tip = edgeTitle(e);
      out += `<g class="dv-edge ${edgeClass(e)}" data-e="${hk(e.id)}">${tip ? `<title>${h(tip)}</title>` : ''}<path class="dv-hit" d="${pathOf(e)}"/><path d="${pathOf(e)}" ${edgeAttrs(e)}/>`;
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
  root.innerHTML = `<svg id="dv-svg"><defs><marker id="dv-tri" viewBox="0 0 12 12" refX="1" refY="6" markerWidth="16" markerHeight="16" markerUnits="userSpaceOnUse" orient="auto-start-reverse"><path d="M1 1 11 6 1 11z" class="dv-tri-s"/></marker></defs><g id="dv-vp"></g></svg>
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

  // ---------- level 2: one group's tables ----------
  const NEIGHBOURS = 12; // tables of other groups shown faded at the edge; the rest fold into "+N more"
  const kinds = [...new Set(E.entities.map((e) => e.kind).filter(Boolean))];
  const filters = { kinds: new Set(SC.store.get('data.kinds', []).filter((k) => kinds.includes(k))) }; // the kinds hidden
  const shown = (e) => !filters.kinds.has(e.kind);
  const textW = (t, px = 7) => Math.ceil(String(t).length * px) + 8;
  const firstStat = (e) => (e.stats[0] ? `${e.stats[0].label}: ${e.stats[0].value}` : '');
  let laidNow = null;

  function relTitle(r) {
    const other = (id) => model.byId.get(id)?.label || id;
    const lines = [`${other(r.from)}${r.fromCols.length ? ` (${r.fromCols.join(', ')})` : ''} → ${r.to ? other(r.to) : r.external}${r.toCols.length ? ` (${r.toCols.join(', ')})` : ''}`, KIND_LABEL[r.kind] || r.kind];
    for (const s of r.stats) lines.push(`${s.label}: ${s.value}`);
    if (r.note) lines.push(r.note);
    return lines.join('\n');
  }
  const KIND_LABEL = { fk: 'foreign key (checked by the database)', logical: 'link the database does not check', inheritance: 'same ID as the parent row' };

  async function renderGroup(groupId, focus) {
    const members = E.entities.filter((e) => e.group === groupId && shown(e));
    const inGroup = new Set(members.map((e) => e.id));
    const rels = model.rels.filter((r) => (inGroup.has(r.from) || inGroup.has(r.to)) && (!r.to || shown(model.byId.get(r.to))) && shown(model.byId.get(r.from)));
    // neighbours in other groups, the most linked first
    const weight = new Map();
    for (const r of rels) for (const id of [r.from, r.to]) if (id && !inGroup.has(id)) weight.set(id, (weight.get(id) || 0) + 1);
    const ranked = [...weight].sort((a, b) => b[1] - a[1]).map(([id]) => id);
    const faded = new Set(ranked.slice(0, NEIGHBOURS));
    const more = ranked.length - faded.size;
    const externals = [...new Set(rels.filter((r) => r.external && inGroup.has(r.from)).map((r) => r.external))];
    const drawn = rels.filter((r) => (inGroup.has(r.from) || faded.has(r.from)) && (r.external ? true : inGroup.has(r.to) || faded.has(r.to)));

    const nodes = [
      ...members.map((e) => ({ id: e.id, width: Math.max(200, textW(e.label, 8.2) + 40), height: firstStat(e) ? 100 : 80 })),
      ...[...faded].map((id) => ({ id, width: Math.max(180, textW(model.byId.get(id).label, 8.2) + 36), height: 72 })),
      ...externals.map((x) => ({ id: 'x:' + x, width: Math.min(260, Math.max(170, textW(x, 7.4) + 36)), height: 64 })),
      ...(more ? [{ id: 'more', width: 180, height: 52 }] : []),
    ];
    const label = (id, text, end) => ({ id, text, width: textW(text), height: 14, layoutOptions: { 'elk.edgeLabels.placement': end } });
    // edges run parent → child, so parents sit above their children; card.parents is drawn at the parent end
    // (the edge's tail) and card.children at the child end (its head)
    const edges = drawn.map((r) => ({
      id: 'r' + r.i, source: r.to || 'x:' + r.external, target: r.from,
      labels: [r.parents && label('p' + r.i, r.parents, 'TAIL'), r.children && label('c' + r.i, r.children, 'HEAD')].filter(Boolean),
    }));
    const laid = await layout({ nodes, edges }, { 'elk.layered.spacing.nodeNodeBetweenLayers': '90', 'elk.spacing.nodeNode': '40' });
    laidNow = laid;
    const relOf = new Map(drawn.map((r) => [ 'r' + r.i, r ]));
    draw(vp, laid, {
      nodeHtml: (id) => {
        if (id === 'more') return `<div class="card dv-more"><div class="title">+${more} more in other groups</div></div>`;
        if (id.startsWith('x:')) return `<div class="card external dv-external"><div class="head"><div class="ico" style="--c:var(--n-external)">${SC.icon('external')}</div><div class="title">${h(id.slice(2))}</div></div></div>`;
        const e = model.byId.get(id);
        if (faded.has(id)) return `<div class="card dv-faded"><div class="dv-grp">${h(groupOf.get(e.group)?.label || e.group)}</div><div class="title mono">${h(e.label)}</div></div>`;
        return `<div class="card"><div class="title mono">${h(e.label)}</div>${firstStat(e) ? `<div class="dv-stat">${h(firstStat(e))}</div>` : ''}<div class="foot">${e.kind ? `<span class="meta">${h(e.kind)}</span>` : '<span></span>'}<span class="meta">${plural(e.columns.length, 'column')}</span></div></div>`;
      },
      nodeClass: (id) => (id === state.entity ? 'sel' : ''),
      edgeClass: (e) => 'dv-' + ({ fk: 'fk', logical: 'logical', inheritance: 'inherit' }[relOf.get(e.id)?.kind] || 'fk'),
      edgeAttrs: (e) => (relOf.get(e.id)?.kind === 'inheritance' ? 'marker-start="url(#dv-tri)"' : ''),
      edgeTitle: (e) => relTitle(relOf.get(e.id)),
      onNode: (id) => {
        if (id === 'more') openData({});
        else if (id.startsWith('x:')) return;
        else if (inGroup.has(id)) selectEntity(id);
        else openData({ entity: id });
      },
    });
    renderTools();
    if (focus && laid.children.some((n) => n.id === focus)) centerOn(focus); else fit();
  }

  function centerOn(id) {
    const n = laidNow?.children.find((c) => c.id === id);
    if (!n) return;
    const a = freeRect();
    view.k = Math.max(view.k, 0.85);
    view.x = a.x + a.w / 2 - (n.x + n.width / 2) * view.k;
    view.y = a.y + a.h / 2 - (n.y + n.height / 2) * view.k;
    apply();
  }
  function selectEntity(id) {
    state.entity = id;
    vp.querySelectorAll('.dv-node').forEach((g) => g.classList.toggle('sel', g.dataset.id === id));
    writeHash();
    onSelect?.(id);
  }
  let onSelect = null; // set by the details panel

  // filter chips on kind, a search box, and the legend
  function renderTools() {
    const t = root.querySelector('.dv-tools');
    if (state.level !== 'group') { t.innerHTML = ''; return; }
    t.innerHTML = `${kinds.length > 1 ? kinds.map((k) => `<button class="dv-chip${filters.kinds.has(k) ? '' : ' on'}" data-k="${hk(k)}" aria-pressed="${!filters.kinds.has(k)}">${h(k)}</button>`).join('') : ''}<input class="dv-q" placeholder="Find a table…" spellcheck="false" autocomplete="off" aria-label="Find a table">`;
    t.querySelectorAll('[data-k]').forEach((b) => b.onclick = () => {
      const k = b.dataset.k;
      if (filters.kinds.has(k)) filters.kinds.delete(k); else filters.kinds.add(k);
      SC.store.set('data.kinds', [...filters.kinds]);
      renderGroup(state.group);
    });
    const q = t.querySelector('.dv-q');
    q.onkeydown = (ev) => {
      if (ev.key !== 'Enter') return;
      const w = q.value.trim().toLowerCase();
      if (!w) return;
      const all = E.entities.filter((e) => shown(e) && (e.label.toLowerCase().includes(w) || e.id.toLowerCase().includes(w)));
      const hit = all.find((e) => e.group === state.group) || all[0];
      if (!hit) { q.classList.add('miss'); setTimeout(() => q.classList.remove('miss'), 600); return; }
      if (hit.group === state.group) { centerOn(hit.id); selectEntity(hit.id); } else openData({ entity: hit.id });
    };
  }
  const legend = document.createElement('div');
  legend.id = 'dv-legend';
  legend.className = 'glass';
  legend.innerHTML = `<div class="dv-lg"><svg width="34" height="10"><path d="M2 5H32" class="dv-fk-s"/></svg>Foreign key</div>
<div class="dv-lg"><svg width="34" height="10"><path d="M2 5H32" class="dv-logical-s"/></svg>Not checked by the database</div>
<div class="dv-lg"><svg width="34" height="12"><path d="M12 6H32" class="dv-inherit-s"/><path d="M2 6 12 1v10z" class="dv-tri-s"/></svg>Same ID as the parent</div>
<div class="dv-lg dv-lg-n">The number next to a table: how many of its rows go with one row at the other end.</div>`;
  root.appendChild(legend);

  // ---------- opening, closing, Escape ----------
  let btn = null;
  const isOpen = () => root.classList.contains('open');
  async function openData(target = {}, { push = true } = {}) {
    const group = target.entity && model.byId.has(target.entity) ? model.byId.get(target.entity).group : groupOf.has(target.group) ? target.group : null;
    state.level = group ? 'group' : 'overview'; state.group = group; state.entity = group && model.byId.has(target.entity) ? target.entity : null;
    root.classList.add('open'); btn?.classList.add('on');
    SC.closeMenus?.();
    root.classList.toggle('lv-group', state.level === 'group');
    renderCrumbs();
    if (push) writeHash();
    if (state.level === 'overview') { renderTools(); await renderOverview(); } else await renderGroup(state.group, state.entity);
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
