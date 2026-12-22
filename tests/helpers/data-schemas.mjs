// Made-up database schemas for the Data view's tests, and the rules every drawing of one must keep.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';

const assets = new URL('../../skills/floorplan/assets/', import.meta.url);
export const ELK = createRequire(import.meta.url)(new URL('vendor/elk.bundled.js', assets).pathname);

/** The page's scripts, loaded in name order as the build does, on a window of their own. */
export function loadUi(...files) {
  const window = { Floorplan: Object.freeze({}) }; // frozen, as in the page
  for (const f of files.sort()) new Function('window', fs.readFileSync(new URL(`ui/${f}`, assets), 'utf8'))(window);
  return window;
}

export const col = (name, pk = false, type = 'BIGINT') => ({ name, type, pk });
export const table = (id, columns, over = {}) => ({ id, entity: { label: id, columns }, faded: false, linked: new Set(), ...over });
export const link = (id, from, to, fromCol, over = {}) => ({ id, from, to, fromCol, toCol: 'ID', kind: 'fk', parents: '1', children: '0..N', ...over });

/** Hubs with many children, chains, loops back, a table linked to itself: about 1.5 links a table. */
export function bigSchema(n = 45) {
  const tables = [], links = [];
  for (let i = 0; i < n; i++) tables.push(table('T' + i, [col('ID', true), ...Array.from({ length: i % 9 }, (_, k) => col('C' + k)), col('P1'), col('P2')], { linked: new Set(['ID', 'P1', 'P2']), faded: i > n * 0.8 }));
  for (let i = 1; i < n; i++) {
    links.push(link('p' + i, 'T' + i, 'T' + (i % 3 ? i % 4 : i >> 1), 'P1', { parents: i % 2 ? '1' : '0..1' }));
    if (i % 2) links.push(link('q' + i, 'T' + i, 'T' + ((i * 7) % n), 'P2', { kind: 'logical' }));
  }
  links.push(link('self', 'T5', 'T5', 'P2'), link('back', 'T1', 'T30', 'P2'));
  return { tables, links, others: [] };
}

export const points = (e) => { const s = e.sections?.[0]; return s ? [s.startPoint, ...(s.bendPoints || []), s.endPoint] : []; };
const segments = (edges) => edges.flatMap((e) => points(e).slice(1).map((b, i) => {
  const a = points(e)[i];
  return { id: e.id, parent: e.parent, flat: a.y === b.y, x0: Math.min(a.x, b.x), x1: Math.max(a.x, b.x), y0: Math.min(a.y, b.y), y1: Math.max(a.y, b.y) };
}));

/** The name of the row a point sits on, or 'head'. */
export function rowAt(schema, node, p) {
  const y = p.y - node.y, box = schema.boxes.get(node.id);
  if (y < box.head) return 'head';
  let bottom = box.head;
  return box.rows.find((c, i) => y < (bottom += box.heights[i]))?.name;
}

/** Every link drawn from column to column, straight for its crow's foot, round the tables, and never along another parent's. */
export function assertClean(B, { links }, schema, laid, label = '') {
  const at = new Map(laid.children.map((n) => [n.id, n])), edges = new Map(laid.edges.map((e) => [e.id, e]));
  assert.equal(at.size, schema.nodes.length, label);
  for (const a of at.values()) {
    assert.ok(Number.isFinite(a.x) && Number.isFinite(a.y), `${label}: ${a.id} has no place`);
    for (const b of at.values()) if (a !== b) assert.ok(a.x >= b.x + b.width || b.x >= a.x + a.width || a.y >= b.y + b.height || b.y >= a.y + a.height, `${label}: ${a.id} is on ${b.id}`);
  }
  for (const l of links) {
    const pts = points(edges.get(l.id));
    assert.ok(pts.length > 1, `${label}: ${l.id} is not drawn`);
    for (const [id, column, p, next] of [[l.to, l.toCol, pts[0], pts[1]], [l.from, l.fromCol, pts.at(-1), pts.at(-2)]]) {
      const n = at.get(id), dir = Math.abs(p.x - n.x) < 0.01 ? -1 : 1;
      assert.ok(Math.abs(p.x - (dir < 0 ? n.x : n.x + n.width)) < 0.01, `${label}: ${l.id} misses the edge of ${id}`);
      assert.equal(rowAt(schema, n, p), schema.boxes.get(id).rows.some((c) => c.name === column) ? column : 'head', `${label}: ${l.id} at ${id}`);
      assert.ok(next.y === p.y && (next.x - p.x) * dir >= B.FOOT, `${label}: ${l.id} turns too close to ${id}`);
    }
  }
  const segs = segments(laid.edges);
  for (const [i, s] of segs.entries()) {
    for (const t of at.values()) assert.ok(!(s.x1 > t.x + 1 && s.x0 < t.x + t.width - 1 && s.y1 > t.y + 1 && s.y0 < t.y + t.height - 1), `${label}: ${s.id} crosses ${t.id}`);
    for (const o of segs.slice(0, i)) {
      if (o.parent === s.parent || o.flat !== s.flat) continue;
      const along = s.flat ? Math.abs(s.y0 - o.y0) < 1 && Math.min(s.x1, o.x1) - Math.max(s.x0, o.x0) > 1 : Math.abs(s.x0 - o.x0) < 1 && Math.min(s.y1, o.y1) - Math.max(s.y0, o.y0) > 1;
      assert.ok(!along, `${label}: ${s.id} runs along ${o.id}`);
    }
  }
}
