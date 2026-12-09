import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, randomBytes, verify } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Miniflare, convertV4MiniflareOptions, Response as WorkerResponse } from 'miniflare';
import ts from 'typescript';

const root = resolve('work/kalshi-connection-runtime-test');
const module = (name, contents) => ({ type: 'ESModule', path: resolve(root, `${name}.js`), contents });
function compile(path, name) {
  const source = ts.transpileModule(readFileSync(path, 'utf8'), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
  }).outputText;
  return module(name, source.replace(/from "(?:@\/(?:lib|app)\/|\.\/)([^\"]+)"/g, 'from "./$1.js"'));
}

const ticket = { version: 'fixture', locked: true, legs: [
  { event: 'E1', ticker: 'A', side: 'yes' }, { event: 'E2', ticker: 'B', side: 'no' },
] };
const closes = '2099-01-01T00:00Z';
const collection = { collection_ticker: 'COLLECTION', open_date: '2020-01-01T00:00Z', close_date: closes,
  is_ordered: false, size_min: 2, size_max: 0, associated_events: ticket.legs.map(leg => ({ ticker: leg.event, is_yes_only: false })) };
const combo = { ticker: 'COMBO', event_ticker: 'COMBO-EVENT', market_type: 'binary', status: 'active', close_time: closes,
  mve_selected_legs: ticket.legs.map(leg => ({ event_ticker: leg.event, market_ticker: leg.ticker, side: leg.side })) };
const pairs = Object.fromEntries(['alice-key', 'alice-replacement', 'bob-key', 'group-key', 'rejected-key'].map(id => [id, generateKeyPairSync('ed25519')]));
const pem = id => pairs[id].privateKey.export({ type: 'pkcs8', format: 'pem' });
const origin = 'http://runtime.test';

test('personal Kalshi keys are verified, encrypted, isolated and replaceable in workerd/D1', async () => {
  const signedCombos = [];
  let checks = 0;
  const worker = new Miniflare(convertV4MiniflareOptions({ modulesRoot: root, modules: [
    module('worker', `import * as connection from './connection-route.js';
      import {POST} from './combo-route.js'; import {identity} from './chatgpt-auth.js';
      export default {fetch(request) {return identity.run(request.headers.get('x-fixture-user'), () =>
        new URL(request.url).pathname.endsWith('/combo') ? POST(request) : connection[request.method](request));}}`),
    module('chatgpt-auth', `import {AsyncLocalStorage} from 'node:async_hooks';
      export const identity = new AsyncLocalStorage();
      export async function getChatGPTUser() {const userId=identity.getStore();return userId ? {userId} : null;}`),
    module('group', `import {env} from 'cloudflare:workers'; export const database = () => env.DB;`),
    module('parlay-server', `import {getChatGPTUser} from './chatgpt-auth.js';
      export async function currentTicket() {if(!await getChatGPTUser())throw new Error('Sign in');return ${JSON.stringify(ticket)};}
      export async function selectionLink() {return 'https://kalshi.com/markets/combo';}`),
    compile('app/api/parlay/connection/route.ts', 'connection-route'), compile('app/api/parlay/combo/route.ts', 'combo-route'),
    compile('lib/kalshi-connection.ts', 'kalshi-connection'), compile('lib/kalshi-combo.ts', 'kalshi-combo'),
  ], compatibilityDate: '2026-05-15', compatibilityFlags: ['nodejs_compat'], inspectorPort: 0, d1Databases: ['DB'],
  bindings: { KALSHI_CONNECTION_ENCRYPTION_KEY: randomBytes(32).toString('hex'), KALSHI_API_KEY_ID: 'group-key', KALSHI_PRIVATE_KEY_PEM: pem('group-key') },
  outboundService: async request => {
    const { hostname, pathname } = new URL(request.url);
    assert.equal(hostname, 'external-api.kalshi.com');
    if (pathname === '/trade-api/v2/multivariate_event_collections') return WorkerResponse.json({ multivariate_contracts: [collection] });
    const id = request.headers.get('kalshi-access-key');
    const timestamp = request.headers.get('kalshi-access-timestamp');
    const signature = request.headers.get('kalshi-access-signature');
    assert.ok(verify(null, Buffer.from(timestamp + request.method + pathname), pairs[id].publicKey, Buffer.from(signature, 'base64')));
    if (pathname === '/trade-api/v2/portfolio/balance') {
      checks++;
      assert.equal(request.method, 'GET');
      if (id === 'rejected-key') return WorkerResponse.json({ upstream: 'private portfolio details' }, { status: 403 });
      return WorkerResponse.json({ balance: 12345 });
    }
    assert.equal(pathname, '/trade-api/v2/multivariate_event_collections/COLLECTION');
    assert.equal(request.method, 'POST');
    signedCombos.push(id);
    return WorkerResponse.json({ market_ticker: combo.ticker, event_ticker: combo.event_ticker, market: combo });
  } }));
  try {
    const db = await worker.getD1Database('DB');
    await db.prepare(readFileSync('drizzle/0003_smart_serpent_society.sql', 'utf8')).run();
    async function call(user, method = 'GET', body, url = 'connection', requestOrigin = origin) {
      const response = await worker.dispatchFetch(`${origin}/api/parlay/${url}`, { method, headers: {
        ...(user ? { 'x-fixture-user': user } : {}), Origin: requestOrigin, 'Content-Type': 'application/json',
      }, body: body === undefined ? undefined : JSON.stringify(body) });
      assert.equal(response.headers.get('cache-control'), 'no-store');
      const result = await response.text();
      assert.doesNotMatch(result, /BEGIN PRIVATE KEY|alice-key|bob-key|group-key|12345|private portfolio details/);
      return { status: response.status, data: JSON.parse(result) };
    }
    const payload = (keyId, revision = null) => ({ keyId, privateKey: pem(keyId), revision });
    const prepare = user => call(user, 'POST', { version: ticket.version }, 'combo');
    assert.equal((await call(null)).status, 401);
    assert.equal((await call(null, 'PUT', payload('alice-key'))).status, 401);
    assert.equal((await call('alice', 'PUT', payload('alice-key'), 'connection', 'https://example.test')).status, 403);
    assert.equal((await call('alice', 'PUT', { ...payload('alice-key'), userId: 'bob' })).status, 400);
    assert.equal((await call('alice', 'PUT', { ...payload('alice-key'), privateKey: 'a'.repeat(17000) })).status, 413);
    assert.equal(checks, 0);
    assert.equal((await call('alice')).data.source, 'group');
    const saved = await call('alice', 'PUT', payload('alice-key'));
    assert.equal(saved.status, 200, JSON.stringify(saved));
    assert.equal(saved.data.source, 'personal');
    assert.equal((await call('alice')).data.revision, saved.data.revision);
    assert.equal((await call('bob')).data.personalSaved, false);
    const bob = await call('bob', 'PUT', payload('bob-key'));
    assert.equal(bob.status, 200);
    assert.equal(checks, 2);
    const encrypted = await db.prepare('SELECT encrypted FROM kalshi_connections WHERE user_id=?').bind('alice').first('encrypted');
    assert.ok(encrypted);
    assert.doesNotMatch(Buffer.from(encrypted, 'base64').toString(), /alice-key|BEGIN PRIVATE KEY/);
    const prepared = await Promise.all([prepare('alice'), prepare('bob')]);
    assert.deepEqual(prepared.map(result => result.status), [200, 200]);
    assert.deepEqual(signedCombos.splice(0).sort(), ['alice-key', 'bob-key']);
    const rejected = await call('alice', 'PUT', payload('rejected-key', saved.data.revision));
    assert.equal(rejected.status, 422);
    assert.equal((await call('alice')).data.revision, saved.data.revision);
    const replacement = await call('alice', 'PUT', payload('alice-replacement', saved.data.revision));
    assert.equal(replacement.status, 200);
    assert.equal((await call('alice', 'DELETE', { revision: saved.data.revision })).status, 409);
    assert.equal((await prepare('alice')).status, 200);
    assert.deepEqual(signedCombos.splice(0), ['alice-replacement']);
    await db.prepare('UPDATE kalshi_connections SET encrypted=? WHERE user_id=?').bind(encrypted, 'bob').run();
    assert.equal((await prepare('bob')).data.code, 'personal_key_unavailable');
    assert.deepEqual(signedCombos, []);
    const removed = await call('alice', 'DELETE', { revision: replacement.data.revision });
    assert.equal(removed.status, 200);
    assert.equal(removed.data.source, 'group');
    assert.equal(removed.data.personalSaved, false);
    assert.equal(await db.prepare('SELECT encrypted FROM kalshi_connections WHERE user_id=?').bind('alice').first('encrypted'), null);
    assert.equal((await call('alice', 'PUT', payload('alice-key'))).status, 409);
    assert.equal((await prepare('alice')).status, 200);
    assert.deepEqual(signedCombos, ['group-key']);
  } finally { await worker.dispose(); }
});
