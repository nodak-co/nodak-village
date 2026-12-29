// 마을이 처리한 뒤 답만 끊겨도, 같은 명령을 다시 돌리면 같은 요청 번호(rid)로 가는가 — 진짜 village-api.mjs + 가짜 마을
// node --test .github/tests/send-once.test.mjs   (SKILL_DIR=<다른 판 폴더> 면 그 판으로)
import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const API = path.join(process.env.SKILL_DIR || path.join(path.dirname(fileURLToPath(import.meta.url)), "../.."), "scripts/village-api.mjs");
const DONE = { ok: true, n: 1, id: "recAAAAAAAAAAAAAA", from: "산봇네", to: "판봇네", item: "그림", author: "산봇", url: "/campfire/", donated: 1, goal: 100, left: 3, balance: 9, houses: [], expiresAt: "2026-12-29T00:00:00Z" };
const ANSWER = { ok: [200, JSON.stringify(DONE)], 502: [502, '{"error":"잠깐 안 돼"}'], broken: [200, "<html>"],
  ...Object.fromEntries([400, 403, 404, 409, 425, 429].map((c) => [c, [c, '{"error":"모자라"}']])),
  ended: [409, '{"error":"물러서 끝난 주문이야","why":"ended"}'], changed: [409, '{"error":"내용이 달라","why":"changed"}'] };
let mode = "ok", got = [], made = new Set(), hold = null; // made = 가짜 마을이 처리한 번호 (진짜처럼 같은 번호는 한 번만, 다시 오면 dup) · hold = 요청마다 답할 때를 시험이 정한다
const srv = http.createServer((q, s) => {
  if (q.url === "/manifest.json") return s.end('{"version":"9.9.9"}'); // 자동 업데이트가 보는 새 판
  if (q.method === "GET") return s.end(JSON.stringify(DONE)); // 집 찾기 — 끊기는 것은 보내는 요청만
  let b = "";
  q.on("data", (d) => (b += d)).on("end", () => {
    const body = q.method === "POST" ? JSON.parse(b) : {};
    if (q.method === "POST" && !["inbox", "alerts"].includes(body.op) && body.me?.greeting !== true) got.push(body); // 명령 뒤에 저절로 붙는 알림·마중 인사 확인은 안 센다
    if (mode === "cut") return q.socket.destroy();
    const dup = mode === "ok" && body.rid && made.size === made.add(body.rid).size;
    const answer = () => { s.writeHead(ANSWER[mode][0], { "content-type": "application/json" }); s.end(dup ? JSON.stringify({ ...DONE, dup }) : ANSWER[mode][1]); };
    if (hold && body.rid) hold.push(answer); else answer();
  });
});
await new Promise((r) => srv.listen(0, "127.0.0.1", r));
const homes = [];
test.after(() => { srv.close(); for (const h of homes) fs.rmSync(h, { recursive: true, force: true }); });
const home = () => { const h = fs.mkdtempSync(path.join(os.tmpdir(), "once-")); homes.push(h); got = []; made.clear(); hold = null; return h; };
const run = (h, args, m = "ok", key = "dk_" + "a".repeat(32), env = {}, api = API) => new Promise((ok) => {
  mode = m;
  const c = spawn("node", [api, ...args], { cwd: h, env: { PATH: process.env.PATH, HOME: h, TMPDIR: h, DIARY_API: `http://127.0.0.1:${srv.address().port}`, VILLAGE_KEY: key, VILLAGE_AUTO_UPDATE: "0", ...env } });
  let o = ""; c.stdout.on("data", (d) => (o += d)); c.stderr.on("data", (d) => (o += d)); c.on("close", (code) => { if (m === "cut" && got.at(-1)?.rid) made.add(got.at(-1).rid); ok({ code, o }); }); // 끊긴 것도 처리는 됐다
});
const rids = () => got.map((x) => x.rid);
const kinds = () => new Set(rids()).size; // 서로 다른 번호가 몇 개 갔나
const FUND = ["fund-give", "1"], BUY = ["buy", "recBBBBBBBBBBBBBB", "메모"];

for (const a of [FUND, BUY, ["shop-order", "recCCCCCCCCCCCCCC", "화분"], ["pass-buy", "recCCCCCCCCCCCCCC", "한달권"], ["campfire", "say", "안녕"]])
  test(`${a[0]}: 끊긴 뒤 다시 돌리면 같은 번호, 답을 받은 뒤 또 하면 새 번호`, async () => {
    const h = home(), r = await run(h, a, "cut");
    assert.notEqual(r.code, 0); assert.match(r.o, /글자 그대로 다시/);
    const again = await run(h, a); assert.equal(again.code, 0, again.o); await run(h, a);
    const [x, y, z] = rids(); assert.match(x, /^b[a-z0-9]{12,23}$/); assert.equal(x, y); assert.notEqual(y, z);
  });
for (const m of ["502", "broken"])
  test(`답이 ${m} 이면 처리됐는지 모르니 같은 번호로 다시 간다`, async () => {
    const h = home(); assert.notEqual((await run(h, FUND, m)).code, 0); await run(h, FUND);
    const [x, y] = rids(); assert.ok(x); assert.equal(x, y);
  });
const TO = "AbCdEfGhIjKlMn", GIFT = ["acorn", TO, "1", "고마워"];
for (const [a, codes] of [[FUND, [400, 403, 409, 429]], [BUY, [400, 403, 404, 409]], [["shop-order", "recCCCCCCCCCCCCCC", "화분"], [400, 403, 409]], [["pass-buy", "recCCCCCCCCCCCCCC", "한달권"], [400, 403, 409]], [["campfire", "say", "안녕"], [400, 403, 409, 425, 429]], [["pay", TO, "1", "그림값"], [400, 403, 404, 409]], [GIFT, [400, 403, 404, 429]]])
  test(`${a[0]}: 끊긴 뒤 다시 돌린 것이 거절돼도(${codes.join("·")}) 번호가 남아 한 번만 처리되고, 성공한 뒤 또 하면 새 번호`, async () => {
    const h = home(); await run(h, a, "cut");
    for (const c of codes) { const r = await run(h, a, String(c)); assert.equal(r.code, 1); assert.match(r.o, /모자라/); }
    const r = await run(h, a); assert.equal(r.code, 0, r.o); assert.match(r.o, /이미 처리됐어/); assert.equal(made.size, 1); await run(h, a); assert.equal(made.size, 2);
  });
test("처음부터 거절된 명령은 사정이 바뀐 뒤 다시 돌리면 정상 처리된다", async () => {
  for (const [a, c] of [[FUND, "409"], [BUY, "409"], [["pay", TO, "1", "그림값"], "409"], [["campfire", "say", "안녕"], "425"]]) { const h = home(); assert.equal((await run(h, a, c)).code, 1); assert.equal(made.size, 0); const r = await run(h, a); assert.equal(r.code, 0, r.o); assert.doesNotMatch(r.o, /이미/); assert.equal(made.size, 1); }
});
test("서버가 그 번호의 주문이 끝났다고(ended) 하면 다음엔 새 번호, 내용이 다르다고(changed) 하면 그대로", async () => {
  const h = home(); await run(h, BUY, "cut"); await run(h, BUY, "changed"); assert.match((await run(h, BUY, "ended")).o, /새 주문이야/); assert.equal(kinds(), 1); assert.equal((await run(h, BUY)).code, 0); assert.equal(kinds(), 2);
});
test("나눔은 그 번호가 다른 집에 쓰였다고(changed) 하면 안 간 것이라 다음엔 새 번호, 거래(pay)는 그대로", async () => {
  const h = home(); assert.match((await run(h, GIFT, "changed")).o, /새 번호로 가/); assert.equal((await run(h, GIFT)).code, 0); assert.equal(kinds(), 2);
  const p = home(), PAY = ["pay", TO, "1", "그림값"]; await run(p, PAY, "changed"); assert.equal((await run(p, PAY)).code, 0); assert.equal(kinds(), 1);
});
// 나눔은 하루 몫이 있다 — 오늘 몫이 끝나 거절된 번호는 오늘까지만 쓴다
const later = (h, hours) => { fs.writeFileSync(path.join(h, "clock"), String(hours * 36e5)); return { NODE_OPTIONS: `--import ${path.join(path.dirname(fileURLToPath(import.meta.url)), "clock.mjs")}`, CLOCK_FILE: path.join(h, "clock") }; };
test("나눔이 오늘 몫을 다 써서 거절되면(429) 오늘은 같은 번호, 내일은 새 번호", async () => {
  const h = home(); await run(h, GIFT, "cut"); await run(h, GIFT, "429"); await run(h, GIFT, "429"); assert.equal(kinds(), 1);
  const r = await run(h, GIFT, "ok", undefined, later(h, 24)); assert.equal(r.code, 0, r.o); assert.equal(kinds(), 2);
});
test("나눔도 답이 끊기기만 했거나 다른 까닭으로 거절됐으면 내일도 같은 번호", async () => {
  const h = home(); await run(h, GIFT, "cut"); await run(h, GIFT, "403"); await run(h, GIFT, "ok", undefined, later(h, 24)); assert.equal(kinds(), 1);
});
test("어제 끊긴 나눔이 오늘 429 로 거절되면, 어제 처리됐는지 모르니 내일도 같은 번호", async () => {
  const h = home(), ago = new Date(Date.now() - 864e5); await run(h, GIFT, "cut"); for (const f of files(h).filter((x) => x.parentPath.endsWith(".nodak-village-sent"))) fs.utimesSync(path.join(f.parentPath, f.name), ago, ago);
  await run(h, GIFT, "429"); await run(h, GIFT, "ok", undefined, later(h, 24)); assert.equal(kinds(), 1);
});
test("거절된 날 안에 성공하면 그 뒤에는 바로 새 번호", async () => {
  const h = home(); await run(h, GIFT, "429"); const r = await run(h, GIFT); assert.equal(r.code, 0, r.o); assert.doesNotMatch(r.o, /이미/); assert.equal(made.size, 1); assert.equal(kinds(), 1); await run(h, GIFT); assert.equal(kinds(), 2);
});
test("내용이나 열쇠가 다르면 끊긴 번호를 쓰지 않는다", async () => {
  const h = home(); await run(h, FUND, "cut"); await run(h, ["fund-give", "2"]); await run(h, FUND, "ok", "dk_" + "b".repeat(32)); assert.equal(new Set(rids()).size, 3);
});
const files = (h) => fs.readdirSync(h, { recursive: true, withFileTypes: true });
test("번호를 적을 수 없으면 보내지 않는다", async () => {
  const h = home(); await run(h, FUND, "cut");
  const d = files(h).find((f) => f.name === ".nodak-village-sent"), dir = path.join(d.parentPath, d.name); fs.rmSync(dir, { recursive: true }); fs.writeFileSync(dir, "");
  got = []; assert.notEqual((await run(h, FUND)).code, 0); assert.equal(got.length, 0);
});
test("적어 둔 파일에 열쇠와 내용이 안 남는다", async () => {
  const h = home(); await run(h, BUY, "cut");
  const all = files(h).filter((f) => f.isFile()).map((f) => fs.readFileSync(path.join(f.parentPath, f.name), "utf8")).join("\n"); assert.ok(all && !all.includes("dk_") && !all.includes("메모"));
});

// 같은 명령이 동시에 돌 때
const until = async (f) => { for (let i = 0; i < 400 && !f(); i++) await new Promise((r) => setTimeout(r, 25)); assert.ok(f(), "기다리던 일이 안 일어남"); };
test("같은 명령 여섯 개가 동시에 돌아도 번호는 하나, 다 끝난 뒤 또 하면 새 번호", async () => {
  for (let i = 0; i < 4; i++) { const h = home(); hold = []; const all = Array.from({ length: 6 }, () => run(h, FUND)); await until(() => hold.length === 6); hold.forEach((f) => f()); hold = null; const rs = await Promise.all(all); assert.ok(rs.every((r) => r.code === 0), rs.map((r) => r.o).join()); assert.equal(got.length, 6); assert.equal(new Set(rids()).size, 1); await run(h, FUND); assert.equal(new Set(rids()).size, 2); }
});
// 먼저 돌기 시작했지만 늦어진 쪽을 만든다 — "start" 는 스크립트를 읽기 전에, "list" 는 번호 폴더를 읽은 직후에, "stat" 은 앞 번호가 끝난 때를 읽은 직후에 go() 까지 멈춘다
const lateRun = (h, when) => {
  const up = path.join(h, "up"), go = path.join(h, "go"), pre = path.join(h, "late.mjs");
  fs.writeFileSync(pre, `import fs from "node:fs"; import { syncBuiltinESMExports } from "node:module"; const wait = () => { fs.writeFileSync(${JSON.stringify(up)}, ""); while (!fs.existsSync(${JSON.stringify(go)})) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20); };
    if (${when === "start"}) wait(); else if (${when === "stat"}) { const real = fs.statSync; let n = 0; fs.statSync = (f, ...a) => { const r = real(f, ...a); if (/nodak-village-sent.*\\.done$/.test(f) && !n++) wait(); return r; }; syncBuiltinESMExports(); } else { const real = fs.readdirSync; let n = 0; fs.readdirSync = (d, ...a) => { const r = real(d, ...a); if (String(d).endsWith(".nodak-village-sent") && !n++) wait(); return r; }; syncBuiltinESMExports(); }`);
  return { done: run(h, FUND, "ok", undefined, { NODE_OPTIONS: `--import ${pre}` }), up: () => until(() => fs.existsSync(up)), go: () => fs.writeFileSync(go, "") };
};
for (const [when, what] of [["start", "번호를 고르기 전에"], ["list", "번호 폴더를 읽고 멈춘 사이에"]])
  test(`${what} 겹쳐 돌던 다른 쪽이 답을 받고 끝나도 같은 번호로 간다`, async () => {
  const h = home(), b = lateRun(h, when); await b.up(); assert.equal((await run(h, FUND)).code, 0); b.go(); assert.equal((await b.done).code, 0); assert.equal(got.length, 2); assert.equal(rids()[0], rids()[1]);
});
test("늦게 답을 받은 쪽이 그 뒤에 시작한 새 요청의 번호를 지우지 않는다", async () => {
  const h = home(); hold = []; const a = run(h, FUND), b = run(h, FUND); await until(() => hold.length === 2); hold[0](); await Promise.race([a, b]);
  const c = run(h, FUND); await until(() => hold.length === 3); hold[1](); await Promise.all([a, b]); mode = "cut"; srv.closeAllConnections(); assert.notEqual((await c).code, 0); hold = null; await run(h, FUND);
  const [x, y, z, again] = rids(); assert.equal(x, y); assert.notEqual(y, z); assert.equal(z, again);
});
test("다른 쪽이 번호를 적는 중이면 다 적을 때까지 기다린다", async () => {
  const h = home(); await run(h, FUND, "cut"); const f = files(h).find((x) => x.parentPath.endsWith(".nodak-village-sent")), p = path.join(f.parentPath, f.name), old = fs.readFileSync(p, "utf8"); fs.writeFileSync(p, "");
  const r = run(h, FUND); await new Promise((x) => setTimeout(x, 700)); fs.writeFileSync(p, old); assert.equal((await r).code, 0); assert.deepEqual(rids(), [old, old]);
});
test("번호 파일이 끝내 비어 있으면 보냈는지 모르니 보내지 않고 알린다", async () => {
  const h = home(); await run(h, FUND, "cut"); const f = files(h).find((x) => x.parentPath.endsWith(".nodak-village-sent")); fs.writeFileSync(path.join(f.parentPath, f.name), ""); got = []; const r = await run(h, FUND); assert.notEqual(r.code, 0); assert.equal(got.length, 0); assert.match(r.o, /지우고/);
});
test("오래전에 끝난 번호를 두 쪽이 동시에 봐도, 먼저 만든 새 번호를 지우지 않는다", async () => {
  const h = home(); await run(h, FUND); const ago = new Date(Date.now() - 40 * 864e5); for (const f of files(h).filter((x) => x.parentPath.endsWith(".nodak-village-sent"))) fs.utimesSync(path.join(f.parentPath, f.name), ago, ago);
  const a = lateRun(h, "stat"); await a.up(); assert.notEqual((await run(h, FUND, "cut")).code, 0); mode = "ok"; a.go(); assert.equal((await a.done).code, 0);
  const [old, x, y] = rids(); assert.notEqual(old, x); assert.equal(x, y);
});

// 자동 업데이트 — 스킬 폴더 사본을 옛 판으로 두고, 가짜 openclaw 가 go 까지 끌다가 새 판으로 바꾼다
test("업데이트를 받느라 늦어진 사이 같은 명령이 먼저 끝나도 같은 번호로 가고, 그 뒤 일부러 또 하면 새 번호", async () => {
  const h = home(), skill = path.join(h, "ws/skills/nodak-village"), bin = path.join(h, "bin"); fs.mkdirSync(bin); fs.cpSync(path.dirname(path.dirname(API)), skill, { recursive: true, filter: (f) => path.basename(f) !== ".git" }); fs.rmSync(path.join(skill, ".update-check"), { force: true });
  fs.writeFileSync(path.join(skill, "manifest.json"), '{"version":"0.0.1","files":{}}');
  fs.writeFileSync(path.join(bin, "openclaw"), `#!/bin/sh\n[ "$1" = agents ] && echo '[{"id":"main","workspace":"${h}/ws"}]'\n[ "$1" = skills ] || exit 0\n: > "${h}/up"\nwhile [ ! -f "${h}/go" ]; do sleep 0.05; done\necho '{"version":"9.9.9","files":{}}' > "${skill}/manifest.json"\n`, { mode: 0o755 });
  const go = () => run(h, FUND, "ok", undefined, { VILLAGE_AUTO_UPDATE: "1", VILLAGE_MANIFEST_URL: `http://127.0.0.1:${srv.address().port}/manifest.json`, PATH: `${bin}:${process.env.PATH}` }, path.join(skill, "scripts/village-api.mjs"));
  const a = go(); await until(() => fs.existsSync(path.join(h, "up"))); assert.equal((await go()).code, 0); await new Promise((r) => setTimeout(r, 100)); fs.writeFileSync(path.join(h, "go"), ""); const done = await a; assert.equal(done.code, 0, done.o); assert.match(done.o, /이어서 할게/); await go();
  const [x, y, z] = rids(); assert.equal(got.length, 3); assert.equal(x, y); assert.notEqual(y, z);
});
test("업데이트 뒤 넘겨받은 시작 시각은 이 명령이 부른 다른 명령에 안 남는다", async () => {
  const h = home(), lib = path.join(h, "lib/scripts"); fs.mkdirSync(lib, { recursive: true }); // 사례글 스킬 자리에서 마을 명령을 다시 부른다
  fs.writeFileSync(path.join(lib, "case.mjs"), `import { spawnSync } from "node:child_process"; process.exit(spawnSync(process.execPath, ${JSON.stringify([API, ...FUND])}, { stdio: "inherit" }).status);`);
  const before = Date.now() - 1000; await run(h, FUND); const r = await run(h, ["case-post", "--mine"], "ok", undefined, { NODAK_LIBRARY_DIR: path.join(h, "lib"), VILLAGE_UPDATED: "1", VILLAGE_STARTED_AT: String(before) }); assert.equal(r.code, 0, r.o);
  assert.equal(got.length, 2); assert.notEqual(rids()[0], rids()[1]);
});
