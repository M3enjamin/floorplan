// The Data view's links: they go round the tables, never along another parent's, and each parent has its colour.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ELK, assertClean, bigSchema, col, link, loadUi, points, table } from './helpers/data-schemas.mjs';

const { FloorplanBoxes: B, FloorplanRoute: R } = loadUi('32-data-layout.js', '33-data-route.js', '34-data-boxes.js');
const OWN = ['compact', 'pipeline', 'snowflake'];
const graph = (d, detail = 'keys') => B.schema({ others: [], ...d, detail, sides: 'free' });
const pair = (n) => table(n, [col('ID', true), col('P'), col('Q')], { linked: new Set(['ID', 'P', 'Q']) });

for (const layout of OWN) for (const detail of ['all', 'keys', 'names']) {
  test(`${layout}, ${detail}: every link is drawn, round the tables, straight at its ends`, async () => {
    const big = bigSchema(), g = graph(big, detail), laid = await R.arrange(g, layout);
    assertClean(B, big, g, laid, `${layout} ${detail}`);
    assert.deepEqual(laid.failed, []);
  });
}

test('the same tables are drawn the same way twice', async () => {
  const g = graph(bigSchema(31));
  assert.deepEqual(await R.arrange(g, 'compact'), await R.arrange(g, 'compact'));
});

test('two links between the same two tables, and a table linked to itself', async () => {
  const d = { tables: [pair('A'), pair('B')], links: [link('one', 'B', 'A', 'P'), link('two', 'B', 'A', 'Q', { parents: '0..1' }), link('self', 'A', 'A', 'P')] };
  for (const layout of OWN) assertClean(B, d, graph(d), await R.arrange(graph(d), layout), layout);
});

test('links that read the same between the same two tables each reach the child at a height of their own', async () => {
  // two keys of several columns that start with the same one, and a third link that only names hide behind the others
  const d = { tables: [pair('A'), pair('B')], links: [link('one', 'B', 'A', 'P'), link('two', 'B', 'A', 'P'), link('three', 'B', 'A', 'Q')], others: [] };
  for (const detail of ['keys', 'names']) for (const layout of [...OWN, 'left-right']) {
    const g = B.schema({ ...d, detail, sides: layout === 'left-right' ? 'fixed' : 'free' });
    const laid = layout === 'left-right' ? await R.leftRight(g, new ELK()) : await R.arrange(g, layout);
    assertClean(B, d, g, laid, `${layout} ${detail}`);
    const ys = laid.edges.map((e) => points(e).at(-1).y).sort((a, b) => a - b);
    for (let i = 1; i < ys.length; i++) assert.ok(ys[i] - ys[i - 1] >= 11, `${layout} ${detail}: ${ys}`);
  }
});

test('no tables, or no links: nothing to route', async () => {
  for (const layout of OWN) {
    assert.deepEqual(await R.arrange(graph({ tables: [], links: [] }), layout), { children: [], edges: [], failed: [], bands: [] });
    const lone = await R.arrange(graph({ tables: [pair('A'), pair('B')], links: [] }), layout);
    assert.equal(lone.children.length, 2);
    assert.deepEqual(lone.edges, []);
  }
});

test('a link with no way through makes room, and is never dropped', async () => {
  // a table with 40 columns that each point at another table: more lines than the usual gap between two columns holds
  const n = 40, names = Array.from({ length: n }, (_, i) => 'F' + i);
  const d = { tables: [table('WIDE', names.map((c) => col(c)), { linked: new Set(names) }), ...names.map((c) => pair('T' + c))], links: names.map((c) => link('l' + c, 'WIDE', 'T' + c, c)) };
  for (const layout of OWN) assertClean(B, d, graph(d), await R.arrange(graph(d), layout), layout);
});

test('links with too few ways out are still drawn, over one another if they must', () => {
  // 60 links to 60 parents leave one table between two walls: far more than the 6 lines each side has room for
  const names = Array.from({ length: 60 }, (_, i) => 'F' + i);
  const d = { tables: [table('WIDE', names.map((c) => col(c)), { linked: new Set(names) }), ...names.map((c) => pair('T' + c))], others: [{ id: 'left', width: 200, height: 1600 }, { id: 'right', width: 200, height: 1600 }], links: names.map((c) => link('l' + c, 'WIDE', 'T' + c, c)) };
  const g = graph(d), w = Math.ceil(g.nodes[0].width / 8) * 8;
  const children = g.nodes.map((n, i) => ({ ...n, ...(n.id === 'WIDE' ? { x: 0, y: 0 } : n.id === 'left' ? { x: -256, y: 0 } : n.id === 'right' ? { x: w + 56, y: 0 } : { x: (i % 10) * 320, y: 2000 + Math.floor(i / 10) * 240 }) }));
  assert.ok(R.route(g, children).failed.length > 0);
  const loose = R.route(g, children, { overlap: true });
  assert.deepEqual(loose.failed, []);
  assert.ok(loose.edges.every((e) => points(e).length > 1));
});

test('crossings are counted once each, and not where a link only ends on another', () => {
  const line = (id, parent, ...p) => ({ id, parent, sections: [{ startPoint: p[0], bendPoints: p.slice(1, -1), endPoint: p.at(-1) }] });
  const flat = line('a', 'A', { x: 0, y: 50 }, { x: 100, y: 50 }), down = { x: 50, y: 0 }, up = { x: 50, y: 100 };
  assert.equal(R.crossings([flat, line('b', 'B', down, up)]), 1);
  assert.equal(R.crossings([flat, line('b', 'B', down, { x: 50, y: 50 })]), 0);
  assert.equal(R.crossings([]), 0);
});

test('parents whose links run close get different colours', () => {
  const edges = Array.from({ length: 6 }, (_, i) => ({ id: 'e' + i, parent: 'P' + i, sections: [{ startPoint: { x: 0, y: i * 3 }, endPoint: { x: 100, y: i * 3 } }] }));
  assert.equal(new Set(R.colours(edges).values()).size, 6);
});

test('more than ten parents still each get one of the ten colours', () => {
  const edges = Array.from({ length: 25 }, (_, i) => ({ id: 'e' + i, parent: 'P' + i, sections: [{ startPoint: { x: 0, y: i * 3 }, endPoint: { x: 100, y: i * 3 } }] }));
  const c = R.colours(edges);
  assert.equal(c.size, 25);
  assert.ok([...c.values()].every((v) => Number.isInteger(v) && v >= 0 && v < 10));
  assert.equal(new Set(c.values()).size, 10);
});

test('150 tables are arranged in a few seconds', async () => {
  const g = graph(bigSchema(150)), t = Date.now();
  assert.deepEqual((await R.arrange(g, 'compact')).failed, []);
  assert.ok(Date.now() - t < 10000, `${Date.now() - t} ms`); // a loose bound: it guards against a runaway, not a slow machine
});

const fixed = (d, detail = 'keys') => B.schema({ others: [], ...d, detail });

test('left to right: clean at each level of detail, the same twice, and the graph is left alone', async () => {
  const big = bigSchema();
  for (const detail of ['all', 'keys', 'names']) {
    const g = fixed(big, detail), before = structuredClone(g.nodes), laid = await R.leftRight(g, new ELK());
    assertClean(B, big, g, laid, detail);
    assert.deepEqual(g.nodes, before);
    const places = (l) => [l.children.map((n) => [n.id, n.x, n.y]), l.edges.map((e) => [e.id, points(e)])]; // without the engine's own numbering
    if (detail === 'keys') assert.deepEqual(places(await R.leftRight(g, new ELK())), places(laid));
  }
});

test('left to right: each parent is left of its children', async () => {
  const names = Array.from({ length: 20 }, (_, i) => 'T' + i);
  const d = { tables: names.map(pair), links: names.slice(1).map((n, i) => link('l' + i, n, 'T' + (i >> 1), 'P')) };
  const { children } = await R.leftRight(fixed(d), new ELK()), at = new Map(children.map((n) => [n.id, n]));
  for (const l of d.links) assert.ok(at.get(l.to).x + at.get(l.to).width < at.get(l.from).x, l.id);
});

test('left to right: no tables at all', async () => {
  assert.deepEqual(await R.leftRight(fixed({ tables: [], links: [] }), new ELK()), { children: [], edges: [], failed: [], bands: [] });
});

/** Tables with many columns, all shown: a very large sheet for the router. */
function wideSchema(n, columns) {
  const big = bigSchema(n);
  for (const t of big.tables) t.entity.columns.push(...Array.from({ length: columns }, (_, i) => col('W' + i)));
  return big;
}

test('80 wide tables with every column shown are arranged in a moment', async () => {
  const wide = wideSchema(80, 40), g = graph(wide, 'all'), t = Date.now(), laid = await R.arrange(g, 'snowflake'), took = Date.now() - t;
  assertClean(B, wide, g, laid);
  assert.ok(took < 3500, `${took} ms`); // it took 7 s when each link searched the whole sheet
});

test('an arrangement nobody waits for any more stops', async () => {
  let asked = 0;
  for (const run of [(go) => R.arrange(graph(bigSchema()), 'compact', go), (go) => R.leftRight(B.schema({ ...bigSchema(), detail: 'keys' }), new ELK(), go)]) {
    asked = 0;
    assert.equal(await run(async () => ++asked < 2), null);
    assert.equal(asked, 2);
  }
});
