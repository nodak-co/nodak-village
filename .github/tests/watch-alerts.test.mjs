// 우편함 신호 둘째 줄 `alerts` — 알림이 새로 오면 깨우고, 그대로면 조용하고, 옛 신호(todo 줄만)도 그대로 먹는가 — 진짜 village-api.mjs + 가짜 마을·가짜 openclaw
// node --test .github/tests/watch-alerts.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url)), API = path.join(process.env.SKILL_DIR || path.join(HERE, "../.."), "scripts/village-api.mjs");
let signal = "todo 0 -\nalerts 0 -\n", etag = 0;
const srv = http.createServer((q, s) => {
  if (q.url === "/manifest.json") return s.end('{"version":"9.9.9"}');
  if (q.url === "/signal.txt") { const tag = `"e${etag}"`; if (q.headers["if-none-match"] === tag) { s.writeHead(304); return s.end(); } s.writeHead(200, { etag: tag, "content-type": "text/plain" }); return s.end(signal); }
  let b = ""; q.on("data", (d) => (b += d)).on("end", () => { const body = b ? JSON.parse(b) : {}; s.setHeader("content-type", "application/json");
    if (body.op === "watch-url") return s.end(JSON.stringify({ ok: true, url: `http://127.0.0.1:${srv.address().port}/signal.txt` }));
    s.end("{}"); });
});
await new Promise((r) => srv.listen(0, "127.0.0.1", r));
const home = fs.mkdtempSync(path.join(os.tmpdir(), "watch-alerts-")), bin = path.join(home, "bin"), calls = path.join(home, "openclaw-calls.txt");
fs.mkdirSync(bin); fs.writeFileSync(path.join(bin, "openclaw"), `#!/bin/sh\nprintf '%s\\n' "$*" >> "${calls}"\n`, { mode: 0o755 }); // 가짜 openclaw — 깨운 말만 적는다
test.after(() => { srv.close(); fs.rmSync(home, { recursive: true, force: true }); });
const run = (args) => new Promise((ok) => {
  const c = spawn("node", [API, "watch", ...args], { cwd: home, env: { PATH: `${bin}:${process.env.PATH}`, HOME: home, TMPDIR: home, DIARY_API: `http://127.0.0.1:${srv.address().port}`, VILLAGE_KEY: "dk_" + "a".repeat(32), VILLAGE_AUTO_UPDATE: "0" } });
  let o = "", e = ""; c.stdout.on("data", (d) => (o += d)); c.stderr.on("data", (d) => (e += d)); c.on("close", (code) => ok({ code, o: o.trim(), e: e.trim() }));
});
const set = (body) => { signal = body; etag++; };
const woke = () => (fs.existsSync(calls) ? fs.readFileSync(calls, "utf8").trim().split("\n").filter(Boolean) : []);

test("처음 — 할 일도 알림도 없으면 NO_REPLY, 안 깨운다", async () => {
  const r = await run(["--dry"]); assert.equal(r.o, "NO_REPLY"); assert.match(r.e, /할 일 0 · 알림 0/); assert.deepEqual(woke(), []);
});
test("새 알림 2개 — 「새 알림이 2개 왔어 … inbox --unread」로 깨운다. 다시 보면 그대로라 조용", async () => {
  set("todo 0 -\nalerts 2 ab12cd34\n");
  const r = await run([]); assert.equal(r.o, "NO_REPLY"); assert.equal(woke().length, 1);
  assert.match(woke()[0], /새 알림이 2개 왔어/); assert.match(woke()[0], /inbox --unread/); assert.match(woke()[0], /references\/alerts\.md/); assert.doesNotMatch(woke()[0], /새 할 일/);
  const r2 = await run(["--dry"]); assert.equal(r2.o, "NO_REPLY"); assert.match(r2.e, /그대로 \(304\)|할 일 0 · 알림 2/); assert.equal(woke().length, 1);
});
test("알림이 더 오면(해시 바뀜) 또 깨우고, 할 일과 같이 오면 한 번에 말한다", async () => {
  set("todo 1 ffffffff\nalerts 3 99999999\n");
  const r = await run([]); assert.equal(r.o, "NO_REPLY"); assert.equal(woke().length, 2);
  assert.match(woke()[1], /새 할 일 1개와 새 알림 3개/); assert.match(woke()[1], /todo 로 할 일을 처리하고/);
});
test("알림을 다 읽어 0이 되면 조용", async () => {
  set("todo 0 -\nalerts 0 -\n");
  const r = await run(["--dry"]); assert.equal(r.o, "NO_REPLY"); assert.match(r.e, /할 일 0 · 알림 0/); assert.equal(woke().length, 2);
});
test("옛 신호(todo 줄만) — 그대로 먹고, 할 일이 오면 예전 말로 깨운다", async () => {
  set("todo 0 -\n");
  let r = await run(["--dry"]); assert.equal(r.o, "NO_REPLY"); assert.match(r.e, /할 일 0 · 알림 0/);
  set("todo 1 0a0a0a0a\n");
  r = await run([]); assert.equal(r.o, "NO_REPLY"); assert.equal(woke().length, 3); assert.match(woke()[2], /새 할 일이 왔어\(1개\)/); assert.doesNotMatch(woke()[2], /알림/);
});
test("watch --url 은 신호 파일 주소만 찍는다", async () => {
  const r = await run(["--url"]); assert.equal(r.code, 0); assert.match(r.o, /^http:\/\/127\.0\.0\.1:\d+\/signal\.txt$/);
});
