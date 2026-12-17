import { afterEach, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { connect } from "../client/wwwroot/js/messages.js";

const original = { EventSource: globalThis.EventSource, fetch: globalThis.fetch,
    setTimeout: globalThis.setTimeout, clearTimeout: globalThis.clearTimeout };
let sources;
let requests;
let timers;
let receiver;
let calls;
let connection;
const flush = () => new Promise(resolve => setImmediate(resolve));

beforeEach(() => {
    sources = [];
    requests = [];
    timers = [];
    calls = [];
    receiver = { async invokeMethodAsync(method, ...args) {
        calls.push([method, ...args]);
        return true;
    } };
    globalThis.EventSource = class {
        listeners = {};
        closed = false;
        constructor(url) { this.url = url; sources.push(this); }
        addEventListener(name, handler) { this.listeners[name] = handler; }
        emit(name, data) { return this.listeners[name]({ data: JSON.stringify(data) }); }
        close() { this.closed = true; }
    };
    globalThis.fetch = async (url, options) => {
        requests.push({ url, options });
        return { ok: true, status: 204 };
    };
    globalThis.setTimeout = callback => { timers.push(callback); return timers.length; };
    globalThis.clearTimeout = id => { timers[id - 1] = undefined; };
});

afterEach(() => {
    connection?.dispose();
    connection = undefined;
    Object.assign(globalThis, original);
});

test("authenticates subscription and buffers events until history reconciliation finishes", async () => {
    let finish;
    receiver.invokeMethodAsync = async (method, ...args) => {
        calls.push([method, ...args]);
        if (method === "OnConnected") return new Promise(resolve => { finish = resolve; });
        return true;
    };
    connection = connect("http://localhost:8090/", "test-token", receiver, {});
    const pending = sources[0].emit("PB_CONNECT", { clientId: "client-1" });
    await flush();
    sources[0].emit("messages/*", { action: "create", record: { id: "message-1" } });
    assert.deepEqual(calls.map(call => call[0]), ["OnConnected"]);
    assert.equal(requests[0].options.headers.Authorization, "Bearer test-token");
    assert.deepEqual(JSON.parse(requests[0].options.body), {
        clientId: "client-1", subscriptions: ["messages/*"]
    });
    assert.equal(sources[0].url.search, "");
    finish(true);
    await pending;
    await flush();
    assert.equal(calls[1][0], "OnMessage");
    assert.equal(calls[1][1].record.id, "message-1");
});

test("reconnects with a new client ID and reauthenticates after interruption", async () => {
    connection = connect("http://localhost:8090/", "test-token", receiver, {});
    await sources[0].emit("PB_CONNECT", { clientId: "old" });
    sources[0].onerror();
    await flush();
    assert.equal(sources[0].closed, true);
    assert.equal(calls.at(-1)[0], "OnDisconnected");
    timers[0]();
    await sources[1].emit("PB_CONNECT", { clientId: "new" });
    assert.equal(JSON.parse(requests[1].options.body).clientId, "new");
    assert.equal(calls.filter(call => call[0] === "OnConnected").length, 2);
});

for (const status of [401, 403]) {
    test(`authorization rejection (${status}) is visible and does not retry indefinitely`, async () => {
        globalThis.fetch = async () => ({ ok: false, status });
        connection = connect("http://localhost:8090/", "expired", receiver, {});
        await sources[0].emit("PB_CONNECT", { clientId: "denied" });
        await flush();
        assert.equal(sources[0].closed, true);
        assert.equal(timers.length, 0);
        assert.match(calls[0][1], /Sessão recusada/);
        assert.equal(calls.some(call => call[0] === "OnConnected"), false);
    });
}

test("failed history synchronization triggers retry instead of reporting a connected chat", async () => {
    receiver.invokeMethodAsync = async () => false;
    connection = connect("http://localhost:8090/", "test-token", receiver, {});
    await sources[0].emit("PB_CONNECT", { clientId: "client-1" });
    assert.equal(sources[0].closed, true);
    assert.equal(timers.length, 1);
});

test("disposal cancels pending subscription and ignores late events", async () => {
    let resolve;
    let signal;
    globalThis.fetch = async (url, options) => {
        if (JSON.parse(options.body).subscriptions.length === 0) return { ok: true };
        signal = options.signal;
        return new Promise(done => { resolve = done; });
    };
    connection = connect("http://localhost:8090/", "test-token", receiver, {});
    const pending = sources[0].emit("PB_CONNECT", { clientId: "client-1" });
    connection.dispose();
    assert.equal(signal.aborted, true);
    assert.equal(sources[0].closed, true);
    resolve({ ok: true });
    await pending;
    sources[0].emit("messages/*", { action: "create", record: { id: "late" } });
    await flush();
    assert.equal(calls.length, 0);
});

test("disposal cancels reconnect attempts", async () => {
    connection = connect("http://localhost:8090/", "test-token", receiver, {});
    await sources[0].emit("PB_CONNECT", { clientId: "client-1" });
    sources[0].onerror();
    assert.equal(typeof timers[0], "function");
    connection.dispose();
    assert.equal(timers[0], undefined);
    assert.equal(sources[0].closed, true);
});

test("disposal closes the SSE connection without posting to a disconnected client ID", async () => {
    connection = connect("http://localhost:8090/", "test-token", receiver, {});
    await sources[0].emit("PB_CONNECT", { clientId: "client-1" });
    connection.dispose();
    assert.equal(sources[0].closed, true);
    assert.equal(requests.length, 1);
    assert.deepEqual(JSON.parse(requests[0].options.body).subscriptions, ["messages/*"]);
});

test("scroll follows new messages only near the end, preserves prepends and supports own-send scrolling", () => {
    const container = { scrollHeight: 1000, scrollTop: 100, clientHeight: 200 };
    connection = connect("http://localhost:8090/", "test-token", receiver, container);
    connection.captureScroll();
    container.scrollHeight = 1100;
    connection.restoreScroll(false, false);
    assert.equal(container.scrollTop, 100);
    connection.captureScroll();
    container.scrollHeight = 1300;
    connection.restoreScroll(true, false);
    assert.equal(container.scrollTop, 300);
    container.scrollTop = 1090;
    connection.captureScroll();
    container.scrollHeight = 1400;
    connection.restoreScroll(false, false);
    assert.equal(container.scrollTop, 1400);
    container.scrollTop = 0;
    connection.captureScroll();
    connection.restoreScroll(false, true);
    assert.equal(container.scrollTop, 1400);
});
