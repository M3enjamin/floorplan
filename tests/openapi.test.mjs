// OpenAPI contract-first servers: endpoints declared in an OpenAPI spec and implemented through
// generated interfaces (openapi-generator, `interfaceOnly`) are placed on the method that answers them,
// in Java and Kotlin; operations nothing implements (the spec of a service the code calls) are reported,
// not placed; and the website's requests reach them.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { lib, makeProject, run, readGraph, routeKeys, cleanup } from './helpers.mjs';

const { tagInterface, operationMethod, specOperations } = await lib('openapi.mjs');

const SHOP_SPEC = `openapi: 3.0.3
info:
  title: Shop
  version: "1"
servers:
  - url: "http://{host}/{basePath}"
paths:
  /orders:
    get:
      tags: [order]
      operationId: listOrders
    post:
      tags: [order]
      operationId: createOrder
  /orders/{id}:
    parameters:
      - name: id
        in: path
    get:
      tags: [order]
      operationId: getOrder
  /orders/{id}/items:
    get:
      tags:
        - order-item
      operationId: list-order-items
  /reports:
    get:
      tags: [report]
      operationId: buildReport
`;

const PARTNER_SPEC = `openapi: 3.0.1
info: { title: Partner, version: "2" }
paths:
  /partners/search:
    post:
      tags: [partner]
      operationId: searchPartners
`;

const CATALOG_SPEC = JSON.stringify({
  openapi: '3.0.0', info: { title: 'Catalog', version: '1' },
  paths: { '/catalog': { get: { operationId: 'getCatalog' } } },
});

let root, graph, summary;
before(() => {
  root = makeProject({
    'api/src/main/resources/openapi/shop.yaml': SHOP_SPEC,
    'api/src/main/resources/openapi/partner.yaml': PARTNER_SPEC,
    'api/src/main/resources/openapi/catalog.json': CATALOG_SPEC,
    // a sample spec in a test folder adds nothing
    'api/src/test/resources/openapi/sample.yaml': SHOP_SPEC.replace(/\/orders/g, '/sample'),
    'api/src/main/java/com/shop/web/OrderController.java': `package com.shop.web;

import com.shop.api.OrderApi;
import com.shop.partner.api.PartnerApi;

@RestController
public class OrderController
    implements OrderApi {

    private final PartnerApi partners;

    @Override
    public ResponseEntity<List<Order>> listOrders() {
        return ResponseEntity.ok(service.list());
    }

    @Override
    public ResponseEntity<Order> createOrder(Order order) {
        return ResponseEntity.ok(service.create(order));
    }

    @Override
    public ResponseEntity<Order> getOrder(Long id) {
        partners.searchPartners(null);
        return ResponseEntity.ok(service.get(id));
    }
}
`,
    // Kotlin: the constructor's ReportApi parameter is a client, not an interface the class implements
    'api/src/main/kotlin/com/shop/web/OrderItemController.kt': `package com.shop.web

@RestController
class OrderItemController(private val reports: ReportApi) : OrderItemApi {
    override fun listOrderItems(id: Long): ResponseEntity<List<Item>> = ResponseEntity.ok(listOf())
}
`,
    // no tag on the operation: found by its method name on a class implementing some *Api
    'api/src/main/java/com/shop/web/CatalogController.java': `package com.shop.web;

public class CatalogController implements DefaultApi {
    public ResponseEntity<Catalog> getCatalog() { return null; }
}
`,
    'web/src/api.ts': `export const listOrders = () => fetch('/orders');
export const order = (id: string) => fetch(\`/orders/\${id}\`);
`,
  }, { arch: {
    project: { name: 'openapi-app', summary: 'Test fixture.' },
    nodes: [
      { id: 'web', label: 'Website', kind: 'ui', summary: 'The website.', paths: ['web/**'] },
      { id: 'api', label: 'API', kind: 'service', summary: 'The server.', paths: ['api/**'] },
    ],
  } });
  summary = run('scan.mjs', root);
  run('build.mjs', root, '--no-claude-md');
  graph = readGraph(root);
});
after(() => cleanup(root));

const where = (m, p) => { const r = graph.routes.find((x) => x.m === m && x.p === p); return r && `${r.f}:${r.l}`; };

test('endpoints come from the specs this project implements, not from test samples or specs it only calls', () => {
  assert.deepEqual(routeKeys(graph), ['GET /catalog', 'GET /orders', 'GET /orders/{id}', 'GET /orders/{id}/items', 'POST /orders']);
});

test('each endpoint sits on the method that implements its operation', () => {
  assert.equal(where('GET', '/orders'), 'api/src/main/java/com/shop/web/OrderController.java:13');
  assert.equal(where('POST', '/orders'), 'api/src/main/java/com/shop/web/OrderController.java:18');
  assert.equal(where('GET', '/orders/{id}'), 'api/src/main/java/com/shop/web/OrderController.java:23');
  assert.equal(where('GET', '/orders/{id}/items'), 'api/src/main/kotlin/com/shop/web/OrderItemController.kt:5');
  assert.equal(where('GET', '/catalog'), 'api/src/main/java/com/shop/web/CatalogController.java:4');
  assert.equal(graph.routes.find((r) => r.p === '/orders/{id}/items').h, 'listOrderItems');
});

test("the website's requests reach the OpenAPI endpoints", () => {
  const http = graph.links.filter((l) => l.k === 'http').map((l) => `${l.a.slice(2)} -> ${l.b.slice(2)} ${[...l.labels].sort().join(', ')}`).sort();
  assert.deepEqual(http, ['web/src/api.ts -> api/src/main/java/com/shop/web/OrderController.java GET /orders, GET /orders/{id}']);
});

test('the scan summary counts the endpoints and names the operations nothing implements', () => {
  assert.match(summary, /OPENAPI {2}5 endpoints from 2 spec\(s\) implemented here/);
  assert.match(summary, /2 operation\(s\) nothing here implements, often the spec of a service this code calls: .*openapi\/partner\.yaml \(1\), .*openapi\/shop\.yaml \(1\)/);
});

test('generator names: tags become interfaces, operationIds become method names', () => {
  assert.equal(tagInterface('order'), 'OrderApi');
  assert.equal(tagInterface('order-item'), 'OrderItemApi');
  assert.equal(tagInterface('vaccinationCenterOrchestrator'), 'VaccinationCenterOrchestratorApi');
  assert.equal(tagInterface('accompanying-activity-controller'), 'AccompanyingActivityControllerApi');
  assert.equal(tagInterface('42'), null);
  assert.equal(operationMethod('getOrder'), 'getOrder');
  assert.equal(operationMethod('list-order-items'), 'listOrderItems');
  assert.equal(operationMethod('Get Orders'), 'getOrders');
  assert.equal(operationMethod(''), null);
});

test('files that only look like specs are left alone', () => {
  assert.equal(specOperations('name: shop\npaths: [a]\n', 'config.yaml'), null);
  assert.equal(specOperations('openapi: 3.0.0\ninfo: {}\n', 'empty.yaml'), null);
  assert.equal(specOperations('{ "openapi": "3.0.0", "paths": ', 'broken.json'), null);
  assert.equal(specOperations('swagger: "2.0"\npaths:\n  /a:\n    get:\n      operationId: a\n', 'v2.yaml').length, 1);
});
