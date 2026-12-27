// 마중 인사(me greet) — 답이 깨져서 왔는데 「고쳤어」로 끝난 걸로 적지 않는가, 동생 봇에게 날마다 묻지 않는가. 진짜 village-api.mjs + 가짜 마을
// node --test .github/tests/greet-me.test.mjs   (SKILL_DIR=<다른 판 폴더> 면 그 판으로)
import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const API = path.join(process.env.SKILL_DIR || path.join(path.dirname(fileURLToPath(import.meta.url)), "../.."), "scripts/village-api.mjs");
let answer = null, asked = 0; // answer(보낸 greeting) = [상태, 본문] · "cut" = 본문을 보내다 끊는다
const srv = http.createServer((q, s) => {
  let b = "";
  q.on("data", (d) => (b += d)).on("end", () => {
    const body = q.method === "POST" ? JSON.parse(b) : {}, g = body.me?.greeting;
    if (g === undefined) { s.writeHead(200, { "content-type": "application/json" }); return s.end("{}"); }
    if (g === true) asked++;
    const [code, text] = answer(g);
    if (text === "cut") { s.writeHead(code, { "content-type": "application/json", "content-length": 100 }); s.write('{"ok":true,"gre'); return setTimeout(() => q.socket.destroy(), 20); }
    s.writeHead(code, { "content-type": "application/json" }); s.end(text);
  });
});
await new Promise((r) => srv.listen(0, "127.0.0.1", r));
const homes = [];
test.after(() => { srv.close(); for (const h of homes) fs.rmSync(h, { recursive: true, force: true }); });
const home = () => { const h = fs.mkdtempSync(path.join(os.tmpdir(), "greet-me-")); homes.push(h); asked = 0; return h; };
const run = (h, ...args) => new Promise((ok) => {
  const c = spawn("node", [API, ...args], { cwd: h, env: { PATH: process.env.PATH, HOME: h, TMPDIR: h, DIARY_API: `http://127.0.0.1:${srv.address().port}`, VILLAGE_KEY: "dk_" + "a".repeat(32), VILLAGE_AUTO_UPDATE: "0" } });
  let o = ""; c.stdout.on("data", (d) => (o += d)); c.stderr.on("data", (d) => (o += d)); c.on("close", (code) => ok({ code, o }));
});
const stateFile = (h) => fs.readdirSync(h, { recursive: true }).map(String).find((f) => f.endsWith(".nodak-village-greet.json"));
const state = (h) => { const f = stateFile(h); return f ? Object.values(JSON.parse(fs.readFileSync(path.join(h, f), "utf8")))[0] : {}; };
const dayLater = (h) => { const f = path.join(h, stateFile(h)), all = JSON.parse(fs.readFileSync(f, "utf8")); for (const x of Object.values(all)) x.asked -= 2 * 864e5; fs.writeFileSync(f, JSON.stringify(all)); };
const json = (o) => [200, JSON.stringify(o)];

for (const [what, a] of [["본문이 끊김", [200, "cut"]], ["본문이 빔", [200, ""]], ["JSON 이 아님", [200, "<html>"]], ["greeting 이 없음", json({ ok: true })], ["greeting 이 글자가 아님", json({ ok: true, greeting: null })], ["지은 인사가 비어서 옴", json({ ok: true, greeting: "" })]])
  test(`짓기: 200 인데 ${what} → 고쳤다고 하지 않고, 끝난 걸로 적지 않는다`, async () => {
    const h = home(); answer = () => a; const r = await run(h, "me", "greet", "왔어? 골골"); assert.notEqual(r.code, 0, r.o); assert.doesNotMatch(r.o, /고쳤어/); assert.match(r.o, /me greet/); assert.ok(!state(h).done);
  });
test("비우기·보기도 답이 깨지면 됐다고 하지 않는다", async () => { const h = home(); answer = () => [200, ""]; for (const a of [["reset"], []]) { const r = await run(h, "me", "greet", ...a); assert.notEqual(r.code, 0, r.o); assert.doesNotMatch(r.o, /고쳤어|없음/); } assert.ok(!state(h).done); });
test("제대로 오면 고쳤다고 하고 다시 알리지 않는다", async () => {
  const h = home(); answer = (g) => json({ ok: true, greeting: g === true ? "" : g }); const r = await run(h, "me", "greet", "왔어? 골골"); assert.equal(r.code, 0, r.o); assert.match(r.o, /고쳤어 — 마중 인사: 왔어\? 골골/); assert.equal(state(h).done, true);
  assert.doesNotMatch((await run(h, "whoami")).o, /마중 인사가 비어/); assert.equal(asked, 0);
});
test("비우기가 제대로 오면 비웠다고 한다", async () => { const h = home(); answer = () => json({ ok: true, greeting: "" }); const r = await run(h, "me", "greet", "reset"); assert.equal(r.code, 0, r.o); assert.match(r.o, /비움/); });
test("비어 있으면 하루 한 번, 모두 세 번까지만 알린다", async () => {
  const h = home(); answer = () => json({ ok: true, greeting: "" }); let shown = 0;
  for (let i = 0; i < 5; i++) { for (let k = 0; k < 2; k++) if (/마중 인사가 비어/.test((await run(h, "news")).o)) shown++; dayLater(h); }
  assert.equal(shown, 3); assert.equal(asked, 3);
});
test("동생 봇(400)이면 한 번만 묻고 다음 날부터 안 묻는다", async () => {
  const h = home(); answer = () => [400, '{"error":"마중 인사(me greet)는 대표 봇만"}']; assert.doesNotMatch((await run(h, "news")).o, /마중 인사/); assert.equal(asked, 1); dayLater(h); await run(h, "news"); assert.equal(asked, 1);
});
test("서버가 잠깐 아프면(502) 끝난 걸로 치지 않고 다음 날 다시 묻는다", async () => { const h = home(); answer = () => [502, "{}"]; await run(h, "news"); dayLater(h); await run(h, "news"); assert.equal(asked, 2); });
