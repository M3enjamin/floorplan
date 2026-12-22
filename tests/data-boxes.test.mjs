// The Data view's table boxes: which columns show, where each link meets its column, and the crow's foot at each
// end. The real layout engine runs here, so a link drawn across a table fails a test rather than a reader.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';

const assets = new URL('../skills/floorplan/assets/', import.meta.url);
const ELK = createRequire(import.meta.url)(new URL('vendor/elk.bundled.js', assets).pathname);
const window = { Floorplan: Object.freeze({}) }; // frozen, as in the page
new Function('window', fs.readFileSync(new URL('ui/34-data-boxes.js', assets), 'utf8'))(window);
const B = window.FloorplanBoxes;

const col = (name, pk = false, type = 'BIGINT') => ({ name, type, pk });
const table = (id, columns, over = {}) => ({ id, entity: { label: id, columns }, faded: false, linked: new Set(), ...over });
const link = (id, from, to, fromCol, over = {}) => ({ id, from, to, fromCol, toCol: 'ID', kind: 'fk', parents: '1', children: '0..N', ...over });
const names = (rows) => rows.map((c) => c.name);

async function lay(tables, links, detail = 'keys', others = []) {
  const s = B.schema({ tables, others, links, detail });
  const laid = await new ELK().layout({ id: 'root', layoutOptions: { ...B.OPTIONS }, children: s.nodes, edges: s.edges });
  return { s, at: new Map(laid.children.map((n) => [n.id, n])), edges: new Map(laid.edges.map((e) => [e.id, e])) };
}
const start = (e) => e.sections[0].startPoint, end = (e) => e.sections[0].endPoint;
/** The name of the row a point sits on, or 'head'. */
function rowAt(r, id, p) {
  const y = p.y - r.at.get(id).y, box = r.s.boxes.get(id);
  if (y < box.head) return 'head';
  let bottom = box.head;
  return box.rows.find((c, i) => y < (bottom += box.heights[i]))?.name;
}

test('each level of detail shows its columns', () => {
  const e = { label: 'LINE', columns: [col('ID', true), col('QTY'), col('ORDER_ID'), col('NOTE')] };
  const linked = new Set(['ORDER_ID']);
  assert.deepEqual(names(B.rowsOf(e, 'all', linked, false).rows), ['ID', 'QTY', 'ORDER_ID', 'NOTE']);
  assert.equal(B.rowsOf(e, 'all', linked, false).hidden, 0);
  assert.deepEqual(names(B.rowsOf(e, 'keys', linked, false).rows), ['ID', 'ORDER_ID']);
  assert.equal(B.rowsOf(e, 'keys', linked, false).hidden, 2);
  assert.deepEqual(names(B.rowsOf(e, 'names', linked, false).rows), []);
  assert.equal(B.rowsOf(e, 'names', linked, false).hidden, 0);
});

test('a table of another group shows only its linked columns, and no count', () => {
  const e = { label: 'ORDER', columns: [col('ID', true), col('CODE'), col('DAY')] };
  for (const detail of ['all', 'keys']) {
    const r = B.rowsOf(e, detail, new Set(['CODE']), true);
    assert.deepEqual(names(r.rows), ['CODE']);
    assert.equal(r.hidden, 0);
  }
});

test('an unknown stored level of detail falls back to keys', () => {
  assert.equal(B.detailOf('all'), 'all');
  assert.equal(B.detailOf('names'), 'names');
  for (const v of ['keys', 'huge', undefined, null, 3]) assert.equal(B.detailOf(v), 'keys');
});

test('a link runs from the parent’s column to the child’s column, parent on the left', async () => {
  const tables = [
    table('ORDER', [col('ID', true), col('DAY')], { linked: new Set(['ID']) }),
    table('LINE', [col('ID', true), col('QTY'), col('ORDER_ID')], { linked: new Set(['ORDER_ID']) }),
  ];
  for (const detail of ['keys', 'all']) {
    const r = await lay(tables, [link('a', 'LINE', 'ORDER', 'ORDER_ID')], detail);
    const e = r.edges.get('a'), order = r.at.get('ORDER'), line = r.at.get('LINE');
    assert.equal(rowAt(r, 'ORDER', start(e)), 'ID');
    assert.equal(rowAt(r, 'LINE', end(e)), 'ORDER_ID');
    assert.equal(start(e).x, order.x + order.width);
    assert.equal(end(e).x, line.x);
    assert.ok(order.x + order.width < line.x);
  }
});

test('with names only, or a column the table does not list, a link meets the header', async () => {
  const tables = [table('ORDER', [col('ID', true)], { linked: new Set(['ID']) }), table('LINE', [], { linked: new Set(['ORDER_ID']) })];
  const keys = await lay(tables, [link('a', 'LINE', 'ORDER', 'ORDER_ID')]);
  assert.equal(rowAt(keys, 'LINE', end(keys.edges.get('a'))), 'head');
  assert.equal(keys.at.get('LINE').height, keys.s.boxes.get('LINE').head);
  const none = await lay(tables, [link('a', 'LINE', 'ORDER', 'ORDER_ID')], 'names');
  assert.equal(rowAt(none, 'ORDER', start(none.edges.get('a'))), 'head');
});

test('links that read differently leave one key at different heights; alike ones share theirs', async () => {
  const tables = [table('ORDER', [col('ID', true)], { linked: new Set(['ID']) }),
    ...['A', 'B', 'C'].map((n) => table(n, [col('ORDER_ID')], { linked: new Set(['ORDER_ID']) }))];
  const r = await lay(tables, [link('a', 'A', 'ORDER', 'ORDER_ID'), link('b', 'B', 'ORDER', 'ORDER_ID', { parents: '0..1' }), link('c', 'C', 'ORDER', 'ORDER_ID')]);
  const y = (id) => start(r.edges.get(id)).y;
  assert.equal(y('a'), y('c'));
  assert.notEqual(y('a'), y('b'));
  for (const id of ['a', 'b', 'c']) assert.equal(rowAt(r, 'ORDER', start(r.edges.get(id))), 'ID');
});

test('a column with many different links gets a taller row, so their signs never touch', async () => {
  const kids = ['A', 'B', 'C', 'D'];
  const tables = [table('ORDER', [col('ID', true), col('DAY')], { linked: new Set(['ID', 'DAY']) }), ...kids.map((n) => table(n, [col('ORDER_ID')], { linked: new Set(['ORDER_ID']) }))];
  const looks = [['fk', '1'], ['fk', '0..1'], ['logical', '1'], ['logical', '0..1']];
  for (const detail of ['keys', 'names']) {
    const r = await lay(tables, looks.map(([kind, parents], i) => link('l' + i, kids[i], 'ORDER', 'ORDER_ID', { kind, parents })), detail);
    const ys = looks.map((_, i) => start(r.edges.get('l' + i)).y).sort((a, b) => a - b);
    for (let i = 1; i < 4; i++) assert.ok(ys[i] - ys[i - 1] >= 11, `${detail}: ${ys}`);
    const box = r.s.boxes.get('ORDER');
    assert.equal(box.height, box.head + box.heights.reduce((a, b) => a + b, 0));
    for (let i = 0; i < 4; i++) assert.equal(rowAt(r, 'ORDER', start(r.edges.get('l' + i))), detail === 'keys' ? 'ID' : 'head');
  }
});

test('the triangle of a subtype sits outside its parent’s box', () => {
  assert.match(B.triangle(100, 50, 1), /^M100,50L112,/);
  assert.match(B.triangle(100, 50, -1), /^M100,50L88,/);
});

test('a very long name does not make a very wide box', () => {
  const s = B.schema({ tables: [table('T'.repeat(300), [col('C'.repeat(300), true)])], others: [], links: [], detail: 'all' });
  assert.ok(s.nodes[0].width <= B.MAX_WIDTH);
});

test('an outside target takes links on its edge', async () => {
  const r = await lay([table('ORDER', [col('STORE_ID')], { linked: new Set(['STORE_ID']) })], [link('a', 'ORDER', 'x:Stores', 'STORE_ID', { toCol: null })], 'keys', [{ id: 'x:Stores', width: 180, height: 60 }]);
  const n = r.at.get('x:Stores'), p = start(r.edges.get('a'));
  assert.equal(p.x, n.x + n.width);
  assert.equal(p.y, n.y + 30);
});

test('no link crosses a table, and each end is straight for the length of its crow’s foot', async () => {
  // 45 tables: hubs with many children, chains, loops back, a table linked to itself
  const n = 45, tables = [], links = [];
  for (let i = 0; i < n; i++) tables.push(table('T' + i, [col('ID', true), ...Array.from({ length: i % 9 }, (_, k) => col('C' + k)), col('P1'), col('P2')], { linked: new Set(['ID', 'P1', 'P2']), faded: i > 36 }));
  for (let i = 1; i < n; i++) {
    links.push(link('p' + i, 'T' + i, 'T' + (i % 3 ? i % 4 : i >> 1), 'P1', { parents: i % 2 ? '1' : '0..1' }));
    if (i % 2) links.push(link('q' + i, 'T' + i, 'T' + ((i * 7) % n), 'P2', { kind: 'logical' }));
  }
  links.push(link('self', 'T5', 'T5', 'P2'), link('back', 'T1', 'T30', 'P2'));
  for (const detail of ['all', 'keys', 'names']) {
    const r = await lay(tables, links, detail);
    for (const e of r.edges.values()) {
      const s = e.sections[0], pts = [s.startPoint, ...(s.bendPoints || []), s.endPoint];
      for (let i = 1; i < pts.length; i++) {
        const [a, b] = [pts[i - 1], pts[i]];
        for (const t of r.at.values()) {
          const inside = Math.max(a.x, b.x) > t.x + 1 && Math.min(a.x, b.x) < t.x + t.width - 1 && Math.max(a.y, b.y) > t.y + 1 && Math.min(a.y, b.y) < t.y + t.height - 1;
          assert.ok(!inside, `${detail}: link ${e.id} crosses ${t.id}`);
        }
      }
      assert.ok(pts[1].x - pts[0].x >= B.FOOT, `${detail}: ${e.id} turns too soon after its parent`);
      assert.ok(pts.at(-1).x - pts.at(-2).x >= B.FOOT, `${detail}: ${e.id} turns too late before its child`);
    }
  }
});

test('a crow’s foot for each usual count, none for another', () => {
  const all = ['1', '0..1', '0..N', '1..N', 'N'].map((c) => B.foot(c, 0, 0, 1));
  assert.ok(all.every(Boolean));
  assert.equal(new Set(all).size, 5);
  assert.equal(B.foot('0..n', 0, 0, 1), B.foot('0..N', 0, 0, 1));
  assert.equal(B.foot('0..*', 0, 0, 1), B.foot('0..N', 0, 0, 1));
  for (const c of ['2..5', '', undefined, 'constructor']) assert.equal(B.foot(c, 0, 0, 1), null);
  assert.notEqual(B.foot('1', 0, 0, 1), B.foot('1', 0, 0, -1));
});
