// Where the Data view puts its tables, without any drawing: the clusters of linked tables, the levels of a pipeline, and
// three placements (compact, pipeline, snowflake). They take the graph of 34-data-boxes.js; 33-data-route.js then draws
// the links around the tables. The same graph and seed always give the same places: no clock, no Math.random.
(() => {
  const GRID = 8, WIDE = 1.65; // positions sit on the grid the links run on; WIDE: the width we aim for, for a height of 1
  const snap = (v) => Math.ceil(v / GRID) * GRID;

  /** Each link as [parent's index, height of its port, child's index, height of its port]. */
  function linksOf({ nodes, edges }) {
    const port = new Map();
    nodes.forEach((n, i) => n.ports.forEach((p) => port.set(p.id, [i, p.y])));
    return edges.map((e) => [...port.get(e.sources[0]), ...port.get(e.targets[0])]);
  }

  /** Clusters as lists of node indexes: two groups merge while that raises the modularity, the best pair first. */
  function clusterLists(graph) {
    const links = linksOf(graph).filter((l) => l[0] !== l[2]), n = graph.nodes.length, total = links.length;
    const degree = Array(n).fill(0);
    for (const [a, , b] of links) { degree[a]++; degree[b]++; }
    const groups = graph.nodes.map((_, i) => [i]);
    for (;;) {
      const at = [], between = new Map();
      groups.forEach((g, k) => g.forEach((i) => { at[i] = k; }));
      const weight = groups.map((g) => g.reduce((t, i) => t + degree[i], 0));
      for (const [a, , b] of links) {
        const x = Math.min(at[a], at[b]), y = Math.max(at[a], at[b]);
        if (x !== y) between.set(x * n + y, (between.get(x * n + y) || 0) + 1);
      }
      let best = 1e-9, pair = null;
      for (const [k, count] of [...between].sort((a, b) => a[0] - b[0])) {
        const x = Math.floor(k / n), y = k % n, gain = count / total - (weight[x] * weight[y]) / (2 * total * total);
        if (gain > best) { best = gain; pair = [x, y]; }
      }
      if (!pair) return groups.filter((g) => g.length > 1);
      groups[pair[0]].push(...groups[pair[1]]);
      groups.splice(pair[1], 1);
    }
  }

  /** The number of each table's cluster, from 0. A table linked to no other is in none. */
  const clusters = (graph) => new Map(clusterLists(graph).flatMap((g, k) => g.map((i) => [graph.nodes[i].id, k])));

  /** How deep each table sits: 0 when it depends on nothing, else one more than its deepest parent. A cycle shares one level. */
  function levels(graph) {
    const n = graph.nodes.length, parents = Array.from({ length: n }, () => new Set());
    for (const [p, , c] of linksOf(graph)) if (p !== c) parents[c].add(p);
    // Tarjan's strongly connected components, with a stack of its own. A component comes out after those it depends on
    const index = Array(n).fill(-1), low = Array(n).fill(0), open = [], isOpen = Array(n).fill(false), level = Array(n).fill(0), done = Array(n).fill(false);
    let next = 0;
    const enter = (v) => { index[v] = low[v] = next++; open.push(v); isOpen[v] = true; return { v, todo: [...parents[v]], i: 0 }; };
    for (let root = 0; root < n; root++) {
      if (index[root] >= 0) continue;
      const calls = [enter(root)];
      while (calls.length) {
        const f = calls.at(-1);
        if (f.i < f.todo.length) {
          const w = f.todo[f.i++];
          if (index[w] < 0) calls.push(enter(w)); else if (isOpen[w]) low[f.v] = Math.min(low[f.v], index[w]);
          continue;
        }
        calls.pop();
        if (calls.length) low[calls.at(-1).v] = Math.min(low[calls.at(-1).v], low[f.v]);
        if (low[f.v] !== index[f.v]) continue;
        const cycle = open.splice(open.indexOf(f.v));
        let deep = 0;
        for (const v of cycle) for (const p of parents[v]) if (done[p]) deep = Math.max(deep, level[p] + 1);
        for (const v of cycle) { level[v] = deep; isOpen[v] = false; }
        for (const v of cycle) done[v] = true;
      }
    }
    return new Map(graph.nodes.map((node, i) => [node.id, level[i]]));
  }

  /**
   * Places the tables: `children` are copies of the nodes with x and y; `bands` are the levels of a pipeline, from left
   * to right.
   */
  function place(graph, { layout, seed, gapX, gapY }) {
    if (!graph.nodes.length) return { children: [], bands: [] };
    const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32;
    const s = {
      boxes: graph.nodes.map((n) => ({ id: n.id, x: 0, y: 0, w: snap(n.width), h: snap(n.height) })),
      links: linksOf(graph).filter((l) => l[0] !== l[2]), clusters: clusterLists(graph), random, gapX: snap(gapX), gapY: snap(gapY),
    };
    const bands = layout === 'snowflake' ? snowflake(s) : columns(s, layout === 'pipeline' ? levels(graph) : null);
    return { children: graph.nodes.map((n, i) => ({ ...n, x: s.boxes[i].x, y: s.boxes[i].y })), bands };
  }

  /** Tables in columns, moved about at random and kept where the links get shorter. With levels, a table stays in its own. */
  function columns(s, levelOf) {
    const { boxes, gapX, gapY } = s, n = boxes.length;
    const area = boxes.reduce((t, b) => t + (b.w + gapX) * (b.h + gapY), 0);
    let tries;
    if (levelOf) {
      const level = boxes.map((b) => levelOf.get(b.id)), top = Math.max(...level), height = Math.sqrt(area / WIDE);
      boxes.forEach((b, i) => { if (b.id === '#more') level[i] = top; }); // the card that opens the other groups goes last
      const cols = [], of = [];
      for (let l = 0; l <= top; l++) {
        const members = boxes.map((_, i) => i).filter((i) => level[i] === l);
        const count = Math.max(1, Math.ceil(members.reduce((t, i) => t + boxes[i].h + gapY, 0) / height - 0.15)); // a little too tall is fine
        for (let k = 0; k < count; k++) { cols.push(members.filter((_, i) => i % count === k)); of.push(l); }
      }
      tries = [{ cols, of }];
    } else {
      const mean = boxes.reduce((t, b) => t + b.w, 0) / n, count = Math.max(1, Math.round(Math.sqrt(area * WIDE) / (mean + gapX)));
      tries = [count, count + 1].map((k) => ({ cols: Array.from({ length: k }, (_, c) => boxes.map((_, i) => i).filter((i) => i % k === c)), of: Array(k).fill(0) }));
    }
    let best = null;
    for (const t of tries) {
      const cost = settle(s, t.cols, t.of);
      if (!best || cost < best.cost) best = { cost, ...t };
    }
    stack(s, best.cols);
    if (!levelOf) return [];
    const bands = [];
    best.cols.forEach((col, k) => {
      if (!col.length) return;
      const x = boxes[col[0]].x, right = Math.max(...col.map((i) => boxes[i].x + boxes[i].w)), last = bands.at(-1);
      if (last?.level === best.of[k]) last.width = right - last.x; else bands.push({ level: best.of[k], x, width: right - x });
    });
    return bands;
  }

  /** Gives every table its place from the columns, and returns the size of the whole. */
  function stack({ boxes, gapX, gapY }, cols) {
    let x = 0, height = 0;
    for (const col of cols) {
      let width = 0, y = 0;
      for (const i of col) { const b = boxes[i]; b.x = x; b.y = y; y += b.h + gapY; if (b.w > width) width = b.w; }
      if (y > height) height = y;
      if (col.length) x += width + gapX;
    }
    return { width: x, height };
  }

  /** Simulated annealing over the columns, in place: a fixed number of moves, fewer when each one costs more. */
  function settle(s, cols, of) {
    const { boxes, links, clusters: groups, random, gapX } = s;
    const mates = of.map((l) => of.flatMap((m, k) => (m === l ? [k] : [])));
    const costNow = () => {
      const { width, height } = stack(s, cols);
      let q = Math.max(width / WIDE, height) * (links.length || 1) * 0.5;
      for (const [a, ya, b, yb] of links) {
        const p = boxes[a], c = boxes[b];
        q += (p.x === c.x ? gapX : p.x < c.x ? c.x - p.x - p.w : p.x - c.x - c.w) * 1.3 + Math.abs(p.y + ya - c.y - yb);
      }
      for (const g of groups) {
        let mx = 0, my = 0;
        for (const i of g) { mx += boxes[i].x + boxes[i].w / 2; my += boxes[i].y + boxes[i].h / 2; }
        mx /= g.length; my /= g.length;
        for (const i of g) q += Math.abs(boxes[i].x + boxes[i].w / 2 - mx) + Math.abs(boxes[i].y + boxes[i].h / 2 - my);
      }
      return q;
    };
    let cost = costNow(), best = cost, kept = cols.map((c) => [...c]);
    const heat = cost * 0.02, moves = Math.round(60000 * Math.min(1, 50 / boxes.length));
    const pick = (n) => Math.floor(random() * n);
    for (let m = 0; m < moves; m++) {
      const from = cols[pick(cols.length)];
      if (!from.length) continue;
      const near = mates[cols.indexOf(from)], to = cols[near[pick(near.length)]], i = pick(from.length), swap = random() < 0.5 && to.length > 0;
      const j = swap ? pick(to.length) : pick(from === to ? to.length : to.length + 1);
      const exchange = () => { [from[i], to[j]] = [to[j], from[i]]; };
      if (swap) exchange(); else to.splice(j, 0, ...from.splice(i, 1));
      const now = costNow();
      if (now <= cost || random() < Math.exp((cost - now) / (heat * (1 - m / moves) ** 2 + 1e-6))) {
        cost = now;
        if (cost < best) { best = cost; kept = cols.map((c) => [...c]); }
      } else if (swap) exchange(); else from.splice(i, 0, ...to.splice(j, 1));
    }
    cols.splice(0, cols.length, ...kept);
    return best;
  }

  /** The most linked table in the middle, the others around it along the branches of a tree, clusters side by side. */
  function snowflake({ boxes, links, clusters: groups, random, gapX, gapY }) {
    const near = boxes.map(() => new Set());
    for (const [a, , b] of links) { near[a].add(b); near[b].add(a); }
    const cluster = boxes.map((_, i) => groups.findIndex((g) => g.includes(i)));
    let hub = 0;
    near.forEach((s, i) => { if (s.size > near[hub].size) hub = i; });
    const kids = boxes.map(() => []), order = [hub], seen = new Set(order);
    for (const v of order) {
      for (const w of [...near[v]].sort((a, b) => near[b].size - near[a].size || a - b)) if (!seen.has(w)) { seen.add(w); kids[v].push(w); order.push(w); }
    }
    const leaves = Array(boxes.length).fill(1);
    for (const v of [...order].reverse()) if (kids[v].length) leaves[v] = kids[v].reduce((t, k) => t + leaves[k], 0);
    // each branch gets a share of the circle by its number of leaves; the seed turns the circle and orders the clusters
    const rank = new Map([-1, ...groups.keys()].map((k) => [k, random()]));
    const from = Array(boxes.length).fill(0), share = Array(boxes.length).fill(0), angle = Array(boxes.length).fill(0);
    from[hub] = random() * 2 * Math.PI; share[hub] = 2 * Math.PI;
    for (const v of order) {
      let a = from[v];
      for (const k of kids[v].sort((p, q) => rank.get(cluster[p]) - rank.get(cluster[q]) || p - q)) {
        share[k] = (share[v] * leaves[k]) / leaves[v]; from[k] = a; angle[k] = a + share[k] / 2; a += share[k];
      }
    }
    const placed = [], grid = (v) => Math.round(v / GRID) * GRID;
    const clear = (b) => placed.every((o) => b.x >= o.x + o.w + gapX || o.x >= b.x + b.w + gapX || b.y >= o.y + o.h + gapY || o.y >= b.y + b.h + gapY);
    for (const v of order) {
      const b = boxes[v];
      for (let r = 0; ; r += GRID) {
        b.x = grid(Math.cos(angle[v]) * r * 1.6 - b.w / 2); b.y = grid(Math.sin(angle[v]) * r - b.h / 2);
        if (clear(b)) break;
      }
      placed.push(b);
    }
    // the tables no link ties to the middle, in rows below
    const left = Math.min(...placed.map((b) => b.x)), right = Math.max(...placed.map((b) => b.x + b.w), left + 800);
    let x = left, y = Math.max(...placed.map((b) => b.y + b.h)) + 2 * gapY, tall = 0;
    for (const i of boxes.map((_, i) => i).filter((i) => !seen.has(i)).sort((a, b) => cluster[b] - cluster[a] || a - b)) {
      const b = boxes[i];
      if (x > left && x + b.w > right) { x = left; y += tall + gapY; tall = 0; }
      b.x = x; b.y = y; x += b.w + gapX; tall = Math.max(tall, b.h);
    }
    return [];
  }

  window.FloorplanLayout = { GRID, clusters, levels, place };
})();
