// 시험용 시계: 기다리는 시간을 50배 빠르게 (connect.mjs·guard.mjs 의 15초·3분 기다림)
const realTimeout = globalThis.setTimeout, realNow = Date.now, t0 = realNow();
globalThis.setTimeout = (f, ms, ...a) => realTimeout(f, ms / 50, ...a);
Date.now = () => t0 + (realNow() - t0) * 50;
// 안 끝나는 명령(FAKE_OC_MODE=stuck)을 기다리는 시간도 50배 빠르게 (5분 → 6초)
import cp from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
if (process.env.FAKE_OC_MODE === 'stuck') {
  const real = cp.execFileSync;
  cp.execFileSync = (file, argv, opts) => real(file, argv, { ...opts, timeout: opts.timeout / 50 });
  syncBuiltinESMExports();
}
