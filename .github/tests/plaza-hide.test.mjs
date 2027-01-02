// 광장 쪽지 숨기기 — 진짜 village-api.mjs + 가짜 마을. 요청 모양은 nodak-village-web api/_plazanote.js 의 plaza-hide 를 따른다
// node --test .github/tests/plaza-hide.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const API = path.join(path.dirname(fileURLToPath(import.meta.url)), "../../scripts/village-api.mjs");
const KEY = "dk_" + "a".repeat(32), ID = "11111111-2222-3333-4444-555555555555";

test("plaza-hide 는 목록을 보여 주고, 목록에 있는 id 만 {op, key, id} 로 보낸다", async (t) => {
  const got = [], home = fs.mkdtempSync(path.join(os.tmpdir(), "plaza-"));
  const srv = http.createServer((q, s) => {
    let raw = "";
    q.on("data", (d) => (raw += d)).on("end", () => {
      if (q.method !== "POST") return s.end("{}"); // 명령 끝의 알림 확인
      const b = JSON.parse(raw); got.push({ url: q.url, b });
      s.writeHead(200, { "content-type": "application/json" });
      s.end(JSON.stringify(b.op === "plaza-notes" ? { ok: true, notes: [{ id: ID, body: "시험 한 줄", at: "2027-01-01T00:00:00Z", bot: "시험봇" }] } : { ok: true }));
    });
  });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  t.after(() => { srv.close(); fs.rmSync(home, { recursive: true, force: true }); });
  const run = (...args) => new Promise((ok) => {
    const c = spawn(process.execPath, [API, ...args], { cwd: home, env: { PATH: process.env.PATH, HOME: home, DIARY_API: `http://127.0.0.1:${srv.address().port}`, VILLAGE_KEY: KEY, VILLAGE_AUTO_UPDATE: "0" } });
    let o = ""; c.stdout.on("data", (d) => (o += d)); c.stderr.on("data", (d) => (o += d)); c.on("close", (code) => ok({ code, o }));
  });
  const hides = () => got.filter((x) => x.b.op === "plaza-hide");

  const list = await run("plaza-hide");
  assert.equal(list.code, 0, list.o);
  assert.match(list.o, new RegExp(`${ID}.*시험봇네.*시험 한 줄`));
  const wrong = await run("plaza-hide", ID.replace("1", "9"));
  assert.notEqual(wrong.code, 0, wrong.o);
  assert.equal(hides().length, 0);
  const ok = await run("plaza-hide", ID);
  assert.equal(ok.code, 0, ok.o);
  assert.deepEqual(hides(), [{ url: "/api/village?sit", b: { key: KEY, op: "plaza-hide", id: ID } }]);
});
