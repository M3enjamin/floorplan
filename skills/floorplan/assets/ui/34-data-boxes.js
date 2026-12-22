// The Data view's table boxes, without any drawing: which columns a box shows, where each link meets its column,
// the settings for the layout engine, and the crow's foot at the end of a link. 35-data.js draws from it.
(() => {
  const SC = window.Floorplan;
  if (!SC) return;
  const HEAD = 38, HEAD_FADED = 52, ROW = 26, FOOT = 20, MIN_WIDTH = 190, MAX_WIDTH = 400;

  const detailOf = (v) => (v === 'all' || v === 'names' ? v : 'keys');

  /** The columns a box shows, and how many it leaves out. A table of another group (faded) shows its linked ones. */
  function rowsOf(entity, detail, linked, faded) {
    if (detail === 'names') return { rows: [], hidden: 0 };
    if (faded) return { rows: entity.columns.filter((c) => linked.has(c.name)), hidden: 0 };
    if (detail === 'all') return { rows: entity.columns, hidden: 0 };
    const rows = entity.columns.filter((c) => c.pk || linked.has(c.name));
    return { rows, hidden: entity.columns.length - rows.length };
  }

  const widthOf = (label, rows) => {
    const row = (c) => 28 + c.name.length * 7.3 + (c.type ? 12 + c.type.length * 6.7 : 0) + 52; // 52: the PK and FK marks
    return Math.round(Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, 32 + label.length * 8.2, ...rows.map(row))));
  };

  /** The boxes, and the graph for the layout engine: each link end is a port on the edge of its column's row. */
  function schema({ tables, others, links, detail }) {
    const boxes = new Map(), nodes = [], ports = new Map();
    for (const t of tables) {
      const { rows, hidden } = rowsOf(t.entity, detail, t.linked, t.faded);
      const head = t.faded ? HEAD_FADED : HEAD;
      boxes.set(t.id, { rows, hidden, head, width: widthOf(t.entity.label, rows), height: head + (rows.length + (hidden ? 1 : 0)) * ROW });
    }
    for (const o of others) boxes.set(o.id, { rows: [], hidden: 0, head: o.height, width: o.width, height: o.height });
    // parents point right and children take links on their left. Two links on one column share a port only when they
    // read the same there (kind and count); otherwise their crow's feet would sit on top of each other.
    const place = (id, side, column, look) => {
      const row = boxes.get(id).rows.findIndex((c) => c.name === column); // -1: the header
      const key = JSON.stringify([id, side, row]);
      if (!ports.has(key)) ports.set(key, { id, side, row, looks: [] });
      const { looks } = ports.get(key);
      if (!looks.includes(look)) looks.push(look);
      return JSON.stringify([id, side, row, look]);
    };
    const edges = links.map((l) => ({
      id: l.id,
      sources: [place(l.to, 'EAST', l.toCol, `${l.kind} ${l.parents}`)],
      targets: [place(l.from, 'WEST', l.fromCol, `${l.kind} ${l.children}`)],
    }));
    for (const [id, b] of boxes) nodes.push({ id, width: b.width, height: b.height, ports: [], layoutOptions: { 'elk.portConstraints': 'FIXED_POS' } });
    const byId = new Map(nodes.map((n) => [n.id, n]));
    for (const { id, side, row, looks } of ports.values()) {
      const b = boxes.get(id), top = row < 0 ? 0 : b.head + row * ROW, h = row < 0 ? b.head : ROW;
      looks.forEach((look, i) => byId.get(id).ports.push({
        id: JSON.stringify([id, side, row, look]), width: 0, height: 0,
        x: side === 'EAST' ? b.width : 0, y: top + (h * (i + 1)) / (looks.length + 1),
        layoutOptions: { 'elk.port.side': side },
      }));
    }
    return { nodes, edges, boxes };
  }

  // left to right, at most 8 tables in a column: a parent of 30 tables would otherwise make one very tall column
  const OPTIONS = {
    'elk.algorithm': 'layered', 'elk.direction': 'RIGHT', 'elk.edgeRouting': 'ORTHOGONAL',
    'elk.layered.layering.strategy': 'COFFMAN_GRAHAM', 'elk.layered.layering.coffmanGraham.layerBound': '8', 'elk.aspectRatio': '1.6',
    'elk.spacing.nodeNode': '32', 'elk.spacing.nodeSelfLoop': '24', 'elk.spacing.edgeNode': '24', 'elk.spacing.edgeEdge': '10',
    'elk.layered.spacing.nodeNodeBetweenLayers': '80', 'elk.layered.spacing.edgeNodeBetweenLayers': '28', 'elk.layered.spacing.edgeEdgeBetweenLayers': '10',
  };

  /** The crow's foot for a count, on a link that leaves a box at (x, y) towards dir (1 right, -1 left). */
  function foot(card, x, y, dir) {
    const bar = (d) => `M${x + dir * d},${y - 5}v10`;
    const ring = (d) => `M${x + dir * (d - 3.5)},${y}a3.5,3.5 0 1,0 ${dir * 7},0a3.5,3.5 0 1,0 ${-dir * 7},0`;
    const claw = `M${x},${y - 5}L${x + dir * 10},${y}L${x},${y + 5}`;
    switch (String(card ?? '').toUpperCase().replace('*', 'N')) {
      case '1': return bar(6) + bar(10);
      case '0..1': return bar(6) + ring(13.5);
      case 'N': return claw;
      case '0..N': return claw + ring(13.5);
      case '1..N': return claw + bar(13.5);
      default: return null;
    }
  }

  SC.dataBoxes = { ROW, FOOT, MAX_WIDTH, OPTIONS, detailOf, rowsOf, schema, foot };
})();
