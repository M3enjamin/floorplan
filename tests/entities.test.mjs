// The Data view: a project describes its database tables in floorplan/entities.json, and build.mjs checks the
// file and puts it in the map's data as graph.entities. A bad file never stops the map from building.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { shopApp, run, readGraph, writeJson, cleanup, FAKE_PASSWORD } from './helpers.mjs';

let root;
const entitiesFile = () => path.join(root, 'floorplan', 'entities.json');
/** Writes entities.json (an object, or raw text), builds, and returns { g, out }. */
function buildWith(data) {
  fs.rmSync(entitiesFile(), { force: true });
  if (typeof data === 'string') fs.writeFileSync(entitiesFile(), data);
  else if (data) writeJson(entitiesFile(), data);
  const out = run('build.mjs', root, '--no-claude-md');
  return { g: readGraph(root), out };
}
const doc = (over = {}) => ({
  schema: 'floorplan/entities@1',
  title: 'Database',
  groups: [{ id: 'SALES', label: 'Sales', summary: 'Orders.' }, { id: 'STOCK', label: 'Stock' }],
  entities: [
    { id: 'SALES.ORDER', group: 'SALES', label: 'ORDER', kind: 'business', columns: [{ name: 'ID', type: 'BIGINT', pk: true, required: true }] },
    { id: 'SALES.ORDER_LINE', group: 'SALES', label: 'ORDER_LINE', kind: 'business' },
    { id: 'STOCK.ITEM', group: 'STOCK', label: 'ITEM', kind: 'reference' },
  ],
  relations: [
    { from: { entity: 'SALES.ORDER_LINE', columns: ['ORDER_ID'] }, to: { entity: 'SALES.ORDER', columns: ['ID'] }, kind: 'fk', card: { parents: '1', children: '0..N' } },
    { from: { entity: 'SALES.ORDER_LINE', columns: ['ITEM_ID'] }, to: { entity: 'STOCK.ITEM', columns: ['ID'] }, kind: 'logical', card: { parents: '0..1', children: '0..N' } },
    { from: { entity: 'STOCK.ITEM', columns: ['ID'] }, to: { entity: 'SALES.ORDER', columns: ['ID'] }, kind: 'inheritance', card: { parents: '1', children: '0..1' } },
  ],
  ...over,
});

before(() => { root = shopApp(); run('scan.mjs', root); });
after(() => cleanup(root));

test('no entities file, no entities in the graph', () => {
  const { g } = buildWith(null);
  assert.equal(g.entities, undefined);
});

test('a valid file is in the graph', () => {
  const { g } = buildWith(doc());
  assert.equal(g.entities.entities.length, 3);
  assert.equal(g.entities.relations.length, 3);
  assert.deepEqual(g.entities.relations[0].card, { parents: '1', children: '0..N' });
  assert.deepEqual(g.entities.relations.map((r) => r.kind), ['fk', 'logical', 'inheritance']);
  assert.equal(g.entities.title, 'Database');
});

test('invalid JSON warns and builds', () => {
  const { g, out } = buildWith('{ not json');
  assert.match(out, /entities.json is not valid JSON/);
  assert.equal(g.entities, undefined);
  assert.ok(g.files.length > 0);
});

test('a wrong schema warns and is ignored', () => {
  const { g, out } = buildWith(doc({ schema: 'floorplan/entities@2' }));
  assert.match(out, /entities.json: unknown schema/);
  assert.equal(g.entities, undefined);
});

test('duplicate ids and broken relations are left out', () => {
  const d = doc();
  d.entities.push({ id: 'SALES.ORDER', group: 'SALES', label: 'again' });
  d.relations.push({ from: { entity: 'SALES.ORDER_LINE' }, to: { entity: 'SALES.GONE' }, kind: 'fk' });
  const { g, out } = buildWith(d);
  assert.equal(g.entities.entities.filter((e) => e.id === 'SALES.ORDER').length, 1);
  assert.equal(g.entities.entities.find((e) => e.id === 'SALES.ORDER').label, 'ORDER');
  assert.match(out, /duplicate entity/);
  assert.equal(g.entities.relations.length, 3);
  assert.match(out, /relation .* unknown entity/);
});

test('external targets are kept', () => {
  const d = doc();
  d.relations.push({ from: { entity: 'SALES.ORDER', columns: ['STORE_ID'] }, to: { external: 'Store directory' }, kind: 'logical' });
  const { g } = buildWith(d);
  const r = g.entities.relations.find((x) => x.to.external);
  assert.equal(r.to.external, 'Store directory');
  assert.equal(r.to.entity, undefined);
});

test('entities without a known group land in Other', () => {
  const d = doc();
  d.entities.push({ id: 'X.LOST', group: 'NOPE', label: 'LOST' });
  const { g, out } = buildWith(d);
  assert.equal(g.entities.entities.find((e) => e.id === 'X.LOST').group, 'other');
  assert.ok(g.entities.groups.some((x) => x.id === 'other' && x.label === 'Other'));
  assert.match(out, /unknown group/);
});

test('code paths say whether they are on the map', () => {
  const d = doc();
  d.entities[0].code = ['shop-api/server.js', 'missing/File.java'];
  const { g, out } = buildWith(d);
  assert.deepEqual(g.entities.entities[0].code, [{ path: 'shop-api/server.js', onMap: true }, { path: 'missing/File.java', onMap: false }]);
  assert.match(out, /not on the map/);
});

test('secrets in text fields are masked', () => {
  const d = doc();
  d.entities[0].summary = `Connects with DB_PASSWORD = "${FAKE_PASSWORD}"`;
  const { g } = buildWith(d);
  assert.match(g.entities.entities[0].summary, /DB_PASSWORD/);
  assert.ok(!fs.readFileSync(path.join(root, 'floorplan', 'graph.json'), 'utf8').includes(FAKE_PASSWORD));
});

test('the page carries the data view and its data', () => {
  fs.copyFileSync(path.join(import.meta.dirname, 'fixtures', 'entities', 'entities.json'), entitiesFile());
  run('build.mjs', root, '--no-claude-md');
  const html = fs.readFileSync(path.join(root, 'floorplan', 'index.html'), 'utf8');
  assert.ok(html.includes('/* ui/35-data.js */'));
  assert.ok(html.includes('"schema":"floorplan/entities@1"') || html.includes('Shop database'));
});

test('a relation to an unknown entity is dropped even when it also names an external target', () => {
  const d = doc();
  d.relations.push({ from: { entity: 'SALES.ORDER' }, to: { entity: 'GONE.X', external: 'Store API' }, kind: 'logical' });
  const { g, out } = buildWith(d);
  assert.ok(!g.entities.relations.some((r) => r.to.entity === 'GONE.X'));
  assert.match(out, /relation .* unknown entity "GONE.X"/);
});

test('secrets in stats and outside targets are masked too', () => {
  const d = doc();
  const secret = `DB_PASSWORD = "${FAKE_PASSWORD}"`;
  d.entities[0].stats = [{ label: 'Connection', value: secret }];
  d.relations[0].stats = [{ label: 'Source', value: secret }];
  d.relations.push({ from: { entity: 'SALES.ORDER' }, to: { external: `Store API, ${secret}` }, kind: 'logical' });
  const { g } = buildWith(d);
  assert.equal(g.entities.relations.length, 4);
  assert.ok(!fs.readFileSync(path.join(root, 'floorplan', 'graph.json'), 'utf8').includes(FAKE_PASSWORD));
});

test('table warnings are counted with the others in the report', () => {
  const d = doc();
  d.entities.push({ ...d.entities[0] });
  const { out } = buildWith(d);
  assert.match(out, /^ {2}- entities\.json: duplicate entity "SALES\.ORDER"/m);
  assert.doesNotMatch(out, /^! entities\.json/m);
});

test('--check checks entities.json too', () => {
  fs.writeFileSync(entitiesFile(), '{ not json');
  const out = run('build.mjs', root, '--no-claude-md', '--check');
  assert.match(out, /entities\.json is not valid JSON/);
});

test('code not on the map is one warning, however many tables', () => {
  const d = doc();
  d.entities.forEach((e, i) => { e.code = [`gone/${i}.java`]; });
  const { out, g } = buildWith(d);
  assert.equal((out.match(/not on the map/g) || []).length, 1);
  assert.match(out, /3 tables have code that is not on the map/);
  assert.equal(g.entities.entities[2].code[0].onMap, false);
});

test('an unknown link kind warns and keeps its name', () => {
  const d = doc();
  d.relations[0].kind = 'weird';
  const { out, g } = buildWith(d);
  assert.match(out, /relation 0 has an unknown kind "weird"/);
  assert.equal(g.entities.relations[0].kind, 'weird');
});
