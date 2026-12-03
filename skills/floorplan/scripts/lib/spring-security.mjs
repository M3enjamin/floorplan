// Spring Security: who may call each endpoint of a Spring server. A server declares one or more
// SecurityFilterChain beans; each one claims some addresses (`securityMatcher(...)`, or all of them when it
// has none), and the chains are tried in @Order, the first that claims an address deciding alone. Inside a
// chain, `authorizeHttpRequests` lists rules (`requestMatchers(HttpMethod.GET, "/orders/*").hasRole(ADMIN)`,
// `anyRequest().authenticated()`), and the first rule that matches decides. A @PreAuthorize, @Secured or
// @RolesAllowed on the handler method or its class narrows that further.
//
// The result is one rule per endpoint, with where it was written: public (permitAll), signed-in
// (authenticated), roles (hasRole, hasAnyRole, hasAuthority…), or nobody (denyAll). Addresses no chain
// claims are left without a rule rather than guessed.

const TEST_DIR = /(^|\/)(tests?|__tests__|spec|specs|e2e|fixtures?)\/|(^|[/_-])tests?[/_-]/;
const SERVER_LANGS = new Set(['java', 'kotlin']);
const LOWEST = 2 ** 31 - 1; // Ordered.LOWEST_PRECEDENCE: a chain without @Order comes last
const VERBS = new Set(['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS', 'TRACE']);

/** The source without comments, string contents kept (and so with the same offsets and lines). */
export function stripComments(src) {
  let out = '', i = 0, q = null;
  while (i < src.length) {
    const c = src[i], n = src[i + 1];
    if (q) {
      out += c;
      if (c === '\\') { out += n ?? ''; i += 2; continue; }
      if (c === q) q = null;
      i++; continue;
    }
    if (c === '"' || c === "'") { q = c; out += c; i++; continue; }
    if (c === '/' && n === '/') { while (i < src.length && src[i] !== '\n') { out += ' '; i++; } continue; }
    if (c === '/' && n === '*') {
      out += '  '; i += 2;
      while (i < src.length && !(src[i] === '*' && src[i + 1] === '/')) { out += src[i] === '\n' ? '\n' : ' '; i++; }
      out += '  '; i += 2; continue;
    }
    out += c; i++;
  }
  return out;
}

/** The text between the bracket at `open` and its partner, strings respected; null when it never closes. */
function enclosed(src, open) {
  const pairs = { '(': ')', '{': '}' };
  const close = pairs[src[open]];
  let depth = 0, q = null;
  for (let i = open; i < src.length && i - open < 200000; i++) {
    const c = src[i];
    if (q) { if (c === '\\') i++; else if (c === q) q = null; continue; }
    if (c === '"' || c === "'") { q = c; continue; }
    if (c === src[open]) depth++;
    else if (c === close && --depth === 0) return src.slice(open + 1, i);
  }
  return null;
}

/** Arguments of a call, split on the commas at their own level. */
function splitArgs(text) {
  const out = [];
  let depth = 0, q = null, cur = '';
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { cur += c; if (c === '\\') { cur += text[++i] ?? ''; } else if (c === q) q = null; continue; }
    if (c === '"' || c === "'") { q = c; cur += c; continue; }
    if ('([{'.includes(c)) depth++;
    if (')]}'.includes(c)) depth--;
    if (c === ',' && depth === 0) { out.push(cur.trim()); cur = ''; continue; }
    cur += c;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

/** String constants a file declares: `static final String ORDERS = "/orders";`, `const val ORDERS = "/orders"`. */
function constantsOf(src) {
  const out = new Map();
  const re = /\b(?:static\s+final\s+String|final\s+static\s+String|const\s+val)\s+(\w+)\s*(?::\s*String\s*)?=\s*([^;\n]{1,400})/g;
  let m;
  while ((m = re.exec(src))) out.set(m[1], m[2].trim());
  return out;
}

/**
 * The text an expression stands for: string literals, constants (this file's, then the project's by name or
 * Class.NAME), joined with +. null when part of it can't be known.
 */
function textOf(expr, local, project, depth = 0) {
  if (depth > 6) return null;
  const parts = splitPlus(expr);
  let out = '';
  for (const p of parts) {
    const lit = /^"((?:[^"\\]|\\.)*)"$/.exec(p);
    if (lit) { out += lit[1]; continue; }
    const name = /^(?:[\w.]*\.)?(\w+)$/.exec(p)?.[1];
    if (!name) return null;
    const def = local.get(name) ?? project.get(name);
    if (def === undefined) return null;
    const v = textOf(def, local, project, depth + 1);
    if (v === null) return null;
    out += v;
  }
  return out;
}

function splitPlus(expr) {
  const out = [];
  let q = null, cur = '';
  for (let i = 0; i < expr.length; i++) {
    const c = expr[i];
    if (q) { cur += c; if (c === '\\') cur += expr[++i] ?? ''; else if (c === q) q = null; continue; }
    if (c === '"') { q = c; cur += c; continue; }
    if (c === '+') { out.push(cur.trim()); cur = ''; continue; }
    cur += c;
  }
  out.push(cur.trim());
  return out.filter(Boolean);
}

/** A role's name as written: hasRole(ADMIN), hasRole("ADMIN"), hasAuthority("ROLE_ADMIN") all give ADMIN. */
function roleName(arg, local, project) {
  const v = textOf(arg, local, project) ?? /(\w+)\s*$/.exec(arg)?.[1] ?? null;
  return v ? v.replace(/^ROLE_/, '') : null;
}

/** One authorization rule: { methods, patterns, rule, roles }, or the chain's catch-all when patterns is null. */
function readRule(matcherArgs, decision, decisionArgs, local, project) {
  const methods = [], patterns = [];
  let unknown = false;
  for (const a of matcherArgs ? splitArgs(matcherArgs) : []) {
    const verb = /^(?:HttpMethod\.)?([A-Z]+)$/.exec(a)?.[1];
    if (verb && VERBS.has(verb) && /HttpMethod\./.test(a)) { methods.push(verb); continue; }
    const t = textOf(a, local, project);
    if (t === null) unknown = true; else patterns.push(t);
  }
  let rule, roles = [];
  if (decision === 'permitAll') rule = 'public';
  else if (decision === 'denyAll') rule = 'nobody';
  else if (decision === 'authenticated' || decision === 'fullyAuthenticated') rule = 'signed-in';
  else if (/^has(Any)?(Role|Authority)$/.test(decision)) {
    rule = 'roles';
    roles = splitArgs(decisionArgs).map((a) => roleName(a, local, project)).filter(Boolean);
  } else if (decision === 'access') {
    // access("hasRole('ADMIN')") and the like: the roles it names, else a signed-in check of its own
    const named = [...decisionArgs.matchAll(/has(?:Any)?(?:Role|Authority)\(([^)]*)\)/g)].flatMap((m) => m[1].split(',').map((x) => x.trim().replace(/^['"]|['"]$/g, '').replace(/^ROLE_/, '')));
    rule = named.length ? 'roles' : /permitAll/.test(decisionArgs) ? 'public' : 'signed-in';
    roles = named;
  } else return null;
  return { methods, patterns: matcherArgs === null ? null : patterns, unknown, rule, roles };
}

/** Every SecurityFilterChain a file declares, with its order, the addresses it claims and its rules. */
export function chainsOf(src, file, project) {
  const code = stripComments(src);
  if (!/SecurityFilterChain/.test(code)) return [];
  if (/@TestConfiguration\b|@Profile\(\s*(?:value\s*=\s*)?\{?\s*"test"/.test(code)) return [];
  const local = constantsOf(code);
  const chains = [];
  const re = /\bSecurityFilterChain\s+(\w+)\s*\(|\bfun\s+(\w+)\s*\([^)]*\)\s*:\s*SecurityFilterChain\b/g;
  let m;
  while ((m = re.exec(code))) {
    const brace = code.indexOf('{', m.index);
    if (brace < 0) continue;
    const body = enclosed(code, brace);
    if (body === null) continue;
    const before = code.slice(Math.max(0, m.index - 400), m.index);
    const orderArg = [...before.matchAll(/@Order\s*\(\s*(?:value\s*=\s*)?([^)]+)\)/g)].pop()?.[1]?.trim();
    let order = LOWEST;
    if (orderArg) {
      if (/^-?\d+$/.test(orderArg)) order = Number(orderArg);
      else if (/HIGHEST_PRECEDENCE/.test(orderArg)) order = -LOWEST - 1 + (Number(/\+\s*(\d+)/.exec(orderArg)?.[1]) || 0);
      else if (/LOWEST_PRECEDENCE/.test(orderArg)) order = LOWEST - (Number(/-\s*(\d+)/.exec(orderArg)?.[1]) || 0);
      else { const v = textOf(orderArg, local, project); if (v !== null && /^-?\d+$/.test(v)) order = Number(v); }
    }
    const line = code.slice(0, m.index).split('\n').length;
    // the addresses it claims: securityMatcher("/a", "/b/**"), or securityMatchers(m -> m.requestMatchers(...))
    let claims = null;
    const sm = /\.securityMatchers?\s*\(/.exec(body);
    if (sm) {
      const inner = enclosed(body, sm.index + sm[0].length - 1) || '';
      const nested = /\.requestMatchers\s*\(/.exec(inner);
      const args = nested ? enclosed(inner, nested.index + nested[0].length - 1) || '' : inner;
      claims = [];
      for (const a of splitArgs(args)) {
        if (/^(?:HttpMethod\.)?[A-Z]+$/.test(a)) continue;
        const t = textOf(a, local, project);
        if (t === null) { claims = null; break; }
        claims.push(t);
      }
      if (claims && !claims.length) claims = null;
      if (claims === null) continue; // a matcher we can't read: better no verdict than a wrong one
    }
    // the rules, in order, from authorizeHttpRequests / authorizeRequests on
    const at = body.search(/\.authorize(?:Http)?Requests\s*\(/);
    const rules = [];
    if (at >= 0) {
      const rulesText = body.slice(at);
      const ruleRe = /\.(requestMatchers|antMatchers|mvcMatchers|anyRequest)\s*\(/g;
      let r;
      while ((r = ruleRe.exec(rulesText))) {
        const argsOpen = r.index + r[0].length - 1;
        const args = enclosed(rulesText, argsOpen);
        if (args === null) continue;
        const after = rulesText.slice(argsOpen + args.length + 2);
        const d = /^\s*\.\s*(\w+)\s*\(/.exec(after);
        if (!d) continue;
        const dArgs = enclosed(after, d[0].length - 1) ?? '';
        const rule = readRule(r[1] === 'anyRequest' ? null : args, d[1], dArgs, local, project);
        if (rule) rules.push({ ...rule, line: code.slice(0, brace + 1 + at + r.index).split('\n').length });
      }
    }
    chains.push({ file, line, name: m[1] || m[2], order, claims, rules });
  }
  return chains;
}

/** Does an address pattern (`/orders/**`, `/users/*`, `/a/{id}`) match an endpoint path (`/orders/{id}`)? */
export function patternMatches(pattern, routePath) {
  const split = (p) => p.replace(/\/+$/, '').split('/').filter((s, i) => i > 0 || s);
  const pat = split(pattern), path = split(routePath);
  // an endpoint's own parameter ({id}, :id) stands for any one value: it matches * and {x}, not a fixed word
  const isParam = (s) => /^\{[^}]*\}$|^:\w+$|^<[^>]*>$/.test(s);
  const seg = (p, s) => {
    if (p === '*' || /^\{[^}*]*\}$/.test(p)) return s.length > 0;
    if (isParam(s)) return false;
    if (!/[*?{]/.test(p)) return p === s;
    const re = new RegExp('^' + p.replace(/\{[^}]*\}/g, '\u0001').replace(/[.+^$|()[\]\\]/g, '\\$&').replace(/\*/g, '[^/]*').replace(/\?/g, '[^/]').replace(/\u0001/g, '[^/]+') + '$');
    return re.test(s);
  };
  const go = (i, j) => {
    if (i === pat.length) return j === path.length;
    const p = pat[i];
    if (p === '**' || /^\{\*\w*\}$/.test(p)) {
      for (let k = j; k <= path.length; k++) if (go(i + 1, k)) return true;
      return false;
    }
    return j < path.length && seg(p, path[j]) && go(i + 1, j + 1);
  };
  return go(0, 0);
}

/** Roles named by @PreAuthorize / @Secured / @RolesAllowed in a block of annotations; null when there is none. */
function annotationRule(text, local, project) {
  const pre = /@PreAuthorize\s*\(\s*(?:value\s*=\s*)?("(?:[^"\\]|\\.)*"(?:\s*\+\s*"(?:[^"\\]|\\.)*")*)/.exec(text);
  if (pre) {
    const expr = textOf(pre[1], local, project) ?? pre[1];
    if (/denyAll/.test(expr)) return { rule: 'nobody', roles: [] };
    if (/permitAll/.test(expr)) return { rule: 'public', roles: [] };
    const roles = [...expr.matchAll(/has(?:Any)?(?:Role|Authority)\(([^)]*)\)/g)].flatMap((x) => x[1].split(',').map((r) => r.trim().replace(/^['"]|['"]$/g, '').replace(/^ROLE_/, '')));
    return roles.length ? { rule: 'roles', roles } : { rule: 'signed-in', roles: [] };
  }
  const sec = /@(?:Secured|RolesAllowed)\s*\(\s*(?:value\s*=\s*)?\{?([^)}]*)\}?\s*\)/.exec(text);
  if (sec) return { rule: 'roles', roles: splitArgs(sec[1]).map((a) => roleName(a, local, project)).filter(Boolean) };
  return null;
}

/** The annotations just above a line (the handler's own), and the class's, read from a file. */
function annotationsFor(src, line, local, project) {
  const lines = src.split('\n');
  let i = line - 2, block = '';
  while (i >= 0 && i >= line - 30) {
    const l = lines[i].trim();
    if (!l || (/^[@)"]|^[\w.]+\s*=/.test(l) && !/[;{}]\s*$/.test(l))) { block = lines[i] + '\n' + block; i--; continue; }
    break;
  }
  const own = annotationRule(block, local, project);
  const cls = /\bclass\s+\w+/.exec(src);
  const head = cls ? src.slice(Math.max(0, cls.index - 1500), cls.index) : '';
  const classRule = annotationRule(head.slice(head.lastIndexOf(';') + 1), local, project);
  return own || classRule;
}

const label = (r) => (r.rule === 'roles' ? (r.roles.length ? r.roles.join(', ') : 'a role') : r.rule);

/**
 * The rule for every endpoint of a Spring server, from its SecurityFilterChains and method annotations.
 * @param files  scan files ({ path, lang, repo, tooLarge })
 * @param read   (path) => file text
 * @param routes scan routes ({ file, method, path, line }); those in Java or Kotlin files get `spring`
 * @returns { chains: [...], counts: { public, 'signed-in', roles, nobody, unclaimed } }
 */
export function springAccess(files, read, routes) {
  const java = files.filter((f) => SERVER_LANGS.has(f.lang) && !f.tooLarge);
  if (!java.length) return { chains: [], counts: null };
  const sources = new Map();
  const src = (p) => { if (!sources.has(p)) sources.set(p, stripComments(read(p) || '')); return sources.get(p); };
  // the project's string constants by name (Roles.ADMIN, Paths.ORDERS), for chains that use another class's
  const project = new Map();
  for (const f of java) {
    if (TEST_DIR.test(f.path)) continue;
    const s = read(f.path) || '';
    if (!/static\s+final\s+String|const\s+val/.test(s)) continue;
    for (const [k, v] of constantsOf(stripComments(s))) if (!project.has(k)) project.set(k, v);
  }
  const chains = [];
  for (const f of java) {
    if (TEST_DIR.test(f.path)) continue;
    const s = read(f.path) || '';
    if (!/SecurityFilterChain/.test(s)) continue;
    for (const c of chainsOf(s, f.path, project)) chains.push({ ...c, repo: f.repo });
  }
  if (!chains.length) return { chains: [], counts: null };
  const byRepo = new Map();
  for (const c of chains) { if (!byRepo.has(c.repo)) byRepo.set(c.repo, []); byRepo.get(c.repo).push(c); }
  for (const list of byRepo.values()) list.sort((a, b) => a.order - b.order);
  const repoOf = new Map(files.map((f) => [f.path, f.repo]));
  const counts = { public: 0, 'signed-in': 0, roles: 0, nobody: 0, unclaimed: 0 };
  for (const r of routes) {
    if (!/\.(java|kt|kts)$/.test(r.file) || TEST_DIR.test(r.file)) continue;
    const list = byRepo.get(repoOf.get(r.file));
    if (!list) continue;
    const chain = list.find((c) => !c.claims || c.claims.some((p) => patternMatches(p, r.path)));
    let found = null;
    if (chain) {
      for (const rule of chain.rules) {
        if (rule.methods.length && !rule.methods.includes(r.method)) continue;
        if (rule.patterns === null || rule.patterns.some((p) => patternMatches(p, r.path))) { found = rule; break; }
        if (rule.unknown) { found = null; break; } // a matcher we couldn't read may be the one: stop rather than guess
      }
    }
    if (!found) { counts.unclaimed++; continue; }
    let rule = { rule: found.rule, roles: found.roles };
    const s = src(r.file);
    const local = constantsOf(s);
    const ann = annotationsFor(s, r.line, local, project);
    // both must let the caller through: the annotation narrows the chain, it never opens a closed one
    if (ann && found.rule !== 'nobody') {
      if (ann.rule === 'nobody' || ann.rule === 'roles') rule = ann;
      else if (ann.rule === 'signed-in' && found.rule === 'public') rule = ann;
    }
    r.spring = { ...rule, label: label(rule), file: chain.file, line: found.line, chain: chain.name, ...(ann ? { annotated: true } : {}) };
    counts[rule.rule]++;
  }
  return { chains, counts };
}
