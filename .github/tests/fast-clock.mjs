// 시험용 시계: 기다리는 시간을 50배 빠르게 (connect.mjs·guard.mjs 의 15초·3분 기다림)
const realTimeout = globalThis.setTimeout, realNow = Date.now, t0 = realNow();
globalThis.setTimeout = (f, ms, ...a) => realTimeout(f, ms / 50, ...a);
Date.now = () => t0 + (realNow() - t0) * 50;
