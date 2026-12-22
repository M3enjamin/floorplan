// Data view: a project's database tables and the links between them, from graph.entities (the project's
// floorplan/entities.json, checked by scripts/lib/entities.mjs). It draws over the map in its own layer, with
// the ELK engine already in the page, and talks to the viewer only through window.Floorplan.
(() => {
  const SC = window.Floorplan;
  if (!SC) return;
  const E = SC.graph.entities;
  if (!E?.entities?.length || typeof ELK === 'undefined' || !window.FloorplanBoxes || !window.FloorplanLayout || !window.FloorplanRoute) return;
  const { h, hk, iconI } = SC;
  const B = window.FloorplanBoxes; // 34-data-boxes.js
  const { FloorplanLayout: L, FloorplanRoute: R } = window; // 32-data-layout.js, 33-data-route.js
  const NS = 'http://www.w3.org/2000/svg';

  const style = document.createElement('style');
  style.textContent = `
#data-view { position: absolute; inset: 0; z-index: 4; background-color: var(--bg); background-image: radial-gradient(var(--grid) 1px, transparent 1px); background-size: 24px 24px; display: none; }
#data-view.open { display: block; }
#data-view.busy #dv-vp { opacity: .35; } /* the tables are being arranged */
/* c: the links of one parent; t: the background of one cluster of linked tables */
#data-view { --dv-c0: #74b0f4; --dv-c1: #ff9a62; --dv-c2: #6fd08a; --dv-c3: #d99af0; --dv-c4: #ff8fb4; --dv-c5: #5fd0e0; --dv-c6: #e6bf4a; --dv-c7: #a99bff; --dv-c8: #cdaa7d; --dv-c9: #ff8787; --dv-t0: #3d2226; --dv-t1: #1a2f45; --dv-t2: #1c3826; --dv-t3: #3b3316; --dv-t4: #38223f; --dv-t5: #163739; --dv-t6: #3f2c19; --dv-t7: #2c3136; --dv-t8: #36311f; --dv-t9: #2b3816; --dv-t10: #40203a; --dv-t11: #232c4a; }
:root[data-theme="light"] #data-view { --dv-c0: #1f77d0; --dv-c1: #d9480f; --dv-c2: #2b8a3e; --dv-c3: #9c36b5; --dv-c4: #c2255c; --dv-c5: #0c8599; --dv-c6: #a67c00; --dv-c7: #5f3dc4; --dv-c8: #6b4f2a; --dv-c9: #e03131; --dv-t0: #ffe3e3; --dv-t1: #d0ebff; --dv-t2: #d3f9d8; --dv-t3: #fff3bf; --dv-t4: #eebefa; --dv-t5: #c5f6fa; --dv-t6: #ffe8cc; --dv-t7: #dee2e6; --dv-t8: #e9d8a6; --dv-t9: #d8f5a2; --dv-t10: #fcc2d7; --dv-t11: #bac8ff; }
#dv-svg { width: 100%; height: 100%; display: block; cursor: grab; user-select: none; touch-action: none; }
#dv-svg.dragging { cursor: grabbing; }
#dv-bar { position: absolute; top: calc(var(--hh, 64px) + 8px); left: 16px; right: 16px; display: flex; align-items: center; gap: 8px; min-height: 48px; box-sizing: border-box; padding: 6px 50px 6px 6px; border-radius: 16px; z-index: 3; flex-wrap: wrap; }
#dv-close { position: absolute; top: 6px; right: 6px; } /* in its corner, on one line or two */
body:not(.no-panel) #dv-bar { right: calc(var(--panel-w) + 32px); }
#dv-bar .dv-title { font-size: 14px; font-weight: 600; padding: 4px 6px; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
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
.dv-edge:hover path:not(.dv-hit) { stroke-width: 3; }
#data-view.lv-group #dv-vp:has(.dv-edge:hover) .dv-edge:not(:hover) { opacity: .2; }
.dv-logical path:not(.dv-hit, .dv-foot) { stroke-dasharray: 6 5; }
.dv-edge .dv-foot { fill: var(--bg); stroke-linejoin: round; stroke-linecap: round; }
.dv-level { font-size: 22px; font-weight: 600; fill: var(--text-3); } .dv-level-line { stroke: var(--text-4); stroke-width: 1.5; }
.dv-line-s { stroke: var(--text-2); stroke-width: 2; } .dv-line-s.soft { stroke-dasharray: 6 4; } .dv-tri-s { fill: var(--bg); stroke: var(--text-2); stroke-width: 1.5; }
.dv-node .card.dv-tbl { padding: 0; gap: 0; border-radius: 12px; }
.dv-node:hover .card.dv-tbl { transform: none; } /* the links meet its rows, so a table stays where it is */
.dv-tbl .dv-th { display: flex; flex-direction: column; justify-content: center; padding: 0 14px; background: rgba(var(--ink), .05); }
.dv-tbl .dv-th .title { flex: none; font-size: 13px; -webkit-line-clamp: 1; word-break: break-all; }
.dv-tbl .dv-tr { display: flex; align-items: center; gap: 12px; padding: 0 10px 0 14px; font-family: var(--mono); font-size: 12px; line-height: 1; border-top: 1px solid var(--hair); box-sizing: border-box; white-space: nowrap; }
.dv-tr .n { color: var(--text-2); flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; line-height: 1.4; }
.dv-tr.pk .n { color: var(--text); font-weight: 600; }
.dv-tr .t { color: var(--text-3); font-size: 11px; flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; line-height: 1.4; }
.dv-tr .m { display: flex; justify-content: flex-end; gap: 4px; flex: none; width: 40px; font-size: 10px; font-weight: 600; color: var(--text-2); }
.dv-tr .m .fk { color: var(--k-data); } .dv-tr .m .fk.soft { color: var(--text-4); }
.dv-tr.rest { color: var(--text-3); font-size: 11px; }
.dv-node .card.dv-faded { opacity: .6; background: var(--dir-bg); box-shadow: inset 0 0 0 1px rgba(var(--ink), .08); }
.dv-node .card.dv-tint { background: var(--tint); }
.dv-tint .dv-tr .t, .dv-tint .dv-tr.rest, .dv-node .card.dv-tint .dv-grp { color: var(--text-2); } /* readable on every tint */
.dv-node .card .dv-grp { font-size: 11px; color: var(--text-3); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.dv-node .card.dv-more { background: transparent; box-shadow: inset 0 0 0 1.5px rgba(var(--ink), .1); justify-content: center; }
.dv-node .card.dv-more .title { font-size: 13px; color: var(--text-2); font-weight: 500; }
.dv-node .card.dv-external .title { font-size: 13px; color: var(--text-2); }
#dv-bar .dv-tools { flex: 1 1 auto; display: flex; align-items: center; gap: 6px 16px; flex-wrap: wrap; } /* the search by the name, the settings on the right */
.dv-set:first-of-type { margin-left: auto; }
.dv-set + .dv-set::before { content: ''; width: 1px; height: 20px; margin-right: 10px; background: rgba(var(--ink), .16); }
.dv-set { display: flex; align-items: center; gap: 6px; font-size: 12px; color: var(--text-3); position: relative; }
.dv-seg { display: flex; padding: 2px; border-radius: 999px; background: rgba(var(--ink), .06); }
.dv-seg button { border: 0; height: 24px; padding: 0 10px; border-radius: 999px; font: inherit; font-size: 12.5px; cursor: pointer; background: none; color: var(--text-3); }
.dv-seg button.on { background: rgba(var(--ink), .12); color: var(--text); }
.dv-seg button:not(.on):hover, .dv-pick:hover { color: var(--text); }
.dv-seg button[data-l] { padding: 0 6px; display: grid; place-items: center; }
.dv-pick { display: flex; align-items: center; gap: 4px; height: 28px; border: 0; padding: 0 8px; border-radius: 999px; font: inherit; font-size: 12.5px; cursor: pointer; background: none; color: var(--text-2); }
.dv-pick:hover, .dv-pick[aria-expanded="true"] { background: rgba(var(--ink), .07); }
.dv-pick.some { background: rgba(var(--ink), .12); color: var(--text); }
#dv-bar .dv-pick svg.i { width: 12px; height: 12px; }
.dv-menu { position: absolute; top: calc(100% + 10px); right: 0; min-width: 190px; padding: 6px; border-radius: 12px; background: var(--surface); box-shadow: 0 0 0 1px rgba(var(--ink), .1), var(--shadow-lift); }
.dv-menu[hidden] { display: none; }
.dv-menu label { display: flex; align-items: center; gap: 8px; padding: 7px 8px; border-radius: 8px; font-size: 13px; color: var(--text); cursor: pointer; }
.dv-menu label:hover { background: rgba(var(--ink), .07); }
.dv-menu input { margin: 0; accent-color: var(--text-2); }
.dv-menu .c { margin-left: auto; color: var(--text-3); font-size: 12px; }
.dv-find { display: grid; place-items: center; width: 28px; height: 28px; border: 0; border-radius: 999px; background: none; color: var(--text-2); cursor: pointer; }
.dv-find:hover { background: rgba(var(--ink), .07); color: var(--text); }
.dv-q[hidden], .dv-find[hidden] { display: none; }
.dv-q { width: 180px; height: 30px; border: 0; border-radius: 10px; padding: 0 10px; background: rgba(var(--ink), .06); color: var(--text); font: inherit; font-size: 13px; outline: none; }
.dv-q:focus { box-shadow: 0 0 0 1px rgba(var(--ink), .18); }
.dv-q.miss { box-shadow: 0 0 0 1.5px var(--sev-high); }
#dv-legend { position: absolute; left: 160px; bottom: 16px; padding: 8px 12px; border-radius: 14px; z-index: 2; font-size: 12px; color: var(--text-2); display: none; gap: 4px 16px; flex-wrap: wrap; align-items: center; max-width: 620px; }
#data-view.lv-group #dv-legend { display: flex; }
.dv-lg { display: flex; align-items: center; gap: 6px; } .dv-lg svg { overflow: visible; } .dv-lg-n { display: flex; flex-wrap: wrap; gap: 4px 16px; flex-basis: 100%; } .dv-foot-s { fill: var(--bg); stroke: var(--text-2); stroke-width: 1.5; stroke-linejoin: round; }
.dv-cols { width: 100%; border-collapse: collapse; font-size: 12px; }
.dv-cols td { padding: 5px 4px; border-top: 1px solid var(--hair); vertical-align: top; }
.dv-cols td.n { font-family: var(--mono); color: var(--text); word-break: break-all; }
.dv-cols td.t { font-family: var(--mono); color: var(--text-3); white-space: nowrap; }
.dv-mk { display: inline-block; font-size: 10.5px; padding: 1px 6px; margin: 0 3px 2px 0; border-radius: 999px; background: rgba(var(--ink), .07); color: var(--text-2); white-space: nowrap; }
.dv-u { font-family: var(--mono); font-size: 12px; color: var(--text-2); padding: 3px 0; }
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
  async function layout({ nodes, edges }) {
    return elk.layout({
      id: 'root',
      layoutOptions: {
        'elk.algorithm': 'layered', 'elk.direction': 'DOWN',
        'elk.spacing.nodeNode': '36', 'elk.layered.spacing.nodeNodeBetweenLayers': '80',
        'elk.spacing.edgeLabel': '4', 'elk.layered.spacing.edgeNodeBetweenLayers': '24',
        'elk.edgeRouting': 'SPLINES', 'elk.layered.nodePlacement.strategy': 'BRANDES_KOEPF',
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
  function draw(vp, laid, { nodeHtml, nodeClass = () => '', edgeClass = () => '', edgeStyle = () => '', edgeTitle = () => '', edgeEnds = () => '', onNode }) {
    let out = '';
    for (const e of laid.edges || []) {
      const tip = edgeTitle(e);
      out += `<g class="dv-edge ${edgeClass(e)}" style="${edgeStyle(e)}" data-e="${hk(e.id)}">${tip ? `<title>${h(tip)}</title>` : ''}<path class="dv-hit" d="${pathOf(e)}"/><path d="${pathOf(e)}"/>`;
      for (const l of e.labels || []) out += `<text class="dv-elabel" x="${l.x + l.width / 2}" y="${l.y + l.height - 3}" text-anchor="middle">${h(l.text)}</text>`;
      out += edgeEnds(e) + '</g>';
    }
    for (const n of laid.children || []) {
      out += `<g class="dv-node ${nodeClass(n.id)}" data-id="${hk(n.id)}" transform="translate(${n.x},${n.y})"><foreignObject width="${n.width}" height="${n.height}"><div xmlns="http://www.w3.org/1999/xhtml" style="width:100%;height:100%">${nodeHtml(n.id)}</div></foreignObject></g>`;
    }
    // the frame holds the cards and the lines (a wrapped layout routes some lines around the outside)
    const pts = (laid.edges || []).flatMap((e) => (e.sections || []).flatMap((sec) => [sec.startPoint, ...(sec.bendPoints || []), sec.endPoint]));
    const xs = [...(laid.children || []).flatMap((n) => [n.x, n.x + n.width]), ...pts.map((p) => p.x)];
    const ys = [...(laid.children || []).flatMap((n) => [n.y, n.y + n.height]), ...pts.map((p) => p.y)];
    bounds = xs.length ? { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) } : null;
    if (bounds && laid.bands?.length) { // the levels of a pipeline, named above everything else
      const y = bounds.y - 24;
      for (const b of laid.bands) out += `<text class="dv-level" x="${b.x}" y="${y - 10}">Level ${b.level + 1}</text><path class="dv-level-line" d="M${b.x},${y}h${b.width}"/>`;
      bounds.y -= 56; bounds.h += 56;
    }
    vp.innerHTML = out;
    root.classList.remove('busy');
    vp.querySelectorAll('.dv-node').forEach((g) => g.addEventListener('click', (ev) => { ev.stopPropagation(); if (!view.moved) onNode?.(g.dataset.id); }));
  }

  // ---------- overlay ----------
  const stage = document.getElementById('stage') || document.body;
  const root = document.createElement('div');
  root.id = 'data-view';
  root.setAttribute('role', 'region');
  root.setAttribute('aria-label', 'Database tables');
  root.innerHTML = `<svg id="dv-svg"><g id="dv-vp"></g></svg>
<div id="dv-bar" class="glass"><button class="btn icon" id="dv-back" title="All groups (Escape)" aria-label="All groups">${iconI('left')}</button><b class="dv-title"></b><span class="dv-tools"></span><button class="btn icon" id="dv-close" title="Close the data view" aria-label="Close">${iconI('x')}</button></div>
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
    const below = Math.max(72, legend.offsetHeight + 32); // the zoom buttons, or the legend when it shows
    return { x: 16, y: top, w: Math.max(200, r.width - right - 32), h: Math.max(140, r.height - top - below) };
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

  function renderTitle() {
    root.querySelector('.dv-title').textContent = state.group ? groupOf.get(state.group)?.label || state.group : E.title;
    root.querySelector('#dv-back').style.display = state.level === 'overview' ? 'none' : '';
  }

  // ---------- level 1: the groups ----------
  const plural = (n, one, many = one + 's') => `${n.toLocaleString()} ${n === 1 ? one : many}`;
  let drawing = 0; // a drawing takes a moment: one overtaken by a later choice stops before it reaches the screen
  async function renderOverview() {
    const mine = ++drawing;
    const nodes = model.groups.map((g) => ({ id: 'g:' + g.id, width: 280, height: g.summary ? 132 : 96 }));
    const edges = model.groupLinks.map((l, i) => ({ id: 'g' + i, source: 'g:' + l.a, target: 'g:' + l.b, labels: [{ id: 'gl' + i, text: plural(l.count, 'link'), width: 8 + 7 * plural(l.count, 'link').length, height: 16 }] }));
    const laid = await layout({ nodes, edges });
    if (mine !== drawing) return;
    draw(vp, laid, {
      nodeHtml: (id) => { const g = groupOf.get(id.slice(2)); return `<div class="card"><div class="head"><div class="ico" style="--c:var(--n-data)">${SC.icon('data')}</div><div class="title">${h(g.label)}</div></div>${g.summary ? `<div class="desc">${h(g.summary)}</div>` : ''}<div class="foot"><span class="meta">${plural(g.count, 'table')}</span></div></div>`; },
      onNode: (id) => openData({ group: id.slice(2) }),
    });
    fit();
  }

  // ---------- level 2: one group's tables ----------
  const NEIGHBOURS = 12; // tables of other groups shown faded at the edge; the rest fold into "+N more"
  const kinds = [...new Set(E.entities.map((e) => e.kind).filter(Boolean))];
  const filters = { kinds: new Set(SC.store.get('data.kinds', []).filter((k) => kinds.includes(k))) }; // the kinds hidden
  const shown = (e) => !filters.kinds.has(e.kind);
  const textW = (t, px = 7) => Math.ceil(String(t).length * px) + 8;
  let detail = B.detailOf(SC.store.get('data.detail', 'keys')); // how many columns the tables show
  let arrangement = B.layoutOf(SC.store.get('data.layout', 'compact')); // where the tables go
  // the columns that hold a link, and whether the database checks it
  const fkCols = new Map(E.entities.map((e) => [e.id, new Map()]));
  for (const r of model.rels) for (const c of r.fromCols) { const m = fkCols.get(r.from); m.set(c, m.get(c) || r.kind === 'fk' || r.kind === 'inheritance'); }
  let laidNow = null;

  function relTitle(r) {
    const other = (id) => model.byId.get(id)?.label || id;
    const lines = [`${other(r.from)}${r.fromCols.length ? ` (${r.fromCols.join(', ')})` : ''} → ${r.to ? other(r.to) : r.external}${r.toCols.length ? ` (${r.toCols.join(', ')})` : ''}`, KIND_LABEL[r.kind] || r.kind];
    if (r.parents || r.children) lines.push(`${r.to ? other(r.to) : r.external} ${r.parents || '?'} — ${r.children || '?'} ${other(r.from)}`);
    for (const s of r.stats) lines.push(`${s.label}: ${s.value}`);
    if (r.note) lines.push(r.note);
    return lines.join('\n');
  }
  const KIND_LABEL = { fk: 'foreign key (checked by the database)', logical: 'link the database does not check', inheritance: 'same ID as the parent row' };

  /** Draws a group; true when it reached the screen, false when a later drawing overtook it. */
  async function renderGroup(groupId, focus) {
    const mine = ++drawing;
    renderTools();
    root.classList.add('busy');
    // the page shows the choice made, and takes clicks and keys, before each part of the work
    const wanted = async () => { await new Promise((done) => setTimeout(done, 20)); return mine === drawing; };
    if (!await wanted()) return false;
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

    // the columns each table's links use: all of its links in this group, only the drawn ones for a faded table
    const linked = new Map([...members.map((e) => e.id), ...faded].map((id) => [id, new Set()]));
    const uses = (id, col) => { if (col) linked.get(id)?.add(col); };
    for (const r of model.rels) { if (inGroup.has(r.from)) r.fromCols.forEach((c) => uses(r.from, c)); if (inGroup.has(r.to)) r.toCols.forEach((c) => uses(r.to, c)); }
    for (const r of drawn) { if (faded.has(r.from)) uses(r.from, r.fromCols[0]); if (faded.has(r.to)) uses(r.to, r.toCols[0]); }

    // layout ids: a table is e:ID, an outside target x:TEXT and the fold card #more, so no table name can pass for another
    const graph = B.schema({
      detail, sides: arrangement === 'left-right' ? 'fixed' : 'free',
      tables: [...linked].map(([id, cols]) => ({ id: 'e:' + id, entity: model.byId.get(id), faded: faded.has(id), linked: cols })),
      others: [
        ...externals.map((x) => ({ id: 'x:' + x, width: Math.min(260, Math.max(170, textW(x, 7.4) + 36)), height: 64 })),
        ...(more ? [{ id: '#more', width: 180, height: 52 }] : []),
      ],
      links: drawn.map((r) => ({ id: 'r' + r.i, from: 'e:' + r.from, to: r.to ? 'e:' + r.to : 'x:' + r.external, fromCol: r.fromCols[0], toCol: r.toCols[0], kind: r.kind, parents: r.parents, children: r.children })),
    });
    const { boxes } = graph;
    const laid = arrangement === 'left-right' ? await R.leftRight(graph, elk, wanted) : await R.arrange(graph, arrangement, wanted);
    if (!laid || mine !== drawing) return false;
    laidNow = laid;
    const colour = R.colours(laid.edges), cluster = L.clusters(graph);
    const tint = (id) => (cluster.has(id) ? { cls: ' dv-tint', css: `--tint:var(--dv-t${cluster.get(id) % 12})` } : { cls: '', css: '' });
    const relOf = new Map(drawn.map((r) => [ 'r' + r.i, r ]));
    draw(vp, laid, {
      nodeHtml: (id) => {
        if (id === '#more') return `<div class="card dv-more"><div class="title">+${more} more in other groups</div></div>`;
        if (id.startsWith('x:')) return `<div class="card external dv-external${tint(id).cls}" style="${tint(id).css}"><div class="head"><div class="ico" style="--c:var(--n-external)">${SC.icon('external')}</div><div class="title">${h(id.slice(2))}</div></div></div>`;
        const e = model.byId.get(id.slice(2));
        const { rows, hidden, head, heights } = boxes.get(id), fks = fkCols.get(e.id);
        const row = (c, i) => `<div class="dv-tr${c.pk ? ' pk' : ''}" style="height:${heights[i]}px" title="${hk([c.name, c.type].filter(Boolean).join(' '))}"><span class="n">${h(c.name)}</span><span class="t">${h(c.type)}</span><span class="m">${c.pk ? '<span>PK</span>' : ''}${fks.has(c.name) ? `<span class="fk${fks.get(c.name) ? '' : ' soft'}">FK</span>` : ''}</span></div>`;
        return `<div class="card dv-tbl${faded.has(e.id) ? ' dv-faded' : ''}${tint(id).cls}" style="${tint(id).css}"><div class="dv-th" style="height:${head}px">${faded.has(e.id) ? `<div class="dv-grp">${h(groupOf.get(e.group)?.label || e.group)}</div>` : ''}<div class="title mono" title="${hk(e.label)}">${h(e.label)}</div></div>${rows.map(row).join('')}${hidden ? `<div class="dv-tr rest" style="height:${B.ROW}px">+ ${plural(hidden, 'column')}</div>` : ''}</div>`;
      },
      nodeClass: (id) => (id === 'e:' + state.entity ? 'sel' : ''),
      edgeClass: (e) => 'dv-' + ({ fk: 'fk', logical: 'logical', inheritance: 'inherit' }[relOf.get(e.id)?.kind] || 'other'), // an unknown kind stays a plain grey line
      edgeStyle: (e) => (KIND_LABEL[relOf.get(e.id)?.kind] ? `color:var(--dv-c${colour.get(e.parent)})` : ''),
      edgeTitle: (e) => relTitle(relOf.get(e.id)),
      // a crow's foot at each end; a count it has no sign for is written out. A subtype keeps its triangle alone
      edgeEnds: (e) => {
        const r = relOf.get(e.id), s = e.sections?.[0];
        if (!s) return '';
        const pts = [s.startPoint, ...(s.bendPoints || []), s.endPoint], side = (p, next) => (next.x < p.x ? -1 : 1); // a link may leave a table on either side
        const parentSide = side(pts[0], pts[1]), childSide = side(pts.at(-1), pts.at(-2));
        if (r.kind === 'inheritance') return `<path class="dv-foot" d="${B.triangle(s.startPoint.x, s.startPoint.y, parentSide)}"/>`;
        const end = (card, p, dir) => {
          const d = B.foot(card, p.x, p.y, dir);
          return d ? `<path class="dv-foot" d="${d}"/>` : card ? `<text class="dv-elabel" x="${p.x + dir * 6}" y="${p.y - 5}" text-anchor="${dir > 0 ? 'start' : 'end'}">${h(card.length > 8 ? card.slice(0, 7) + '…' : card)}</text>` : '';
        };
        return end(r.parents, s.startPoint, parentSide) + end(r.children, s.endPoint, childSide);
      },
      onNode: (id) => {
        if (id === '#more') openData({});
        else if (id.startsWith('x:')) return;
        else if (inGroup.has(id.slice(2))) selectEntity(id.slice(2));
        else openData({ entity: id.slice(2) });
      },
    });
    if (focus && laid.children.some((n) => n.id === 'e:' + focus)) centerOn(focus); else fit();
    return true;
  }

  function centerOn(id) {
    const n = laidNow?.children.find((c) => c.id === 'e:' + id);
    if (!n) return;
    const a = freeRect();
    view.k = Math.max(view.k, 0.85);
    view.x = a.x + a.w / 2 - (n.x + n.width / 2) * view.k;
    view.y = a.y + a.h / 2 - (n.y + n.height / 2) * view.k;
    apply();
  }
  function selectEntity(id) {
    state.entity = id;
    vp.querySelectorAll('.dv-node').forEach((g) => g.classList.toggle('sel', g.dataset.id === 'e:' + id));
    writeHash();
    onSelect?.(id);
  }
  let onSelect = null; // set by the details panel

  // a search box, how the tables are arranged, which columns show, which kinds of table show, and the legend
  const glyph = (d) => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
  const LAYOUTS = [ // each drawing looks like what it gives
    ['compact', 'Compact', 'Linked tables close together, in the least room', glyph('<rect x="3" y="3" width="8" height="11" rx="1.5"/><rect x="14" y="3" width="7" height="6" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="17" width="8" height="4" rx="1.5"/>')],
    ['left-right', 'Left-right', 'Parents on the left, children on the right', glyph('<rect x="2" y="9" width="6" height="6" rx="1.5"/><rect x="16" y="3" width="6" height="6" rx="1.5"/><rect x="16" y="15" width="6" height="6" rx="1.5"/><path d="M8 12h4M16 6h-4v12h4"/>')],
    ['pipeline', 'Pipeline', 'Tables that depend on nothing first, then those that depend on them, level by level', glyph('<path d="M2 8.5h20M2 15.5h20"/><path d="M5 4h4M12 4h4M5 12h4M12 12h7M5 20h9"/>')],
    ['snowflake', 'Snowflake', 'The most linked table in the middle, the others around it', glyph('<path d="M12 2v20M3.3 7l17.4 10M20.7 7 3.3 17"/><path d="m9.5 3.5 2.5 2.5 2.5-2.5M9.5 20.5l2.5-2.5 2.5 2.5"/>')],
  ];
  const COLUMNS = [['all', 'All', 'Every column'], ['keys', 'Keys', 'Only the columns that identify a row or link tables'], ['names', 'Names', 'Table names only']];
  let menuOpen = false; // the menu of kinds stays open while kinds are ticked, though each tick draws the bar again
  function closeMenu() {
    menuOpen = false;
    const pick = root.querySelector('.dv-pick');
    if (pick) { pick.setAttribute('aria-expanded', 'false'); root.querySelector('.dv-menu').hidden = true; }
    return pick;
  }
  document.addEventListener('pointerdown', (ev) => { if (menuOpen && !ev.target.closest?.('.dv-kinds')) closeMenu(); }, true);
  function renderTools() {
    const t = root.querySelector('.dv-tools');
    if (state.level !== 'group') { menuOpen = false; t.innerHTML = ''; return; }
    const set = (name, body) => `<span class="dv-set" role="group" aria-label="${name}"><span aria-hidden="true">${name}</span>${body}</span>`;
    const choice = (key, value, options) => `<span class="dv-seg">${options.map(([v, label, tip, icon]) => `<button data-${key}="${v}" class="${v === value ? 'on' : ''}" aria-pressed="${v === value}" title="${icon ? `${label}: ${tip}` : tip}"${icon ? ` aria-label="${label}"` : ''}>${icon || label}</button>`).join('')}</span>`;
    const on = kinds.filter((k) => !filters.kinds.has(k)).length, some = on < kinds.length;
    const count = (k) => E.entities.filter((e) => e.group === state.group && e.kind === k).length;
    const pick = kinds.length > 1 ? `<span class="dv-set dv-kinds" role="group" aria-label="Tables"><span aria-hidden="true">Tables</span><button class="dv-pick${some ? ' some' : ''}" aria-expanded="${menuOpen}" title="Choose which kinds of table show">${some ? `${on} of ${kinds.length} types` : 'All types'}${glyph('<path d="m6 9 6 6 6-6"/>')}</button>
<div class="dv-menu"${menuOpen ? '' : ' hidden'}>${kinds.map((k) => `<label><input type="checkbox" data-k="${hk(k)}"${filters.kinds.has(k) ? '' : ' checked'}>${h(k)}<span class="c">${count(k)}</span></label>`).join('')}</div></span>` : '';
    t.innerHTML = `<button class="dv-find" title="Find a table" aria-label="Find a table">${iconI('search')}</button><input class="dv-q" hidden placeholder="Find a table…" spellcheck="false" autocomplete="off" aria-label="Find a table">${set('Layout', choice('l', arrangement, LAYOUTS))}${set('Columns', choice('d', detail, COLUMNS))}${pick}`;
    const open = t.querySelector('.dv-pick');
    if (open) open.onclick = () => { if (menuOpen) { closeMenu(); return; } menuOpen = true; open.setAttribute('aria-expanded', 'true'); t.querySelector('.dv-menu').hidden = false; };
    t.querySelectorAll('[data-k]').forEach((b) => b.onchange = () => {
      const k = b.dataset.k;
      if (b.checked) filters.kinds.delete(k); else filters.kinds.add(k);
      SC.store.set('data.kinds', [...filters.kinds]);
      renderGroup(state.group);
      root.querySelector(`[data-k="${CSS.escape(k)}"]`)?.focus(); // the bar is new here too
    });
    const redraw = (button) => { renderGroup(state.group); root.querySelector(button)?.focus(); }; // it shows whole, even with a table selected; the bar is new: the focus goes back where it was
    t.querySelectorAll('[data-d]').forEach((b) => b.onclick = () => { detail = b.dataset.d; SC.store.set('data.detail', detail); redraw(`[data-d="${detail}"]`); });
    t.querySelectorAll('[data-l]').forEach((b) => b.onclick = () => { arrangement = b.dataset.l; SC.store.set('data.layout', arrangement); redraw(`[data-l="${arrangement}"]`); });
    // the search is a button until it is needed, and one again when it is left
    const q = t.querySelector('.dv-q'), find = t.querySelector('.dv-find');
    find.onclick = () => { find.hidden = true; q.hidden = false; q.focus(); };
    q.onblur = () => { q.hidden = true; q.value = ''; find.hidden = false; };
    q.onkeydown = (ev) => {
      if (ev.key !== 'Enter') return;
      const w = q.value.trim().toLowerCase();
      if (!w) return;
      const all = E.entities.filter((e) => e.label.toLowerCase().includes(w) || e.id.toLowerCase().includes(w));
      const hit = all.find((e) => e.group === state.group && shown(e)) || all.find(shown) || all[0];
      if (!hit) { q.classList.add('miss'); setTimeout(() => q.classList.remove('miss'), 600); return; }
      q.blur();
      // a table whose kind is hidden is still found: its kind comes back on, so the menu shows why it appeared
      if (!shown(hit)) { filters.kinds.delete(hit.kind); SC.store.set('data.kinds', [...filters.kinds]); }
      if (hit.group !== state.group) openData({ entity: hit.id });
      else if (vp.querySelector(`.dv-node[data-id="${CSS.escape('e:' + hit.id)}"]`)) { centerOn(hit.id); selectEntity(hit.id); }
      else renderGroup(state.group, hit.id).then((drawn) => { if (drawn) selectEntity(hit.id); });
    };
  }
  const legend = document.createElement('div');
  legend.id = 'dv-legend';
  legend.className = 'glass';
  legend.innerHTML = `<div class="dv-lg"><svg width="34" height="10"><path d="M2 5H32" class="dv-line-s"/></svg>Foreign key</div>
<div class="dv-lg"><svg width="34" height="10"><path d="M2 5H32" class="dv-line-s soft"/></svg>Not checked by the database</div>
<div class="dv-lg"><svg width="34" height="12"><path d="M12 6H32" class="dv-line-s"/><path d="M2 6 12 1v10z" class="dv-tri-s"/></svg>Same ID as the parent</div>
<div class="dv-lg-n"><div class="dv-lg"><svg width="34" height="10"><path d="M2 2H32" style="stroke:var(--dv-c0);stroke-width:2"/><path d="M2 8H32" style="stroke:var(--dv-c1);stroke-width:2"/></svg>One line colour per parent table</div>
<div class="dv-lg"><svg width="22" height="12"><rect width="10" height="12" rx="3" style="fill:var(--dv-t1);stroke:var(--hair-2)"/><rect x="12" width="10" height="12" rx="3" style="fill:var(--dv-t2);stroke:var(--hair-2)"/></svg>Same background: tables linked together</div></div>
<div class="dv-lg-n">${[['1', 'One'], ['0..1', 'None or one'], ['0..N', 'None or more'], ['1..N', 'One or more']].map(([c, t]) => `<div class="dv-lg"><svg width="30" height="12"><path d="M0 6H30" class="dv-foot-s"/><path d="${B.foot(c, 29, 6, -1)}" class="dv-foot-s"/></svg>${t}</div>`).join('')}</div>`;
  root.appendChild(legend);

  // ---------- details panel ----------
  const statsBlock = (list) => (list.length ? `<div class="sec"><div class="stats">${list.slice(0, 6).map((s) => `<div><b>${h(s.value)}</b><span>${h(s.label)}</span></div>`).join('')}</div></div>` : '');
  const sec = (title, body, count) => (body ? `<div class="sec"><h3>${h(title)}${count != null ? ` <span class="c">${count}</span>` : ''}</h3>${body}</div>` : '');

  function linkRow(r, here) {
    const label = (id) => model.byId.get(id)?.label || id;
    const parent = r.to ? label(r.to) : r.external, child = label(r.from);
    const other = r.from === here ? r.to : r.from; // null for an outside target
    const cols = `${r.fromCols.join(', ') || '?'} → ${r.toCols.join(', ') || (r.to ? '?' : '')}`.replace(/ → $/, '');
    const card = r.parents || r.children ? `${parent} ${r.parents || '?'} — ${r.children || '?'} ${child}` : '';
    const extra = [cols, KIND_LABEL[r.kind] || r.kind, card].filter(Boolean).map((t) => `<div class="rp">${h(t)}</div>`).join('')
      + r.stats.map((s) => `<div class="rd">${h(s.label)}: ${h(s.value)}</div>`).join('') + (r.note ? `<div class="rd">${h(r.note)}</div>` : '');
    const name = other ? label(other) : r.external;
    const grp = other && model.byId.get(other).group !== model.byId.get(here).group ? groupOf.get(model.byId.get(other).group)?.label : '';
    return `<${other ? `a class="row" data-dv-e="${hk(other)}"` : 'div class="row" style="cursor:default"'}><span class="dot" style="background:var(--text-4)"></span><span class="rt"><div class="rn" style="font-family:var(--mono);font-size:12.5px">${h(name)}</div>${extra}</span>${grp ? `<span class="rc">${h(grp)}</span>` : ''}</${other ? 'a' : 'div'}>`;
  }

  function showEntity(id) {
    const e = model.byId.get(id);
    if (!e) return;
    const marks = (c) => [c.pk && 'PK', c.required && !c.pk && 'required', c.unique && 'unique', c.generated && 'generated'].filter(Boolean).map((m) => `<span class="dv-mk">${m}</span>`).join('');
    const cols = e.columns.length ? `<table class="dv-cols">${e.columns.map((c) => `<tr><td class="n">${h(c.name)}</td><td class="t">${h(c.type)}</td><td>${marks(c)}</td></tr>`).join('')}</table>` : '';
    const out = model.rels.filter((r) => r.from === id), inc = model.rels.filter((r) => r.to === id);
    const html = `<div class="sec"><div class="ph"><span class="ico" style="--c:var(--n-data)">${SC.icon('data')}</span><span class="kindlabel">${h(['Table', e.kind, groupOf.get(e.group)?.label].filter(Boolean).join(' · '))}</span></div>
<h2 class="pt" style="font-family:var(--mono)">${h(e.label)}</h2>${e.summary ? `<p class="pd">${h(e.summary)}</p>` : ''}</div>
${statsBlock(e.stats)}
${sec('Columns', cols, e.columns.length)}
${sec('Unique together', e.uniques.map((u) => `<div class="dv-u">${u.map(h).join(' + ')}</div>`).join(''), e.uniques.length)}
${sec('Notes', e.notes.map((n) => `<p class="pd">${h(n)}</p>`).join(''))}
${sec('Points to', out.length ? `<div class="list">${out.map((r) => linkRow(r, id)).join('')}</div>` : '', out.length)}
${sec('Pointed to by', inc.length ? `<div class="list">${inc.map((r) => linkRow(r, id)).join('')}</div>` : '', inc.length)}
${sec('Code', e.code.length ? `<div class="list">${e.code.map((c) => c.onMap
    ? `<a class="row" data-dv-f="${hk(c.path)}"><span class="dot" style="background:var(--n-file)"></span><span class="rt"><div class="rn">${h(SC.info('f:' + c.path)?.name || c.path.split('/').pop())}</div><div class="rp">${h(c.path)}</div></span><span class="rc">${SC.iconI('out')}</span></a>`
    : `<div class="row" style="cursor:default"><span class="dot" style="background:var(--text-4)"></span><span class="rt"><div class="rp">${h(c.path)}</div><div class="rd">Not on the map</div></span></div>`).join('')}</div>` : '', e.code.length)}`;
    SC.showPanel(html, bindPanel);
  }

  function showDatabase() {
    const html = `<div class="sec"><div class="ph"><span class="ico" style="--c:var(--n-data)">${SC.icon('data')}</span><span class="kindlabel">Database</span></div><h2 class="pt">${h(E.title)}</h2></div>
<div class="sec"><div class="stats"><div><b>${E.entities.length.toLocaleString()}</b><span>tables</span></div><div><b>${E.relations.length.toLocaleString()}</b><span>links</span></div><div><b>${model.groups.length}</b><span>groups</span></div></div></div>
${sec('Groups', `<div class="list">${model.groups.map((g) => `<a class="row" data-dv-g="${hk(g.id)}"><span class="dot" style="background:var(--n-data)"></span><span class="rt"><div class="rn">${h(g.label)}</div>${g.summary ? `<div class="rd">${h(g.summary)}</div>` : ''}</span><span class="rc">${g.count}</span></a>`).join('')}</div>`, model.groups.length)}`;
    SC.showPanel(html, bindPanel);
  }

  function bindPanel(el) {
    if (!el) return;
    const on = (sel, fn) => el.querySelectorAll(sel).forEach((b) => b.addEventListener('click', (ev) => { ev.preventDefault(); ev.stopPropagation(); fn(b); }));
    on('[data-dv-e]', (b) => openEntity(b.dataset.dvE));
    on('[data-dv-g]', (b) => openData({ group: b.dataset.dvG }));
    on('[data-dv-f]', (b) => goToCode(b.dataset.dvF));
  }
  function openEntity(id) {
    const e = model.byId.get(id);
    if (!e) return;
    if (isOpen() && state.group === e.group && vp.querySelector(`.dv-node[data-id="${CSS.escape('e:' + id)}"]`)) { centerOn(id); selectEntity(id); }
    else openData({ entity: id });
  }
  function goToCode(p) {
    closeData();
    const id = 'f:' + p;
    SC.go(SC.parentOf(id) || 'root', { select: id });
  }
  onSelect = showEntity;

  // from the code side: a file that maps a table lists it
  const tablesOf = new Map();
  for (const e of E.entities) for (const c of e.code) if (c.onMap) { if (!tablesOf.has(c.path)) tablesOf.set(c.path, []); tablesOf.get(c.path).push(e); }
  SC.addPanelSection('item', (id) => {
    if (typeof id !== 'string' || !id.startsWith('f:')) return null;
    const list = tablesOf.get(id.slice(2));
    if (!list) return null;
    return {
      html: `<div class="sec"><h3>Tables <span class="c">${list.length}</span></h3><div class="list">${list.map((e) => `<a class="row" data-dv-e="${hk(e.id)}"><span class="dot" style="background:var(--n-data)"></span><span class="rt"><div class="rn" style="font-family:var(--mono);font-size:12.5px">${h(e.label)}</div><div class="rd">${h(groupOf.get(e.group)?.label || e.group)}</div></span><span class="rc">${SC.iconI('data')}</span></a>`).join('')}</div></div>`,
      bind: bindPanel,
    };
  });

  // ---------- opening, closing, Escape ----------
  let btn = null;
  const isOpen = () => root.classList.contains('open');
  async function openData(target = {}, { push = true } = {}) {
    const group = target.entity && model.byId.has(target.entity) ? model.byId.get(target.entity).group : groupOf.has(target.group) ? target.group : null;
    state.level = group ? 'group' : 'overview'; state.group = group; state.entity = group && model.byId.has(target.entity) ? target.entity : null;
    root.classList.add('open'); btn?.classList.add('on');
    SC.closeMenus?.();
    root.classList.toggle('lv-group', state.level === 'group');
    renderTitle();
    writeHash({ replace: !push }); // opened from the address bar: put the place it really shows back there
    if (state.entity) showEntity(state.entity); else showDatabase();
    if (state.level === 'overview') { renderTools(); await renderOverview(); } else await renderGroup(state.group, state.entity);
  }
  function closeData({ push = true } = {}) {
    if (!isOpen()) return;
    drawing++; // whatever is still being arranged is no longer wanted
    root.classList.remove('open', 'busy'); btn?.classList.remove('on');
    state.level = 'overview'; state.group = null; state.entity = null;
    SC.closePanel();
    if (push) writeHash();
  }
  function back() { if (state.level === 'group') openData({}); else closeData(); }

  // the view's place goes in the URL next to the map's own (v=, s=): #…&data=GROUP or data=GROUP/ENTITY
  function writeHash({ replace = false } = {}) {
    const p = new URLSearchParams(location.hash.slice(1));
    if (isOpen()) p.set('data', state.entity ? `${state.group}/${state.entity}` : state.group || '');
    else p.delete('data');
    const s = p.toString();
    try { if (location.hash.slice(1) !== s) history[replace ? 'replaceState' : 'pushState'](null, '', s ? '#' + s : location.pathname + location.search); } catch {}
  }
  function readHash() {
    const p = new URLSearchParams(location.hash.slice(1));
    if (!p.has('data')) return null;
    const v = p.get('data') || '';
    const cut = v.indexOf('/');
    if (cut < 0) return groupOf.has(v) || !model.byId.has(v) ? { group: v } : { entity: v };
    return { group: v.slice(0, cut), entity: v.slice(cut + 1) };
  }
  window.addEventListener('popstate', () => { const t = readHash(); if (t) openData(t, { push: false }); else closeData({ push: false }); });

  // while the view is open, its keys come first: the map underneath must not move. Browser shortcuts (with ⌘, Ctrl
  // or Alt), Enter on a focused button and the map's own dialogs keep working.
  window.addEventListener('keydown', (ev) => {
    if (!isOpen()) return;
    const typing = ev.target.tagName === 'INPUT' || ev.target.tagName === 'TEXTAREA';
    // the map's search lands on the map, so going there closes the view first
    if ((ev.key === '/' && !typing && !ev.metaKey && !ev.ctrlKey) || (ev.key === 'k' && (ev.metaKey || ev.ctrlKey))) { closeData(); return; }
    if (ev.metaKey || ev.ctrlKey || ev.altKey) return;
    const dialog = document.querySelector('#palette.open, #modal.open');
    const ours = ev.target === document.body || root.contains(ev.target) || document.getElementById('panel')?.contains(ev.target);
    if (ev.key === 'Escape') {
      if (dialog || !ours) return;
      ev.preventDefault(); ev.stopPropagation();
      if (menuOpen) { closeMenu().focus(); return; }
      if (typing) ev.target.blur(); else back();
      return;
    }
    if (typing || dialog) return;
    const free = ev.target === document.body || svg.contains(ev.target); // not on a button or a link
    if (ev.key === 'f' || ev.key === 'F') fit();
    else if (ev.key === '=' || ev.key === '+') zoomAt(1.2);
    else if (ev.key === '-') zoomAt(0.83);
    else if (ev.key === 'Backspace') back();
    else if (!free || (ev.key !== 'Enter' && !ev.key.startsWith('Arrow'))) return; // the rest (P for details) still reaches the map
    ev.preventDefault(); ev.stopPropagation();
  }, true);

  btn = SC.addHeaderButton({ id: 'data-btn', label: 'Data', icon: 'data', title: 'Database tables and how they link', onClick: () => (isOpen() ? closeData() : openData({})) });
  SC.on('ready', () => { const t = readHash(); if (t) openData(t, { push: false }); });
})();
