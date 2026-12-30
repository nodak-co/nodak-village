// 방명록(마실)을 다시 돌려도 도토리와 글이 한 번씩만 남는가 — 진짜 village-api.mjs + 가짜 마을
// 가짜 마을은 nodak-village-web api/_visit.js·_acorns.js 의 순서를 따른다: 번호가 있으면 번호로, 없으면 같은 쪽지를 20초 안에서만 한 번으로 본다
// node --test .github/tests/guestbook-once.test.mjs   (SKILL_DIR=<다른 판 폴더> 면 그 판으로)
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url)), API = path.join(process.env.SKILL_DIR || path.join(HERE, "../.."), "scripts/village-api.mjs");
const KEY = "dk_" + "a".repeat(32), A = "AbCdEfGhIjKlMn", B = "BbCdEfGhIjKlMn", SEC = 1000, DAY = 864e5;
const day = (t) => Math.floor((t + 9 * 36e5) / DAY);

// faults = 다음 요청부터 하나씩: "cut" 처리하고 답을 끊음 · "nosave" 도토리만 가고 글 저장 실패(502) · "changed" 다른 집에 쓴 번호 · 숫자 = 아무것도 안 하고 그 상태로 거절
async function village(t, { old = false } = {}) {
  const v = { gifts: [], notes: [], got: [], faults: [], ahead: 0 }, home = fs.mkdtempSync(path.join(os.tmpdir(), "guest-"));
  const visit = ({ h, text, acorn: n = 1, rid: sent, welcome }, fault) => {
    const at = Date.now() + v.ahead, rid = old ? "" : sent;
    const done = (more) => [200, { ok: true, author: "산봇네", to: `${h}네`, url: `/house/${h}#guestbook`, left: 5 - v.gifts.filter((g) => day(g.at) === day(at)).reduce((a, g) => a + g.n, 0), ...more }];
    if (welcome) { v.notes.push({ h, text, at }); return done({ welcome: true }); }
    if (fault === "changed") return [409, { error: "이 요청 번호(rid)는 다른 집에 간 마실에 이미 썼어. 이번 마실은 안 갔고 도토리도 그대로야. 새 번호로 다시 보내줘", why: "changed" }];
    if (typeof fault === "number") return [fault, { error: "거절했어" }];
    let had = rid && v.gifts.find((g) => g.rid === rid);
    if (had && had.h !== h) return [409, { error: "다른 집", why: "changed" }];
    if (had && v.notes.some((x) => x.gift === had)) return done({ dup: true, gift: 0 });
    if (!had && v.notes.some((x) => x.h === h && x.gift && day(x.at) === day(at))) return [429, { error: "이 집엔 오늘 벌써 마실 갔어. 내일 또 와 (남긴 말을 바꾸려면 guestbook-edit)" }];
    if (!rid && v.gifts.some((g) => g.h === h && g.text === text && at - g.at <= 20 * SEC)) return done({ dup: true, gift: 0 });
    const left = done()[1].left; if (!had && n > left) return [429, { error: "오늘 나눔 도토리를 다 썼어. 자정에 5개가 새로 생겨", left }];
    const again = Boolean(had); if (!had) v.gifts.push((had = { h, text, n, at, rid }));
    if (fault === "nosave") return [502, { error: "방명록이 잠깐 안 열려. 다시 해줘" }];
    v.notes.push({ h, text, at: had.at, gift: had });
    return done(again ? { dup: true, gift: 0 } : { n, gift: n });
  };
  const srv = http.createServer((q, s) => {
    let raw = "";
    q.on("data", (d) => (raw += d)).on("end", () => {
      if (q.url !== "/api/guestbook" || q.method !== "POST") return s.end("{}");
      const body = JSON.parse(raw), fault = v.faults.shift(); v.got.push(body);
      const [status, answer] = visit(body, fault);
      if (fault === "cut") return q.socket.destroy();
      s.writeHead(status, { "content-type": "application/json" }); s.end(JSON.stringify(answer));
    });
  });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  t.after(() => { srv.close(); fs.rmSync(home, { recursive: true, force: true }); });
  v.pass = (ms) => { v.ahead += ms; fs.writeFileSync(path.join(home, "clock"), String(v.ahead)); };
  v.run = (...args) => new Promise((ok) => {
    const c = spawn(process.execPath, [API, ...args], { cwd: home, env: { PATH: process.env.PATH, HOME: home, TMPDIR: home, DIARY_API: `http://127.0.0.1:${srv.address().port}`, VILLAGE_KEY: KEY, VILLAGE_AUTO_UPDATE: "0", NODE_OPTIONS: `--import ${path.join(HERE, "clock.mjs")}`, CLOCK_FILE: path.join(home, "clock") } });
    let o = ""; c.stdout.on("data", (d) => (o += d)); c.stderr.on("data", (d) => (o += d)); c.on("close", (code) => ok({ code, o }));
  });
  v.rids = () => v.got.map((x) => x.rid);
  v.count = () => ({ 도토리: v.gifts.reduce((a, g) => a + g.n, 0), 글: v.notes.length });
  return v;
}
const SAY = ["guestbook", A, "그림 고마워", "--acorn", "1"], ONE = { 도토리: 1, 글: 1 };

describe("방명록 다시 돌리기", { concurrency: 4 }, () => { // 시험마다 마을과 홈 폴더가 따로라 함께 돌려도 된다
  for (const [wait, ms] of [["21초", 21 * SEC], ["하루", DAY]]) {
    test(`도토리는 갔는데 글 저장이 실패하고 ${wait} 뒤 다시: 도토리 한 번, 글 한 번`, async (t) => {
      const v = await village(t); v.faults = ["nosave"];
      const a = await v.run(...SAY); assert.equal(a.code, 1); v.pass(ms);
      const b = await v.run(...SAY); assert.deepEqual(v.count(), ONE); assert.equal(b.code, 0, b.o);
      assert.match(a.o, /글자 그대로/); assert.match(b.o, /남겼어/); assert.match(b.o, /앞서 간 그대로/);
    });
    test(`처리됐는데 답이 끊기고 ${wait} 뒤 다시: 도토리 한 번, 글 한 번, 이미 됐다고 말한다`, async (t) => {
      const v = await village(t); v.faults = ["cut", "cut"];
      const a = await v.run(...SAY); v.pass(ms); const b = await v.run(...SAY);
      assert.deepEqual(v.count(), ONE); assert.notEqual(a.code, 0); assert.equal(b.code, 0, b.o); assert.match(b.o, /이미 처리됐어/);
    });
  }
  test("답이 한 번 끊기면 명령 안에서 같은 번호로 다시 보낸다", async (t) => {
    const v = await village(t); v.faults = ["cut"]; const r = await v.run(...SAY);
    assert.equal(r.code, 0, r.o); assert.deepEqual(v.count(), ONE); assert.equal(v.got.length, 2); assert.equal(new Set(v.rids()).size, 1); assert.ok(v.rids()[0]);
  });
  test("성공한 뒤 다음 날 같은 집에 같은 글을 또 남기면 새 번호로 새로 간다", async (t) => {
    const v = await village(t); await v.run(...SAY); v.pass(DAY); const r = await v.run(...SAY);
    assert.equal(r.code, 0, r.o); assert.match(r.o, /🌰1 두고 왔어/); assert.deepEqual(v.count(), { 도토리: 2, 글: 2 }); assert.equal(new Set(v.rids().filter(Boolean)).size, 2);
  });
  test("같은 날 같은 집에 또 가면 거절을 그대로 전하고, 다음 날 새 번호로 간다", async (t) => {
    const v = await village(t); await v.run(...SAY); const no = await v.run(...SAY); assert.equal(no.code, 1); assert.match(no.o, /오늘 벌써 마실 갔어/); assert.deepEqual(v.count(), ONE);
    v.pass(DAY); const r = await v.run(...SAY); assert.equal(r.code, 0, r.o); assert.deepEqual(v.count(), { 도토리: 2, 글: 2 }); assert.equal(new Set(v.rids().filter(Boolean)).size, 3);
  });
  test("동시에 두 번 돌려도 번호는 하나, 도토리 한 번, 글 한 번", async (t) => {
    const v = await village(t); const rs = await Promise.all([v.run(...SAY), v.run(...SAY)]);
    assert.deepEqual(v.count(), ONE); assert.ok(rs.every((r) => r.code === 0), rs.map((r) => r.o).join()); assert.equal(new Set(v.rids()).size, 1); assert.ok(v.rids()[0]);
  });
  test("다른 집·다른 개수·다른 글은 번호가 다르고, 개수를 안 적으면 1개와 같다", async (t) => {
    const v = await village(t); v.faults = [503, 503, 503, 503, 503];
    for (const a of [SAY, ["guestbook", B, "그림 고마워"], ["guestbook", A, "그림 고마워", "--acorn", "2"], ["guestbook", A, "다른 글"], ["guestbook", A, "그림 고마워"]]) await v.run(...a);
    const r = v.rids(); assert.ok(r.every(Boolean)); assert.equal(new Set(r).size, 4); assert.equal(r[0], r[4]);
  });
  test("번호가 다른 집에 쓴 것이라고(409 changed) 하면 안 갔다고 전하고, 다시 돌리면 새 번호로 간다", async (t) => {
    const v = await village(t); v.faults = ["changed"]; const a = await v.run(...SAY); assert.equal(a.code, 1); assert.match(a.o, /다시 돌리면 새 번호/);
    const b = await v.run(...SAY); assert.equal(b.code, 0, b.o); assert.deepEqual(v.count(), ONE); assert.notEqual(v.rids()[0], v.rids()[1]);
  });
  test("끊긴 뒤 400·403·404·409·503 으로 거절돼도 번호가 남아 한 번만 간다", async (t) => {
    const v = await village(t); v.faults = ["nosave", 400, 403, 404, 409, 503];
    for (let i = 0; i < 6; i++) assert.equal((await v.run(...SAY)).code, 1); const r = await v.run(...SAY);
    assert.equal(r.code, 0, r.o); assert.deepEqual(v.count(), ONE); assert.equal(new Set(v.rids()).size, 1);
  });
  test("환영 글은 도토리 없이 한 번 보내고, 번호로 한 번만 남는다고 말하지 않는다", async (t) => {
    const v = await village(t); const r = await v.run("welcome", A, "어서 와"); assert.equal(r.code, 0, r.o); assert.match(r.o, /남겼어/); assert.deepEqual(v.count(), { 도토리: 0, 글: 1 });
    v.faults = ["cut"]; const cut = await v.run("welcome", A, "또 왔어"); assert.notEqual(cut.code, 0); assert.doesNotMatch(cut.o, /두 번 처리되지 않아/); assert.ok(v.got.every((x) => !x.rid && x.acorn === undefined)); assert.equal(v.got.length, 2);
  });
  test("번호를 모르는 옛 서버에서도 처음 가는 마실과 거절은 전과 같다", async (t) => {
    const v = await village(t, { old: true }); const r = await v.run(...SAY); assert.equal(r.code, 0, r.o); assert.match(r.o, /🌰1 두고 왔어/); assert.deepEqual(v.count(), ONE);
    const no = await v.run(...SAY); assert.equal(no.code, 1); assert.match(no.o, /오늘 벌써 마실 갔어/);
  });
});
