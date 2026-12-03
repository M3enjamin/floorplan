// Spring Security: who may call each Spring endpoint, read from the SecurityFilterChains (in @Order, the
// first chain claiming an address deciding alone, then its first matching rule) and from @PreAuthorize on the
// handler; Health judges each endpoint by that rule, and flags an endpoint any signed-in user can call among
// neighbours that each need a role.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { lib, makeProject, run, readGraph, openEndpoints, cleanup } from './helpers.mjs';

const { patternMatches, chainsOf } = await lib('spring-security.mjs');

const ROLES = `package com.shop.security;

public final class Roles {
    public static final String USER = "USER";
    public static final String ADMIN = "ADMIN";
}
`;

// the orders module's chain: claims /orders and /orders/**, roles taken from another class
const ORDERS_CHAIN = `package com.shop.orders.config;

import static com.shop.security.Roles.ADMIN;
import static com.shop.security.Roles.USER;

@Configuration
public class OrdersSecurityConfig {
    private static final String ORDERS = "/orders";

    @Bean
    @Order(1)
    public SecurityFilterChain ordersChain(HttpSecurity http) throws Exception {
        http.securityMatcher(ORDERS, ORDERS + "/**")
                .authorizeHttpRequests(requests -> requests
                        // .requestMatchers(HttpMethod.DELETE, ORDERS + "/*").permitAll()   (an old rule, commented out)
                        .requestMatchers(HttpMethod.GET, ORDERS).hasAnyRole(USER, ADMIN)
                        .requestMatchers(HttpMethod.POST, ORDERS).hasRole(ADMIN)
                        .requestMatchers(HttpMethod.DELETE, ORDERS + "/*").hasRole(ADMIN)
                        .requestMatchers(HttpMethod.POST, ORDERS + "/import").denyAll()
                        .anyRequest().hasRole(ADMIN));
        return http.build();
    }
}
`;

// the app's fallback chain: everything else, with a few public addresses
const APP_CHAIN = `package com.shop.config;

@Configuration
public class AppSecurityConfig {
    @Bean
    @Order(100)
    SecurityFilterChain fallback(HttpSecurity http) throws Exception {
        return http
                .authorizeHttpRequests(a -> a
                        .requestMatchers(HttpMethod.GET, "/status").permitAll()
                        .requestMatchers(HttpMethod.POST, "/sign-up-requests").permitAll()
                        .anyRequest().authenticated())
                .build();
    }
}
`;

// shipped in a test-support library: lets everything through, and must not count
const TEST_CHAIN = `package com.shop.test;

@Configuration
public class OpenTestSecurityConfig {
    @Bean
    @Order(-10)
    SecurityFilterChain everything(HttpSecurity http) throws Exception {
        return http.authorizeHttpRequests(a -> a.anyRequest().permitAll()).build();
    }
}
`;

const ORDERS_CONTROLLER = `package com.shop.orders.web;

@RestController
public class OrderController {

    @GetMapping("/orders")
    public List<Order> list() { return service.list(); }

    @PostMapping("/orders")
    public Order create(@RequestBody Order order) { return service.create(order); }

    @DeleteMapping("/orders/{id}")
    public void delete(@PathVariable Long id) { service.delete(id); }

    @PostMapping("/orders/import")
    public void importAll() { service.importAll(); }

    // "/orders-archive" isn't under "/orders/**": it falls through to the app's fallback chain
    @DeleteMapping("/orders-archive/{id}")
    public void deleteArchived(@PathVariable Long id) { service.deleteArchived(id); }
}
`;

const ACCOUNT_CONTROLLER = `package com.shop.account.web;

@RestController
public class AccountController {

    @GetMapping("/status")
    public String status() { return "ok"; }

    @PostMapping("/sign-up-requests")
    public void requestSignUp(@RequestBody SignUp s) { service.request(s); }

    @PreAuthorize("hasRole('ADMIN')")
    @PutMapping("/accounts/{id}/lock")
    public void lock(@PathVariable Long id) { service.lock(id); }

    @GetMapping("/accounts/me")
    public Account me() { return service.me(); }
}
`;

let root, graph, summary;
before(() => {
  root = makeProject({
    'api/src/main/java/com/shop/security/Roles.java': ROLES,
    'api/src/main/java/com/shop/orders/config/OrdersSecurityConfig.java': ORDERS_CHAIN,
    'api/src/main/java/com/shop/config/AppSecurityConfig.java': APP_CHAIN,
    'shop-test-support/src/main/java/com/shop/test/OpenTestSecurityConfig.java': TEST_CHAIN,
    'api/src/main/java/com/shop/orders/web/OrderController.java': ORDERS_CONTROLLER,
    'api/src/main/java/com/shop/account/web/AccountController.java': ACCOUNT_CONTROLLER,
  }, { arch: {
    project: { name: 'spring-app', summary: 'Test fixture.' },
    nodes: [
      { id: 'api', label: 'API', kind: 'service', summary: 'The server.', paths: ['api/**'] },
      { id: 'support', label: 'Test support', kind: 'library', summary: 'Shared test helpers.', paths: ['shop-test-support/**'] },
    ],
  } });
  summary = run('scan.mjs', root);
  run('build.mjs', root, '--no-claude-md');
  graph = readGraph(root);
});
after(() => cleanup(root));

const sec = (m, p) => {
  const r = graph.routes.find((x) => x.m === m && x.p === p);
  return r?.sec && `${r.sec.rule}${r.sec.roles?.length ? ' ' + r.sec.roles.join(',') : ''} @${r.sec.f.split('/').pop()}:${r.sec.l}`;
};

test('each endpoint gets the rule of the first chain that claims it, then of that chain’s first matching rule', () => {
  assert.equal(sec('GET', '/orders'), 'roles USER,ADMIN @OrdersSecurityConfig.java:16');
  assert.equal(sec('POST', '/orders'), 'roles ADMIN @OrdersSecurityConfig.java:17');
  assert.equal(sec('DELETE', '/orders/{id}'), 'roles ADMIN @OrdersSecurityConfig.java:18');
  assert.equal(sec('POST', '/orders/import'), 'nobody @OrdersSecurityConfig.java:19');
  assert.equal(sec('DELETE', '/orders-archive/{id}'), 'signed-in @AppSecurityConfig.java:12');
  assert.equal(sec('POST', '/sign-up-requests'), 'public @AppSecurityConfig.java:11');
  assert.equal(sec('GET', '/accounts/me'), 'signed-in @AppSecurityConfig.java:12');
});

test('@PreAuthorize on the handler narrows the chain’s rule', () => {
  assert.equal(sec('PUT', '/accounts/{id}/lock'), 'roles ADMIN @AppSecurityConfig.java:12');
  assert.equal(graph.routes.find((r) => r.p === '/accounts/{id}/lock').sec.annotated, true);
});

test('the scan summary counts the chains and the rules (a test-support chain and a commented-out rule left out)', () => {
  assert.match(summary, /SPRING SECURITY {2}2 filter chain\(s\): 2 endpoint\(s\) open to anyone, 2 for any signed-in user, 4 for some roles, 1 closed to everyone/);
});

test('Health: endpoints open to anyone are reported, closed and role-checked ones are not', () => {
  assert.deepEqual(openEndpoints(graph), ['POST /sign-up-requests']);
  const checked = graph.health.checked.find((c) => c.check === 'endpoints');
  assert.equal(checked.checked, true, checked.text);
});

test('Health: an endpoint any signed-in user can call among neighbours that each need a role is flagged', () => {
  const weaker = graph.health.issues.find((i) => i.kind === 'weaker-endpoint');
  assert.ok(weaker, 'expected a weaker-endpoint issue');
  const named = weaker.items.map((id) => graph.routes[+id.slice(2)]).map((r) => `${r.m} ${r.p}`);
  // /accounts/me is in a controller where most endpoints need no role: not flagged
  assert.deepEqual(named, ['DELETE /orders-archive/{id}']);
  assert.equal(weaker.severity, 'high');
  assert.match(Object.values(weaker.notes)[0], /AppSecurityConfig\.java:12\); the 3 other endpoints of OrderController need USER or ADMIN/);
});

test('address patterns: ** and * and {var}, and an endpoint’s parameter only matching a wildcard', () => {
  assert.equal(patternMatches('/orders/**', '/orders'), true);
  assert.equal(patternMatches('/orders/**', '/orders/{id}/lines'), true);
  assert.equal(patternMatches('/orders/**', '/orders-archive/{id}'), false);
  assert.equal(patternMatches('/orders/*', '/orders/{id}'), true);
  assert.equal(patternMatches('/orders/*', '/orders/{id}/lines'), false);
  assert.equal(patternMatches('/orders/{id}', '/orders/{orderId}'), true);
  assert.equal(patternMatches('/orders/import', '/orders/{id}'), false);
  assert.equal(patternMatches('/files/{*path}', '/files/a/b'), true);
  assert.equal(patternMatches('/v*/orders', '/v2/orders'), true);
});

test('a chain whose matcher can’t be read gives no verdict rather than a wrong one', () => {
  const chains = chainsOf(`class C {
    @Order(1) SecurityFilterChain c(HttpSecurity http) {
      return http.securityMatcher(paths()).authorizeHttpRequests(a -> a.anyRequest().permitAll()).build();
    }
  }`, 'C.java', new Map());
  assert.deepEqual(chains, []);
});
