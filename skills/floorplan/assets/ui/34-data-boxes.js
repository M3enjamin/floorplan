// The Data view's table boxes, without any drawing: which columns a box shows, where each link meets its column,
// the settings for the layout engine, and the crow's foot at the end of a link. 35-data.js draws from it.
(() => {
  const HEAD = 38, HEAD_FADED = 52, ROW = 26, SIGN = 16, FOOT = 20, MIN_WIDTH = 190, MAX_WIDTH = 400;

  const detailOf = (v) => (v === 'all' || v === 'names' ? v : 'keys');

  const LAYOUTS = ['compact', 'left-right', 'pipeline', 'snowflake'];
  const layoutOf = (v) => (LAYOUTS.includes(v) ? v : 'compact');

  /** The columns a box shows, and how many it leaves out. A table of another group (faded) shows its linked ones. */
  function rowsOf(entity, detail, linked, faded) {
    if (detail === 'names') return { rows: [], hidden: 0 };
    if (faded) return { rows: entity.columns.filter((c) => linked.has(c.name)), hidden: 0 };
    if (detail === 'all') return { rows: entity.columns, hidden: 0 };
    const rows = entity.columns.filter((c) => c.pk || linked.has(c.name));
    return { rows, hidden: entity.columns.length - rows.length };
  }

  const widthOf = (label, rows) => {
    const row = (c) => 28 + c.name.length * 7.3 + 12 + c.type.length * 6.7 + 52; // 52: the PK and FK marks
    return Math.round(Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, 32 + label.length * 8.2, ...rows.map(row))));
  };

  /**
   * The boxes, and the graph to lay out: each link end is a port at the height of its column's row. With `fixed` sides,
   * for the layout engine, links leave a parent on its right and reach a child on its left. With `free` sides a link may
   * use either, so all the ports of a row share its height.
   */
  function schema({ tables, others, links, detail, sides = 'fixed' }) {
    const boxes = new Map(), nodes = [], ports = new Map();
    for (const t of tables) {
      const { rows, hidden } = rowsOf(t.entity, detail, t.linked, t.faded);
      const head = t.faded ? HEAD_FADED : HEAD;
      boxes.set(t.id, { rows, hidden, head, heights: rows.map(() => ROW), width: widthOf(t.entity.label, rows), height: 0 });
    }
    for (const o of others) boxes.set(o.id, { rows: [], hidden: 0, head: o.height, heights: [], width: o.width, height: 0 });
    // two links share a port only when they read the same there (kind and count) and have the same parent: otherwise
    // their crow's feet, or lines of two colours, would sit on top of each other
    const place = (id, end, column, look) => {
      const row = boxes.get(id).rows.findIndex((c) => c.name === column); // -1: the header
      const side = sides === 'free' ? '' : end === 'parent' ? 'EAST' : 'WEST';
      const key = JSON.stringify([id, side, row]), port = JSON.stringify([id, end, row, look]);
      if (!ports.has(key)) ports.set(key, { id, side, row, looks: [] });
      const { looks } = ports.get(key);
      if (!looks.includes(port)) looks.push(port);
      return port;
    };
    const twins = new Map();
    const edges = links.map((l) => {
      const from = place(l.to, 'parent', l.toCol, `${l.kind} ${l.parents}`);
      // links alike in everything, such as two keys that start with the same column, would hide one another: each gets its height
      const alike = JSON.stringify([l.from, boxes.get(l.from).rows.findIndex((c) => c.name === l.fromCol), l.children, from]), nth = twins.get(alike) || 0;
      twins.set(alike, nth + 1);
      return { id: l.id, parent: l.to, sources: [from], targets: [place(l.from, 'child', l.fromCol, `${l.kind} ${l.children} ${from} ${nth}`)] };
    });
    // a row, or a header, with many links that read differently grows to hold their signs one above the other
    for (const { id, row, looks } of ports.values()) {
      const b = boxes.get(id), need = looks.length * SIGN;
      if (row < 0) b.head = Math.max(b.head, need); else b.heights[row] = Math.max(b.heights[row], need);
    }
    for (const b of boxes.values()) b.height = b.head + b.heights.reduce((sum, h) => sum + h, 0) + (b.hidden ? ROW : 0);
    for (const [id, b] of boxes) nodes.push({ id, width: b.width, height: b.height, ports: [], layoutOptions: { 'elk.portConstraints': 'FIXED_POS' } });
    const byId = new Map(nodes.map((n) => [n.id, n]));
    for (const { id, side, row, looks } of ports.values()) {
      const b = boxes.get(id), top = row < 0 ? 0 : b.heights.slice(0, row).reduce((sum, x) => sum + x, b.head), h = row < 0 ? b.head : b.heights[row];
      looks.forEach((port, i) => byId.get(id).ports.push({
        id: port, width: 0, height: 0,
        x: side === 'EAST' ? b.width : 0, y: top + (h * (i + 0.5)) / looks.length,
        ...(side ? { layoutOptions: { 'elk.port.side': side } } : {}),
      }));
    }
    return { nodes, edges, boxes };
  }

  // The engine's settings for Left-right: at most 8 tables in a column, as a parent of 30 tables would otherwise make
  // one very tall column. Several starting points, because the engine's result depends on it; the best one is kept.
  const LEFT_RIGHT = [1, 2, 3, 4].map((seed) => ({
    'elk.algorithm': 'layered', 'elk.direction': 'RIGHT', 'elk.edgeRouting': 'ORTHOGONAL', 'elk.randomSeed': String(seed),
    'elk.layered.layering.strategy': 'COFFMAN_GRAHAM', 'elk.layered.layering.coffmanGraham.layerBound': '8', 'elk.aspectRatio': '1.6',
    'elk.spacing.nodeNode': '20', 'elk.spacing.nodeSelfLoop': '24', 'elk.spacing.edgeNode': '24', 'elk.spacing.edgeEdge': '10',
    'elk.layered.spacing.nodeNodeBetweenLayers': '48', 'elk.layered.spacing.edgeNodeBetweenLayers': '28', 'elk.layered.spacing.edgeEdgeBetweenLayers': '10',
  }));

  /** The crow's foot for a count, on a link that leaves a box at (x, y) towards dir (1 right, -1 left). */
  function foot(card, x, y, dir) {
    const bar = (d) => `M${x + dir * d},${y - 4}v8`;
    const ring = (d) => `M${x + dir * (d - 3.5)},${y}a3.5,3.5 0 1,0 ${dir * 7},0a3.5,3.5 0 1,0 ${-dir * 7},0`;
    const claw = `M${x},${y - 5}L${x + dir * 10},${y}L${x},${y + 5}M${x},${y}h${dir * 10}`;
    switch (String(card ?? '').toUpperCase().replace('*', 'N')) {
      case '1': return bar(6) + bar(10);
      case '0..1': return bar(6) + ring(13.5);
      case 'N': return claw;
      case '0..N': return claw + ring(13.5);
      case '1..N': return claw + bar(13.5);
      default: return null;
    }
  }

  /** The hollow triangle at the parent's end of a subtype's link. */
  const triangle = (x, y, dir) => `M${x},${y}L${x + dir * 12},${y - 6}v12z`;

  window.FloorplanBoxes = { ROW, FOOT, MAX_WIDTH, LEFT_RIGHT, detailOf, layoutOf, rowsOf, schema, foot, triangle };
})();
