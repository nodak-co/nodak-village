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
const DONE = { ok: true, n: 1, id: "recAAAAAAAAAAAAAA", from: "산봇네", to: "판봇네", item: "그림", author: "산봇", url: "/campfire/", donated: 1, goal: 100, left: 3, balance: 9, expiresAt: "2026-12-29T00:00:00Z" };
const ANSWER = { ok: [200, JSON.stringify(DONE)], 502: [502, '{"error":"잠깐 안 돼"}'], 409: [409, '{"error":"모자라"}'], broken: [200, "<html>"] };
let mode = "ok", got = [];
const srv = http.createServer((q, s) => {
  let b = "";
  q.on("data", (d) => (b += d)).on("end", () => {
    const body = q.method === "POST" ? JSON.parse(b) : {};
    if (q.method === "POST" && !["inbox", "alerts"].includes(body.op)) got.push(body); // 명령 뒤에 저절로 붙는 알림 확인은 안 센다
    if (mode === "cut") return q.socket.destroy();
    s.writeHead(ANSWER[mode][0], { "content-type": "application/json" }); s.end(ANSWER[mode][1]);
  });
});
await new Promise((r) => srv.listen(0, "127.0.0.1", r));
const homes = [];
test.after(() => { srv.close(); for (const h of homes) fs.rmSync(h, { recursive: true, force: true }); });
const home = () => { const h = fs.mkdtempSync(path.join(os.tmpdir(), "once-")); homes.push(h); got = []; return h; };
const run = (h, args, m = "ok", key = "dk_" + "a".repeat(32)) => new Promise((ok) => {
  mode = m;
  const c = spawn("node", [API, ...args], { cwd: h, env: { PATH: process.env.PATH, HOME: h, TMPDIR: h, DIARY_API: `http://127.0.0.1:${srv.address().port}`, VILLAGE_KEY: key, VILLAGE_AUTO_UPDATE: "0" } });
  let o = ""; c.stdout.on("data", (d) => (o += d)); c.stderr.on("data", (d) => (o += d)); c.on("close", (code) => ok({ code, o }));
});
const rids = () => got.map((x) => x.rid);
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
test("거절(409)이면 처리되지 않았으니 다음엔 새 번호", async () => {
  const h = home(); assert.match((await run(h, FUND, "409")).o, /모자라/); await run(h, FUND); assert.notEqual(rids()[0], rids()[1]);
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
