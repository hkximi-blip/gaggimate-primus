import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test, { beforeEach, mock } from 'node:test';

// ApiService's Vite-only imports (?raw assets, import.meta.env, Lingui macros) are stubbed for plain Node.
const stubs = {
  '/utils/warnings.js': 'export const parseWarningStates = () => ({});',
  '/app/platform.js': "export const isApp = false; export const nativePlatform = () => 'web';",
  '/app/machines.js': 'export const machineSocketUrl = () => null;',
};
// The service only needs createContext/signal for these tests; stubbing them
// keeps this suite runnable without node_modules (npm run test:logic).
const exactStubs = {
  preact: 'export const createContext = () => ({ Provider: ({ children }) => children });',
  '@preact/signals': 'export const signal = initial => ({ value: initial });',
};
registerHooks({
  resolve(specifier, context, next) {
    if (Object.prototype.hasOwnProperty.call(exactStubs, specifier))
      return { url: `data:text/javascript,${encodeURIComponent(exactStubs[specifier])}`, shortCircuit: true };
    const stub = Object.keys(stubs).find(suffix => specifier.endsWith(suffix));
    if (stub)
      return { url: `data:text/javascript,${encodeURIComponent(stubs[stub])}`, shortCircuit: true };
    return next(specifier, context);
  },
});

class FakeWebSocket {
  static OPEN = 1;
  static instances = [];
  listeners = {};
  readyState = 0;
  constructor(url) {
    this.url = url;
    FakeWebSocket.instances.push(this);
  }
  addEventListener(type, listener) {
    (this.listeners[type] ??= []).push(listener);
  }
  // Like the browser, close() only queues the close event; the test delivers it with fire().
  close() {
    this.readyState = 3;
  }
  fire(type, event = {}) {
    if (type === 'open') this.readyState = FakeWebSocket.OPEN;
    for (const listener of this.listeners[type] ?? []) listener(event);
  }
}
globalThis.WebSocket = FakeWebSocket;
globalThis.window = { location: { protocol: 'http:', host: 'localhost' } };

const { default: ApiService, createMachineState } = await import('../src/services/ApiService.js');

let api;
beforeEach(() => {
  mock.timers.reset();
  mock.timers.enable({ apis: ['setTimeout'] });
  mock.method(console, 'log', () => {});
  FakeWebSocket.instances = [];
  api = new ApiService({ socketUrl: 'ws://machine/ws', state: createMachineState() });
});

const sockets = () => FakeWebSocket.instances;
const connected = () => api.state.value.connected;

test('a close queued before a background suspend does not start a reconnect loop on resume', () => {
  api.connect();
  sockets()[0].fire('open');
  api.close();
  assert.equal(connected(), false);

  api.reopen();
  sockets()[1].fire('open');
  sockets()[0].fire('close');

  assert.equal(connected(), true);
  mock.timers.tick(60_000);
  assert.equal(sockets().length, 2, 'no further sockets were opened');
});

test('a replaced socket closing late leaves the new connection alone', () => {
  api.connect();
  sockets()[0].fire('open');
  sockets()[0].fire('message', { data: JSON.stringify({ tp: 'evt:status', cp: true }) });
  assert.equal(api.state.value.capabilities.pressure, true);

  api.connect();
  assert.equal(api.state.value.capabilities.pressure, undefined, 'replacing the socket drops old capabilities');
  sockets()[1].fire('open');
  assert.equal(api.state.value.capabilities.pressure, undefined);
  sockets()[0].fire('close');
  sockets()[0].fire('message', { data: JSON.stringify({ tp: 'evt:status', cp: true }) });
  assert.equal(api.state.value.capabilities.pressure, undefined, 'stale socket frame cannot re-confirm');

  assert.equal(connected(), true);
  mock.timers.tick(60_000);
  assert.equal(sockets().length, 2);
});

test('stale messages and errors from a replaced socket are ignored', () => {
  api.connect();
  api.connect();
  sockets()[1].fire('open');
  sockets()[0].fire('error');
  assert.equal(sockets()[1].readyState, FakeWebSocket.OPEN, 'the current socket was not closed');
});

test('losing the current connection still reconnects with backoff', () => {
  api.connect();
  sockets()[0].fire('open');
  sockets()[0].fire('close');
  assert.equal(connected(), false);

  mock.timers.tick(999);
  assert.equal(sockets().length, 1);
  mock.timers.tick(1);
  assert.equal(sockets().length, 2);

  sockets()[1].fire('close');
  mock.timers.tick(1_999);
  assert.equal(sockets().length, 2, 'second attempt waits 2 s');
  mock.timers.tick(1);
  assert.equal(sockets().length, 3);
});

test('close() marks the machine disconnected and schedules nothing', () => {
  api.connect();
  sockets()[0].fire('open');
  api.close();
  sockets()[0].fire('close');

  assert.equal(connected(), false);
  mock.timers.tick(60_000);
  assert.equal(sockets().length, 1);
});

test('capabilities are cleared on disconnect and only re-confirmed by the new connection', () => {
  api.connect();
  sockets()[0].fire('open');
  sockets()[0].fire('message', { data: JSON.stringify({ tp: 'evt:status', cp: true }) });
  assert.equal(api.state.value.capabilities.pressure, true);

  // Disconnect: the old pressure:true must not survive the link going down.
  sockets()[0].fire('close');
  assert.equal(api.state.value.capabilities.pressure, undefined);

  // Reconnect: connected again, but capabilities stay unknown until this
  // socket's own status frame confirms them (no stale capability leak).
  mock.timers.tick(1000);
  sockets()[1].fire('open');
  assert.equal(connected(), true);
  assert.equal(api.state.value.capabilities.pressure, undefined);

  // A status frame without cp keeps pressure unknown (closed-loop writes stay blocked).
  sockets()[1].fire('message', { data: JSON.stringify({ tp: 'evt:status', ct: 90 }) });
  assert.equal(api.state.value.capabilities.pressure, undefined);

  // A late frame from the replaced socket is ignored too.
  sockets()[0].fire('message', { data: JSON.stringify({ tp: 'evt:status', cp: true }) });
  assert.equal(api.state.value.capabilities.pressure, undefined);

  // Only the current connection's explicit report confirms support again.
  sockets()[1].fire('message', { data: JSON.stringify({ tp: 'evt:status', cp: true }) });
  assert.equal(api.state.value.capabilities.pressure, true);

  // Explicit "no pressure" also comes only from the current status frame.
  sockets()[1].fire('message', { data: JSON.stringify({ tp: 'evt:status', cp: false }) });
  assert.equal(api.state.value.capabilities.pressure, false);
});

test('a brand-new state reports no guessed capabilities', () => {
  assert.deepEqual(createMachineState().value.capabilities, {});
});

test('connectionToken changes on every socket replacement, open, close and reconnect', () => {
  const t0 = api.connectionToken();
  api.connect();
  const t1 = api.connectionToken();
  assert.ok(t1 > t0, 'starting a socket changes the token');
  sockets()[0].fire('open');
  const t2 = api.connectionToken();
  assert.ok(t2 > t1, 'opening changes the token');

  api.connect();
  const t3 = api.connectionToken();
  assert.ok(t3 > t2, 'replacing the socket changes the token');
  sockets()[1].fire('open');
  const t4 = api.connectionToken();
  assert.ok(t4 > t3, 'opening the replacement changes the token');

  sockets()[1].fire('close');
  const t5 = api.connectionToken();
  assert.ok(t5 > t4, 'disconnecting changes the token');

  mock.timers.tick(1000);
  const t6 = api.connectionToken();
  assert.ok(t6 > t5, 'reconnecting changes the token');
});
