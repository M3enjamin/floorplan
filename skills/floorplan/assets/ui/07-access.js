// Who may call an endpoint, as the code's own security rules say (graph.routes[].sec, from the scan's
// lib/spring-security.mjs): shown in the endpoint's details, with the file and line the rule is written at.
// A blueprint says who may use each endpoint itself (06-blueprint.js), so this stays out of its way.
// Talks to the viewer only through window.Floorplan.
(() => {
  const SC = window.Floorplan;
  if (!SC || SC.graph.meta.blueprint) return;
  const { h } = SC;
  const WHO = {
    public: () => 'Anyone, without signing in',
    'signed-in': () => 'Any signed-in user',
    roles: (s) => (s.roles?.length ? `Signed-in users with the role ${s.roles.join(' or ')}` : 'Signed-in users with a particular role'),
    nobody: () => 'Nobody: every request is refused',
  };
  const RULE = { public: 'permitAll()', 'signed-in': 'authenticated()', roles: 'a role check', nobody: 'denyAll()' };

  SC.addPanelSection('item', (id) => {
    if (!id || typeof id !== 'string' || !id.startsWith('r:')) return '';
    const r = SC.routes[+id.slice(2)];
    const s = r && r.sec;
    if (!s || !WHO[s.rule]) return '';
    const where = s.f ? `${s.f.split('/').pop()}, line ${s.l}` : '';
    const how = SC.technical() ? ` (${s.rule === 'roles' && s.roles?.length ? `hasAnyRole(${s.roles.join(', ')})` : RULE[s.rule]})` : '';
    return `<div class="sec"><h3>Who may call it</h3><p class="pd">${h(WHO[s.rule](s) + how + '.')}</p>`
      + `<p class="pd" style="color:var(--text-2)">${h(`From the security rules${where ? ` in ${where}` : ''}${s.annotated ? ', narrowed by an annotation on the method' : ''}.`)}</p></div>`;
  });
})();
