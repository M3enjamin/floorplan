// The Data view's input: a project can describe its database tables in floorplan/entities.json
// (format in docs/project-files.md). Floorplan never guesses this file. build.mjs checks it here and puts
// what is valid in the map's data as graph.entities; anything wrong is a warning, never a stopped build.
import fs from 'node:fs';
import { readJsonFile } from './common.mjs';

export const ENTITIES_SCHEMA = 'floorplan/entities@1';
const F = 'entities.json';
const KINDS = ['fk', 'logical', 'inheritance'];
const str = (v) => (typeof v === 'string' ? v : '');
const strList = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []);
const stats = (v) => (Array.isArray(v) ? v.filter((s) => s && typeof s === 'object').map((s) => ({ label: str(s.label), value: s.value == null ? '' : String(s.value) })) : []);

/**
 * Reads and checks `file`. Returns null when it does not exist or cannot be used at all, else
 * { title, groups, entities, relations } with defaults filled in and bad entries left out.
 * `filesOnMap` is the Set of repo-relative paths on the map; `warn` and `scrub` are build's.
 */
export function loadEntities({ file, filesOnMap, warn, scrub }) {
  if (!fs.existsSync(file)) return null;
  let raw;
  try { raw = readJsonFile(file); } catch (e) { warn(`${F} is not valid JSON: ${e.message}`); return null; }
  if (!raw || typeof raw !== 'object' || raw.schema !== ENTITIES_SCHEMA) {
    warn(`${F}: unknown schema ${JSON.stringify(raw?.schema)} (expected "${ENTITIES_SCHEMA}"); the Data view is left out.`);
    return null;
  }

  const groups = [];
  const groupIds = new Set();
  for (const g of Array.isArray(raw.groups) ? raw.groups : []) {
    if (!g || typeof g.id !== 'string' || !g.id || groupIds.has(g.id)) continue;
    groupIds.add(g.id);
    groups.push({ id: g.id, label: str(g.label) || g.id, summary: str(g.summary) });
  }

  const entities = [];
  const byId = new Map();
  let lost = 0;
  const noCode = []; // tables whose code is not on the map: one warning for all of them
  for (const e of Array.isArray(raw.entities) ? raw.entities : []) {
    if (!e || typeof e.id !== 'string' || !e.id) { warn(`${F}: an entity without an id was left out.`); continue; }
    if (byId.has(e.id)) { warn(`${F}: duplicate entity "${e.id}"; only the first is kept.`); continue; }
    let group = str(e.group);
    if (!groupIds.has(group)) { lost++; group = 'other'; }
    const code = strList(e.code).map((p) => ({ path: p, onMap: filesOnMap.has(p) }));
    const missing = code.filter((c) => !c.onMap).map((c) => c.path);
    if (missing.length) noCode.push(`${e.id} (${missing[0]}${missing.length > 1 ? '…' : ''})`);
    const ent = {
      id: e.id, group, label: str(e.label) || e.id, kind: str(e.kind), summary: str(e.summary),
      columns: (Array.isArray(e.columns) ? e.columns : []).filter((c) => c && typeof c.name === 'string').map((c) => ({
        name: c.name, type: str(c.type), pk: !!c.pk, required: !!c.required, unique: !!c.unique, generated: !!c.generated,
      })),
      uniques: (Array.isArray(e.uniques) ? e.uniques : []).map(strList).filter((u) => u.length),
      stats: stats(e.stats), notes: strList(e.notes), code,
    };
    byId.set(ent.id, ent);
    entities.push(ent);
  }
  if (noCode.length) warn(`${F}: ${noCode.length} table${noCode.length > 1 ? 's have' : ' has'} code that is not on the map, shown as plain text: ${noCode.slice(0, 3).join(', ')}${noCode.length > 3 ? '…' : ''}`);
  if (lost) {
    warn(`${F}: ${lost} entit${lost > 1 ? 'ies have' : 'y has'} an unknown group and ${lost > 1 ? 'are' : 'is'} shown under "Other".`);
    if (!groupIds.has('other')) groups.push({ id: 'other', label: 'Other', summary: '' });
  }

  const relations = [];
  (Array.isArray(raw.relations) ? raw.relations : []).forEach((r, i) => {
    const from = str(r?.from?.entity);
    const to = str(r?.to?.entity);
    const external = str(r?.to?.external);
    const bad = !byId.has(from) ? from : (to || !external) && !byId.has(to) ? to : null;
    if (bad !== null) { warn(`${F}: relation ${i} points at an unknown entity "${bad}" and was left out.`); return; }
    const kind = str(r.kind) || 'fk';
    if (!KINDS.includes(kind)) warn(`${F}: relation ${i} has an unknown kind "${kind}"; it is drawn as a plain grey line (known: ${KINDS.join(', ')}).`);
    relations.push({
      from: { entity: from, columns: strList(r.from.columns) },
      to: external && !to ? { external, columns: strList(r.to.columns) } : { entity: to, columns: strList(r.to.columns) },
      kind,
      card: { parents: str(r.card?.parents), children: str(r.card?.children) },
      stats: stats(r.stats), note: str(r.note),
    });
  });

  const out = { title: str(raw.title) || 'Database', groups, entities, relations };
  scrub(out, ['title'], F, '');
  groups.forEach((g, i) => scrub(g, ['label', 'summary'], F, `groups[${i}]`));
  entities.forEach((e) => scrub(e, ['label', 'summary', 'notes'], F, `entities["${e.id}"]`));
  entities.forEach((e) => e.stats.forEach((st, j) => scrub(st, ['label', 'value'], F, `entities["${e.id}"].stats[${j}]`)));
  relations.forEach((r, i) => {
    scrub(r, ['note'], F, `relations[${i}]`);
    scrub(r.to, ['external'], F, `relations[${i}].to`);
    r.stats.forEach((st, j) => scrub(st, ['label', 'value'], F, `relations[${i}].stats[${j}]`));
  });
  return out;
}
