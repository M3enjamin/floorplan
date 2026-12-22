// Where the Data view puts its tables: the groups of linked tables it finds, the levels of the pipeline, and the
// three placements of its own.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bigSchema, col, link, loadUi, table } from './helpers/data-schemas.mjs';

const { FloorplanBoxes: B, FloorplanLayout: L } = loadUi('32-data-layout.js', '34-data-boxes.js');
const OWN = ['compact', 'pipeline', 'snowflake'];
const GAPS = { gapX: 96, gapY: 40 };
const graph = ({ tables, links, others = [] }, detail = 'keys') => B.schema({ tables, links, others, detail, sides: 'free' });
const key = () => [col('ID', true), col('P')];
/** Tables and links from 'CHILD PARENT' pairs; a lone name is a table with no links. */
function small(...pairs) {
  const ids = [...new Set(pairs.flatMap((p) => p.split(' ')))].sort();
  return { tables: ids.map((id) => table(id, key(), { linked: new Set(['ID', 'P']) })), links: pairs.filter((p) => p.includes(' ')).map((p, i) => link('l' + i, ...p.split(' '), 'P')) };
}
const knot = (n, size) => Array.from({ length: size }, (_, i) => Array.from({ length: i }, (_, j) => `${n}${i} ${n}${j}`)).flat();
const middle = (n) => ({ x: n.x + n.width / 2, y: n.y + n.height / 2 });
const far = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const mean = (list) => ({ x: list.reduce((t, p) => t + p.x, 0) / list.length, y: list.reduce((t, p) => t + p.y, 0) / list.length });

for (const layout of OWN) {
  test(`${layout}: tables keep their distance, and the same input gives the same drawing`, () => {
    for (const detail of ['all', 'keys', 'names']) {
      const g = graph(bigSchema(), detail), { children } = L.place(g, { layout, seed: 7, ...GAPS });
      assert.equal(children.length, 45);
      for (const [i, a] of children.entries()) {
        assert.ok(a.x % 8 === 0 && a.y % 8 === 0);
        for (const b of children.slice(0, i)) {
          const dx = Math.max(a.x - b.x - b.width, b.x - a.x - a.width), dy = Math.max(a.y - b.y - b.height, b.y - a.y - a.height);
          assert.ok(dx >= 96 || dy >= 40, `${detail}: ${a.id} and ${b.id} are ${dx}, ${dy} apart`);
        }
      }
      assert.deepEqual(L.place(g, { layout, seed: 7, ...GAPS }).children, children);
      assert.ok(g.nodes.every((n) => !('x' in n)), 'the graph itself is left alone');
    }
  });

  test(`${layout}: an empty group, one table, tables with no links`, () => {
    assert.deepEqual(L.place(graph(small()), { layout, seed: 1, ...GAPS }), { children: [], bands: [] });
    for (const n of [1, 12]) {
      const { children } = L.place(graph(small(...Array.from({ length: n }, (_, i) => 'T' + i))), { layout, seed: 1, ...GAPS });
      assert.equal(children.length, n);
      assert.ok(children.every((c) => Number.isFinite(c.x) && Number.isFinite(c.y)));
    }
  });
}

test('two knots of tables joined by one link are two clusters, and a table with no links is in none', () => {
  const c = L.clusters(graph(small(...knot('A', 5), ...knot('B', 5), 'A4 B4', 'ALONE')));
  assert.equal(c.size, 10);
  assert.deepEqual([...new Set(c.values())].sort(), [0, 1]);
  for (const n of ['A', 'B']) assert.equal(new Set([0, 1, 2, 3, 4].map((i) => c.get(n + i))).size, 1);
  assert.equal(c.has('ALONE'), false);
  assert.equal(L.clusters(graph(small('X X'))).size, 0, 'a link to itself makes no cluster');
});

test('compact keeps a cluster together', () => {
  const { children } = L.place(graph(small(...knot('A', 8), ...knot('B', 8), 'A7 B7')), { layout: 'compact', seed: 3, ...GAPS });
  const of = (n) => children.filter((c) => c.id.startsWith(n)).map(middle), a = of('A'), b = of('B');
  const spread = (list) => list.reduce((t, p) => t + far(p, mean(list)), 0) / list.length;
  assert.ok((spread(a) + spread(b)) / 2 < far(mean(a), mean(b)));
});

test('levels: a parent comes before its children, and a cycle shares one level', () => {
  const l = L.levels(graph(small('B A', 'C B', 'D E', 'E D', 'D B', 'F F')));
  assert.deepEqual(Object.fromEntries(l), { A: 0, B: 1, C: 2, D: 2, E: 2, F: 0 });
});

test('levels: a very long chain does not run out of stack', () => {
  const chain = Array.from({ length: 5000 }, (_, i) => `T${i + 1} T${i}`);
  assert.equal(L.levels(graph(small(...chain))).get('T5000'), 5000);
});

test('pipeline: a crowded level takes several columns under one band, and bands never overlap', () => {
  const roots = Array.from({ length: 30 }, (_, i) => `R${i}`);
  const g = graph({ ...small(...roots, 'C1 R1', 'C2 R2', 'D C1'), others: [{ id: '#more', width: 180, height: 52 }] });
  const { children, bands } = L.place(g, { layout: 'pipeline', seed: 1, ...GAPS }), levels = L.levels(g);
  assert.deepEqual(bands.map((b) => b.level), [0, 1, 2]);
  for (let i = 1; i < 3; i++) assert.ok(bands[i].x >= bands[i - 1].x + bands[i - 1].width);
  for (const c of children) {
    const b = bands[c.id === '#more' ? 2 : levels.get(c.id)];
    assert.ok(c.x >= b.x && c.x + c.width <= b.x + b.width, `${c.id} is outside its band`);
  }
  assert.ok(new Set(children.filter((c) => c.id.startsWith('R')).map((c) => c.x)).size > 1);
});

test('snowflake: the most linked table is the nearest to the middle', () => {
  const { children } = L.place(graph(small(...Array.from({ length: 14 }, (_, i) => `S${i} HUB`))), { layout: 'snowflake', seed: 1, ...GAPS });
  const at = mean(children.map(middle)), [first] = [...children].sort((a, b) => far(middle(a), at) - far(middle(b), at));
  assert.equal(first.id, 'HUB');
});
