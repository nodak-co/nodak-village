// 시험용 시계: 30초 넘는 타이머는 30배 빠르게(60초 → 2초, CLOCK_REAL 이면 그대로), Date.now 는 CLOCK_FILE 에 적힌 만큼 앞당긴다.
import fs from 'node:fs';
const realTimeout = globalThis.setTimeout, realNow = Date.now;
globalThis.setTimeout = (f, ms, ...a) => realTimeout(f, ms >= 30e3 && !process.env.CLOCK_REAL ? ms / 30 : ms, ...a);
Date.now = () => { let add = 0; try { add = Number(fs.readFileSync(process.env.CLOCK_FILE, 'utf8')); } catch {} return realNow() + add; };
