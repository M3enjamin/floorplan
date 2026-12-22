// The Data view's links, without any drawing: a router that takes each link round the tables on a grid, the choice of
// the best of a few placements (32-data-layout.js), and the colour of each parent's links. The result has the shape the
// layout engine gives (children, edges with sections), so 35-data.js draws either.
(() => {
  const STUB = 3, MARGIN = 12; // in grid cells: how far a link runs straight out of a table, and the room around the tables
  const STEP = 2, TURN = 28, CROSS = 20, SIGN = 60, OVERLAP = 120; // what a link pays per cell, turn, line crossed, crow's foot crossed

  /**
   * Draws every link as the cheapest path on the grid, the short ones first. A cell another parent's line already runs
   * along, in the same direction, is closed. A link that finds no way goes first in the next pass; those that
   * still find none are in `failed`, unless `overlap` lets lines share a way.
   */
  function route(graph, children, { overlap = false } = {}) {
    if (!graph.edges.length) return { children, edges: [], failed: [] };
    const G = window.FloorplanLayout.GRID, cells = (v) => Math.ceil(v / G);
    const x0 = Math.min(...children.map((n) => n.x)) - MARGIN * G, y0 = Math.min(...children.map((n) => n.y)) - MARGIN * G;
    const W = cells(Math.max(...children.map((n) => n.x + n.width)) - x0) + MARGIN, H = cells(Math.max(...children.map((n) => n.y + n.height)) - y0) + MARGIN, size = W * H;
    const table = new Uint8Array(size), port = new Map();
    for (const n of children) {
      const left = (n.x - x0) / G, top = (n.y - y0) / G;
      for (let y = top; y <= top + cells(n.height); y++) table.fill(1, y * W + left, y * W + left + cells(n.width) + 1);
      for (const p of n.ports) port.set(p.id, [n, p]);
    }
    // the two ways out of a port: the cell where the link may start to turn, on the right of the table and on its left
    const waysOut = (id) => {
      const [n, p] = port.get(id), y = Math.round((n.y + p.y - y0) / G), left = (n.x - x0) / G;
      return [{ cell: y * W + left + cells(n.width) + STUB, dir: 1, x: n.x + n.width }, { cell: y * W + left - STUB, dir: -1, x: n.x }];
    };
    // links from one port of a parent are one net: they may share a line. The way out of each port is kept for its own net
    const nets = new Map(), kept = new Int32Array(size).fill(-1), noTurn = new Uint8Array(size);
    const todo = graph.edges.map((e) => {
      const source = e.sources[0], target = e.targets[0];
      if (!nets.has(source)) nets.set(source, nets.size);
      const net = nets.get(source), starts = waysOut(source), ends = waysOut(target);
      for (const w of [...starts, ...ends]) { kept[w.cell] = net; for (let i = 1; i < STUB; i++) noTurn[w.cell - w.dir * i] = 1; }
      const away = (a, b) => Math.abs((a.cell % W) - (b.cell % W)) + Math.abs(Math.floor(a.cell / W) - Math.floor(b.cell / W));
      return { e, net, starts, ends, length: Math.min(...starts.flatMap((a) => ends.map((b) => away(a, b)))) };
    }).sort((a, b) => a.length - b.length);

    // a state is a cell and a direction: cell * 2, plus 1 when the line runs up or down
    const cost = new Int32Array(size * 2), before = new Int32Array(size * 2), done = new Int32Array(size * 2);
    let best = null;
    const urgent = [];
    for (let pass = 0; pass < 4 && (!best || best.failed.length); pass++) {
      const across = kept.slice(), upright = new Int32Array(size).fill(-1), sign = new Uint8Array(size), edges = new Map(), failed = [];
      for (const { e, net, starts, ends } of [...urgent, ...todo.filter((t) => !urgent.includes(t))]) {
        cost.fill(1e9); before.fill(-1); done.fill(-1);
        const queue = [], push = (d, s) => { (queue[d] ??= []).push(s); }, goals = new Set(ends.map((w) => w.cell * 2));
        // the least a link still has to pay from a state: the search looks towards the port rather than all around
        const targets = ends.map((w) => [w.cell % W, Math.floor(w.cell / W)]);
        const ahead = (s) => {
          const x = (s >> 1) % W, y = Math.floor((s >> 1) / W);
          let least = Infinity;
          for (const [tx, ty] of targets) least = Math.min(least, STEP * (Math.abs(tx - x) + Math.abs(ty - y)) + (s & 1 ? TURN : ty === y ? 0 : 2 * TURN));
          return least;
        };
        let now = 0;
        const go = (from, to, price) => {
          const cell = to >> 1, vertical = to & 1;
          if (!vertical && noTurn[cell]) return;
          const along = vertical ? upright[cell] : across[cell], other = vertical ? across[cell] : upright[cell];
          if (along >= 0 && along !== net) { if (!overlap) return; price += OVERLAP; } else if (along === net && price === STEP) price -= 1; // sharing its own line is cheaper
          if (other >= 0 && other !== net) price += CROSS;
          if (vertical && sign[cell]) price += SIGN;
          const d = cost[from] + price;
          if (d < cost[to]) { cost[to] = d; before[to] = from; push(Math.max(now, d + ahead(to)), to); } // never behind: sharing a line can cost less than foreseen
        };
        for (const w of starts) if (!table[w.cell]) { cost[w.cell * 2] = 0; push(ahead(w.cell * 2), w.cell * 2); }
        let end = -1;
        for (; now < queue.length && end < 0; now++) for (let i = 0; queue[now] && i < queue[now].length; i++) {
          const s = queue[now][i];
          if (done[s] === cost[s]) continue; // already looked at from here, at this price
          done[s] = cost[s];
          if (goals.has(s)) { end = s; break; }
          go(s, s ^ 1, TURN);
          for (const move of s & 1 ? [-W, W] : [-1, 1]) {
            const cell = (s >> 1) + move, x = cell % W;
            if (cell >= 0 && cell < size && x > 0 && x < W - 1 && !table[cell]) go(s, cell * 2 + (s & 1), STEP);
          }
        }
        if (end < 0) { failed.push(e.id); edges.set(e.id, { ...e, sections: [] }); continue; }
        const path = [];
        for (let s = end; s >= 0; s = before[s]) { path.push(s); (s & 1 ? upright : across)[s >> 1] = net; }
        path.reverse();
        const first = starts.find((w) => w.cell * 2 === path[0]), last = ends.find((w) => w.cell * 2 === end);
        for (const w of [first, last]) for (let i = 0; i < STUB; i++) sign[w.cell - w.dir * i] = 1;
        const at = (s) => ({ x: ((s >> 1) % W) * G + x0, y: Math.floor((s >> 1) / W) * G + y0 });
        const pts = corners([{ x: first.x, y: at(path[0]).y }, ...path.map(at), { x: last.x, y: at(end).y }]);
        edges.set(e.id, { ...e, sections: [{ startPoint: pts[0], bendPoints: pts.slice(1, -1), endPoint: pts.at(-1) }] });
      }
      if (!best || failed.length < best.failed.length) best = { edges: graph.edges.map((e) => edges.get(e.id)), failed };
      for (const id of failed) { const t = todo.find((x) => x.e.id === id); if (!urgent.includes(t)) urgent.unshift(t); }
    }
    return { children, ...best };
  }

  /** The points where a line turns, with its two ends. */
  function corners(pts) {
    const out = [pts[0]];
    for (let i = 1; i < pts.length - 1; i++) {
      const a = out.at(-1), b = pts[i], c = pts[i + 1];
      if (!((a.x === b.x && b.x === c.x) || (a.y === b.y && b.y === c.y))) out.push(b);
    }
    return [...out, pts.at(-1)];
  }

  const pointsOf = (e) => { const s = e.sections?.[0]; return s ? [s.startPoint, ...(s.bendPoints || []), s.endPoint] : []; };
  const segments = (edges) => edges.flatMap((e) => {
    const pts = pointsOf(e);
    return pts.slice(1).map((b, i) => ({ id: e.id, parent: e.parent, flat: Math.abs(pts[i].y - b.y) < 0.01, x0: Math.min(pts[i].x, b.x), x1: Math.max(pts[i].x, b.x), y0: Math.min(pts[i].y, b.y), y1: Math.max(pts[i].y, b.y) }));
  });

  /** How many times two links cross. */
  function crossings(edges) {
    const all = segments(edges), flat = all.filter((s) => s.flat), upright = all.filter((s) => !s.flat);
    let n = 0;
    for (const a of flat) for (const b of upright) if (a.id !== b.id && b.x0 > a.x0 + 0.5 && b.x0 < a.x1 - 0.5 && a.y0 > b.y0 + 0.5 && a.y0 < b.y1 - 0.5) n++;
    return n;
  }

  /** The best of some drawings: the fewest links missing, then the fewest crossings, then the smallest. */
  function pickBest(drawings) {
    const score = (d) => {
      const xs = [...d.children.flatMap((n) => [n.x, n.x + n.width]), ...d.edges.flatMap(pointsOf).map((p) => p.x)];
      const ys = [...d.children.flatMap((n) => [n.y, n.y + n.height]), ...d.edges.flatMap(pointsOf).map((p) => p.y)];
      return [d.failed.length, crossings(d.edges), (Math.max(...xs) - Math.min(...xs)) * (Math.max(...ys) - Math.min(...ys))];
    };
    return drawings.map((d) => ({ d, s: score(d) })).reduce((a, b) => ((b.s[0] - a.s[0] || b.s[1] - a.s[1] || b.s[2] - a.s[2]) < 0 ? b : a)).d;
  }

  const always = async () => true;
  /** How many starting points to try: fewer on a very large sheet, by its size and not by the clock, so the drawing stays the same. */
  function tries(graph) {
    const work = graph.nodes.reduce((t, n) => t + (n.width + 96) * (n.height + 40), 0) / 64 * graph.edges.length;
    return work > 1.2e8 ? 1 : work > 3e7 ? 2 : 4;
  }

  /**
   * Compact, pipeline or snowflake: a few placements with fixed seeds, the best one kept, and more room when a link finds
   * no way. `wanted` is asked between two of them, which lets the page breathe; when it says no, the result is null.
   */
  async function arrange(graph, layout, wanted = always) {
    if (!graph.nodes.length) return { children: [], edges: [], failed: [], bands: [] };
    const seeds = [1, 2, 3, 4].slice(0, tries(graph));
    let gapX = 96, gapY = 40, best;
    for (let round = 0; round < 4; round++) {
      const last = round === 3;
      const drawings = [];
      for (const seed of seeds) {
        const { children, bands } = window.FloorplanLayout.place(graph, { layout, seed: seed * 7919, gapX, gapY });
        const drawn = route(graph, children);
        drawings.push({ ...(drawn.failed.length && last ? route(graph, children, { overlap: true }) : drawn), bands });
        if (!await wanted()) return null;
      }
      best = pickBest(drawings);
      if (!best.failed.length) break;
      gapX *= 1.5; gapY *= 1.5;
    }
    return best;
  }

  /** Left-right: the layout engine's own drawing, the best of its few settings. The engine writes in what it is given, hence the copies. */
  async function leftRight(graph, elk, wanted = always) {
    if (!graph.nodes.length) return { children: [], edges: [], failed: [], bands: [] };
    const parent = new Map(graph.edges.map((e) => [e.id, e.parent])), drawings = [];
    for (const layoutOptions of window.FloorplanBoxes.LEFT_RIGHT.slice(0, tries(graph))) {
      const { children, edges } = await elk.layout({ id: 'root', layoutOptions, children: structuredClone(graph.nodes), edges: structuredClone(graph.edges) });
      drawings.push({ children, edges: edges.map((e) => ({ ...e, parent: parent.get(e.id) })), failed: edges.filter((e) => !e.sections?.length).map((e) => e.id), bands: [] });
      if (!await wanted()) return null;
    }
    return pickBest(drawings);
  }

  /** A colour (0 to 9) for each parent's links. Parents whose links cross or run within 20 px avoid having the same one. */
  function colours(edges) {
    const NEAR = 20, all = segments(edges), close = new Map(edges.map((e) => [e.parent, new Map()]));
    for (let i = 0; i < all.length; i++) for (let j = 0; j < i; j++) {
      const a = all[i], b = all[j];
      if (a.parent === b.parent || a.x0 > b.x1 + NEAR || b.x0 > a.x1 + NEAR || a.y0 > b.y1 + NEAR || b.y0 > a.y1 + NEAR) continue;
      close.get(a.parent).set(b.parent, (close.get(a.parent).get(b.parent) || 0) + 1);
      close.get(b.parent).set(a.parent, (close.get(b.parent).get(a.parent) || 0) + 1);
    }
    const colour = new Map(), used = Array(10).fill(0);
    for (const p of [...close.keys()].sort((a, b) => close.get(b).size - close.get(a).size || (a < b ? -1 : 1))) {
      const clash = Array(10).fill(0);
      for (const [other, times] of close.get(p)) if (colour.has(other)) clash[colour.get(other)] += times;
      let pick = 0;
      for (let c = 1; c < 10; c++) if ((clash[c] - clash[pick] || used[c] - used[pick]) < 0) pick = c;
      used[pick]++;
      colour.set(p, pick);
    }
    return colour;
  }

  window.FloorplanRoute = { route, arrange, leftRight, crossings, colours };
})();
