// OpenAPI contract-first servers: the endpoints are declared in an OpenAPI spec (openapi.yaml), and a
// generator (openapi-generator's Spring or Kotlin-Spring generator with `interfaceOnly`) turns each tag
// into an interface, `FirmeApi` for the tag `firme`, with one method per operation, named after its
// operationId. Those interfaces are generated at build time and usually not committed, so the project's
// own code only shows `class FirmeController implements FirmeApi` and `getFirmes(...)`, with no
// address on it. The endpoints are read from the spec and placed on the method that answers them.
//
// Operations nothing in the project implements are reported, not placed: often they're the spec of
// another service the code calls (a client generated from it), not an endpoint of this one.

import { parseYaml } from './serverless.mjs';

const SPEC_EXT = /\.(ya?ml|json)$/i;
// samples in a test folder describe no real endpoints (as for the other frameworks)
const TEST_DIR = /(^|\/)(tests?|__tests__|spec|specs|e2e|fixtures?)\//;
const METHODS = ['get', 'put', 'post', 'delete', 'options', 'head', 'patch', 'trace'];
const SERVER_LANGS = new Set(['java', 'kotlin']);
// cheap look before parsing: a spec says so near its top
const LOOKS_LIKE_SPEC = /(^|[{,])\s*["']?(openapi|swagger)["']?\s*:/m;

/** openapi-generator's name for a tag's interface: `vaccin-lot` and `vaccinLot` both give `VaccinLotApi`. */
export function tagInterface(tag) {
  const parts = String(tag || 'default').split(/[^A-Za-z0-9]+/).filter(Boolean);
  const name = parts.map((p) => p[0].toUpperCase() + p.slice(1)).join('');
  return /^[A-Za-z]/.test(name) ? `${name}Api` : null;
}

/** The method name an operationId becomes: kept as is when it's already a name, else camel-cased. */
export function operationMethod(id) {
  const s = String(id || '');
  if (/^[A-Za-z_$][\w$]*$/.test(s)) return s;
  const parts = s.split(/[^A-Za-z0-9]+/).filter(Boolean);
  if (!parts.length) return null;
  const name = parts.map((p, i) => (i ? p[0].toUpperCase() + p.slice(1) : p[0].toLowerCase() + p.slice(1))).join('');
  return /^[A-Za-z_$]/.test(name) ? name : null;
}

/** Every operation of a spec as { method, path, operationId, tags }; null when the text isn't a spec. */
export function specOperations(text, file) {
  if (!LOOKS_LIKE_SPEC.test(text)) return null;
  let doc;
  try { doc = /\.json$/i.test(file) ? JSON.parse(text) : parseYaml(text); } catch { return null; }
  if (!doc || typeof doc !== 'object' || !(doc.openapi || doc.swagger) || !doc.paths || typeof doc.paths !== 'object') return null;
  const ops = [];
  for (const [p, item] of Object.entries(doc.paths)) {
    if (!item || typeof item !== 'object' || typeof p !== 'string' || !p.startsWith('/')) continue;
    for (const m of METHODS) {
      const op = item[m];
      if (!op || typeof op !== 'object') continue;
      const tags = Array.isArray(op.tags) ? op.tags.filter((t) => typeof t === 'string') : [];
      ops.push({ method: m.toUpperCase(), path: p.replace(/\/+$/, '') || '/', operationId: typeof op.operationId === 'string' ? op.operationId : null, tags });
    }
  }
  return ops;
}

/** The interfaces a Java or Kotlin class declares it implements, with the class's line. */
function implementedInterfaces(src, lang) {
  const out = [];
  const re = /\bclass\s+\w+/g;
  let m;
  while ((m = re.exec(src))) {
    const brace = src.indexOf('{', m.index);
    if (brace < 0 || brace - m.index > 2000) continue;
    let header = src.slice(m.index, brace);
    let list = '';
    if (lang === 'kotlin') {
      // class X(private val api: OtherApi) : FirmeApi, Bar  — the constructor's types aren't implemented
      header = header.replace(/\((?:[^()]|\([^()]*\))*\)/g, '');
      const colon = header.indexOf(':');
      if (colon >= 0) list = header.slice(colon + 1);
    } else {
      const at = header.search(/\bimplements\b/);
      if (at >= 0) list = header.slice(at + 'implements'.length);
    }
    const line = src.slice(0, m.index).split('\n').length;
    for (const name of list.replace(/<[^<>]*>/g, '').match(/\b[A-Z]\w*\b/g) || []) out.push({ name, line });
  }
  return out;
}

/** The line where a method is declared (not called) in this file; 0 when it isn't. */
function methodLine(src, name) {
  const lines = src.split('\n');
  const call = new RegExp(`(?:[.=]|\\breturn)\\s*${name}\\s*\\(`);
  const decl = new RegExp(`(?:^|[\\s>\\]?])${name}\\s*\\(`);
  let fallback = 0;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (!decl.test(l) || call.test(l)) continue;
    if (/\b(public|protected|fun)\b/.test(l)) return i + 1;
    if (!fallback && !/;\s*$/.test(l)) fallback = i + 1;
  }
  return fallback;
}

/**
 * Endpoints from every OpenAPI spec in the project, each placed on the method that implements it.
 * @param files scan files ({ path, lang, tooLarge })
 * @param read  (path) => file text, '' when it can't be read
 * @returns { routes: [{ file, method, path, line, handler, framework, spec }], specs: [{ path, operations, placed }], unimplemented: [{ spec, method, path, operationId }] }
 */
export function openapiRoutes(files, read) {
  const specs = [];
  for (const f of files) {
    if (!SPEC_EXT.test(f.path) || TEST_DIR.test(f.path) || f.tooLarge) continue;
    const ops = specOperations(read(f.path), f.path);
    if (ops && ops.length) specs.push({ path: f.path, ops });
  }
  if (!specs.length) return { routes: [], specs: [], unimplemented: [] };

  // who implements which interface, read once
  const implementers = new Map(); // interface name -> [{ file, line, src }]
  const sources = [];
  for (const f of files) {
    if (!SERVER_LANGS.has(f.lang) || TEST_DIR.test(f.path) || f.tooLarge) continue;
    const src = read(f.path);
    if (!src || !/\bclass\b/.test(src)) continue;
    const ifaces = implementedInterfaces(src, f.lang).filter((x) => /Api$/.test(x.name));
    if (!ifaces.length) continue;
    const entry = { file: f.path, src };
    sources.push(entry);
    for (const x of ifaces) {
      if (!implementers.has(x.name)) implementers.set(x.name, []);
      implementers.get(x.name).push({ ...entry, line: x.line });
    }
  }

  const routes = [], unimplemented = [], summary = [];
  for (const spec of specs) {
    let placed = 0;
    for (const op of spec.ops) {
      const handler = operationMethod(op.operationId);
      let hit = null;
      if (handler) {
        // first the classes implementing the operation's tag interface, then any class implementing some *Api
        const byTag = (op.tags.length ? op.tags : ['default']).flatMap((t) => implementers.get(tagInterface(t)) || []);
        for (const c of byTag) { const l = methodLine(c.src, handler); if (l) { hit = { file: c.file, line: l }; break; } }
        if (!hit) {
          const found = sources.map((s) => ({ file: s.file, line: methodLine(s.src, handler) })).filter((x) => x.line);
          if (found.length === 1) hit = found[0];
        }
        if (!hit && byTag.length === 1) hit = { file: byTag[0].file, line: byTag[0].line };
      }
      if (!hit) { unimplemented.push({ spec: spec.path, method: op.method, path: op.path, operationId: op.operationId }); continue; }
      placed++;
      routes.push({ file: hit.file, method: op.method, path: op.path, line: hit.line, handler, framework: 'openapi', spec: spec.path });
    }
    summary.push({ path: spec.path, operations: spec.ops.length, placed });
  }
  const seen = new Set();
  return {
    routes: routes.filter((r) => { const k = `${r.method}|${r.path}`; if (seen.has(k)) return false; seen.add(k); return true; }),
    specs: summary,
    unimplemented,
  };
}
