// The Data view's table boxes: which columns show, where each link meets its column, and the crow's foot at each
// end. The real layout engine runs here, so a link drawn across a table fails a test rather than a reader.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ELK, assertClean, bigSchema, col, link, loadUi, rowAt as rowOf, table } from './helpers/data-schemas.mjs';

const B = loadUi('34-data-boxes.js').FloorplanBoxes;
const names = (rows) => rows.map((c) => c.name);

async function lay(tables, links, detail = 'keys', others = []) {
  const s = B.schema({ tables, others, links, detail });
  const laid = await new ELK().layout({ id: 'root', layoutOptions: { ...B.LEFT_RIGHT[0] }, children: s.nodes, edges: s.edges });
  return { s, at: new Map(laid.children.map((n) => [n.id, n])), edges: new Map(laid.edges.map((e) => [e.id, e])) };
}
const start = (e) => e.sections[0].startPoint, end = (e) => e.sections[0].endPoint;
const rowAt = (r, id, p) => rowOf(r.s, r.at.get(id), p);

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

test('left to right: no link crosses a table or runs along another parent’s, and each end is straight', async () => {
  const big = bigSchema();
  for (const detail of ['all', 'keys', 'names']) {
    const r = await lay(big.tables, big.links, detail);
    assertClean(B, big, r.s, { children: [...r.at.values()], edges: [...r.edges.values()] }, detail);
  }
});

test('an unknown stored layout falls back to compact', () => {
  for (const v of ['compact', 'left-right', 'pipeline', 'snowflake']) assert.equal(B.layoutOf(v), v);
  for (const v of ['flow', undefined, null, 3, 'constructor']) assert.equal(B.layoutOf(v), 'compact');
});

const portY = (s, nodeId, portId) => s.nodes.find((n) => n.id === nodeId).ports.find((p) => p.id === portId).y;

test('one column pointing at two parents gets one height per parent', () => {
  const tables = [table('A', [col('ID', true)]), table('B', [col('ID', true)]), table('X', [col('REF')], { linked: new Set(['REF']) })];
  for (const sides of ['fixed', 'free']) {
    const s = B.schema({ tables, others: [], links: [link('a', 'X', 'A', 'REF'), link('b', 'X', 'B', 'REF')], detail: 'keys', sides });
    const [a, b] = s.edges.map((e) => portY(s, 'X', e.targets[0]));
    assert.ok(Math.abs(a - b) >= 16, `${sides}: ${a} ${b}`);
    assert.deepEqual(s.edges.map((e) => e.parent), ['A', 'B']);
  }
});

test('with free sides, a key that is both a parent’s and a child’s never uses one height twice', () => {
  const tables = ['A', 'B', 'C'].map((n) => table(n, [col('ID', true), col('A_ID')], { linked: new Set(['ID', 'A_ID']) }));
  const s = B.schema({ tables, others: [], links: [link('fk', 'B', 'A', 'A_ID'), link('sub', 'A', 'C', 'ID', { kind: 'inheritance' })], detail: 'keys', sides: 'free' });
  assert.ok(Math.abs(portY(s, 'A', s.edges[0].sources[0]) - portY(s, 'A', s.edges[1].targets[0])) >= 16);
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
