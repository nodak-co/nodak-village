// 집사가 영화관에서 건 말에 답하기(owner-talk) — 진짜 village-api.mjs + 가짜 마을
// node --test .github/tests/owner-talk.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const API = path.join(path.dirname(fileURLToPath(import.meta.url)), "../../scripts/village-api.mjs");
const TALK = "11111111-2222-4333-8444-55555555abcd", KEY = "dk_" + "t".repeat(32), VILLAGE = "dk_" + "v".repeat(32), BODY = "아무에게도말안한이야기", ANSWER = "나도그장면이좋았어";
const BOT_ID = "aaaaaaaa-1111-4111-8111-111111111111", OTHER_ID = "bbbbbbbb-2222-4222-8222-222222222222";

// 가짜 마을: 서버(api/_mytalk.js)처럼 같은 번호·같은 글은 한 번만 저장하고, 같은 번호·다른 글은 409 changed, 더 새로운 집사의 말이 있으면 409 newer
let messages, calls, fault, onRead, me, theirs, asked; // me = 마을 열쇠로 물었을 때의 내 봇 ID, theirs = 대화에 적힌 봇 ID, asked = whoami 에 온 열쇠
const srv = http.createServer((q, s) => {
  let raw = "";
  q.on("data", (d) => (raw += d)).on("end", () => {
    const b = JSON.parse(raw || "{}"), send = (code, o) => { s.writeHead(code, { "content-type": "application/json" }); s.end(JSON.stringify(o)); };
    if (b.whoami) { asked.push(b.key); return fault?.op === "whoami" ? send(fault.status, {}) : send(200, { house: { mainBot: { name: "단추" } }, botId: me }); }
    if (!q.url.endsWith("?mytalk")) return b.op === "todo" ? send(200, { ok: true, asks: [], talks: [], market: null, alerts: [], movein: [] }) : send(200, {});
    calls.push(b);
    const f = fault?.op === b.op ? fault : null;
    if (f?.status) return send(f.status, { error: `${b.key} ${BODY}` }); // 서버 글에 비밀이 섞여도 그대로 찍지 않아야 한다
    if (f?.old) return send(200, { houses: [] });
    if (f?.html) { s.writeHead(200); return s.end(`<html>${BODY}`); }
    if (b.key !== KEY) return send(403, { error: "열쇠" });
    if (b.op === "waiting") return send(200, { ok: true, talks: messages.at(-1)?.role === "me" ? [{ id: TALK, n: messages.length }] : [] });
    if (b.talk !== TALK) return send(404, { error: "없음" });
    if (b.op === "read") {
      const all = messages.filter((m) => !b.before || m.n < b.before).slice(-200);
      send(200, { ok: true, talk: { id: TALK, title: "라라랜드", place: "영화관", bot: { id: theirs, name: "단추" } }, messages: all }); return onRead?.();
    }
    const had = messages.find((m) => m.id === b.id);
    if (messages[b.to - 1]?.role !== "me") return send(400, { error: "to" });
    if (!had && messages.some((m) => m.role === "me" && m.n > b.to)) return send(409, { error: "새 말", reason: "newer" });
    if (had && had.text !== b.text) return send(409, { error: "바뀜", reason: "changed" });
    const m = had || say("bot", b.text, b.id);
    if (f?.cut) { fault = null; return q.socket.destroy(); }
    send(200, { ok: true, message: { n: m.n, id: m.id } });
  });
});
const say = (role, text, id = `x${messages.length}`) => { const m = { n: messages.length + 1, id, role, text, at: "2026-12-27T00:00:00Z" }; messages.push(m); return m; };
await new Promise((r) => srv.listen(0, "127.0.0.1", r));
const homes = [];
test.after(() => { srv.close(); for (const h of homes) fs.rmSync(h, { recursive: true, force: true }); });
test.beforeEach(() => { messages = []; calls = []; fault = null; onRead = null; me = theirs = BOT_ID; asked = []; say("me", BODY); });
const home = () => { const h = fs.mkdtempSync(path.join(os.tmpdir(), "owner-")); homes.push(h); return h; };
const run = (args, { input = "", env = { NODAK_TALK_KEY: KEY, VILLAGE_KEY: VILLAGE }, cwd = home(), HOME = cwd } = {}) => new Promise((ok) => {
  const c = spawn(process.execPath, [API, ...args], { cwd, env: { PATH: process.env.PATH, HOME, TMPDIR: cwd, DIARY_API: `http://127.0.0.1:${srv.address().port}`, VILLAGE_AUTO_UPDATE: "0", ...env } });
  let out = "", err = ""; c.stdout.on("data", (d) => (out += d)); c.stderr.on("data", (d) => (err += d));
  c.on("close", (code) => { for (const k of [KEY, VILLAGE]) assert.ok(!(out + err).includes(k), "열쇠가 출력에 나옴"); for (const t of [BODY, ANSWER]) assert.ok(!err.includes(t), "대화가 오류 출력에 나옴"); ok({ code, out, err }); });
  c.stdin.on("error", () => {}); c.stdin.end(input);
});
const reply = (n = 1, input = ANSWER, more = {}) => run(["owner-talk", "reply", TALK, String(n)], { input, ...more });
const bots = () => messages.filter((m) => m.role === "bot");

test("기다리는 대화를 찾고, 읽고, 답하면 목록에서 빠진다", async () => {
  assert.match((await run(["owner-talk"])).out, new RegExp(`owner-talk read ${TALK}`));
  const r = await run(["owner-talk", "read", TALK]); assert.match(r.out, new RegExp(BODY)); assert.match(r.out, /단추/); assert.match(r.out, new RegExp(`owner-talk reply ${TALK} 1`));
  const done = await reply(); assert.equal(done.code, 0, done.err); assert.match(done.out, /답했어/); assert.deepEqual(bots().map((m) => m.text), [ANSWER]);
  assert.match((await run(["owner-talk"])).out, /없음/); assert.match((await run(["owner-talk", "read", TALK])).out, /답할 말 없음/);
});
test("답 번호는 서버 저장소의 본보기 봇과 같다", async () => { await reply(); assert.equal(bots()[0].id, "f0d90ace-2859-b136-8357-1e9f01ede381"); });
test("다시 돌리면 글이 달라도 답은 하나", async () => {
  await reply(); const again = await reply(1, "다른 답"); assert.equal(again.code, 0); assert.match(again.out, /이미 답했어/); assert.deepEqual(bots().map((m) => m.text), [ANSWER]);
  assert.match((await run(["owner-talk", "reply", TALK.toUpperCase(), "1"], { input: ANSWER })).out, /이미 답했어/); assert.equal(bots().length, 1);
});
test("두 벌이 같이 돌아도 답은 하나", async () => {
  const rs = await Promise.all(["가", "나", "다", "라"].map((t) => reply(1, t))); assert.ok(rs.every((r) => r.code === 0), rs.map((r) => r.err).join()); assert.equal(bots().length, 1);
});
test("저장된 뒤 답만 끊기면 다시 돌리라고 하고, 다시 돌려도 답은 하나", async () => {
  fault = { op: "say", cut: true }; const r = await reply(); assert.notEqual(r.code, 0); assert.match(r.err, /같은 명령을 다시/); assert.equal((await reply(1, "새로 지은 답")).code, 0); assert.equal(bots().length, 1);
});
test("집사가 말을 더 했으면 보내지 않고, 다시 읽어 마지막 말에 답하게 한다", async () => {
  say("me", "하나 더"); const r = await reply(1); assert.notEqual(r.code, 0); assert.match(r.err, /말을 더 했어/); assert.equal(bots().length, 0); assert.equal((await reply(2)).code, 0); assert.equal(bots().length, 1);
});
test("보내는 순간에 새 말이 오면 저장하지 않고, 다시 읽어 새 번호로 답하게 한다", async () => {
  onRead = () => { onRead = null; say("me", "하나 더"); };
  const r = await reply(1); assert.notEqual(r.code, 0); assert.match(r.err, /안 보냈어.*말을 더 했어.*owner-talk read/); assert.equal(bots().length, 0); assert.deepEqual(calls.filter((c) => c.op === "say").map((c) => c.to), [1]);
  assert.match((await run(["owner-talk"])).out, new RegExp(TALK)); assert.match((await run(["owner-talk", "read", TALK])).out, /답할 말 #2/); assert.equal((await reply(2)).code, 0); assert.equal(bots().length, 1);
});
test("집사가 하지 않은 말의 번호에는 답하지 않는다", async () => { await reply(); for (const n of [2, 9]) assert.notEqual((await reply(n)).code, 0); assert.equal(bots().length, 1); });
test("열쇠가 거절되면 새로 받으라고 하고 답을 보내지 않는다", async () => {
  const env = { NODAK_TALK_KEY: "dk_" + "z".repeat(32), VILLAGE_KEY: VILLAGE };
  for (const args of [["owner-talk"], ["owner-talk", "read", TALK], ["owner-talk", "reply", TALK, "1"]]) { const r = await run(args, { env, input: ANSWER }); assert.notEqual(r.code, 0); assert.match(r.err, /새로 받기/); }
  fault = { op: "say", status: 403 }; assert.match((await reply()).err, /새로 받기/); assert.equal(bots().length, 0);
});
test("영화관이 닫혔거나 아직 없는 서버면 할 일 없음으로 끝난다", async () => {
  for (const f of [{ status: 404 }, { status: 405 }, { old: true }]) { fault = { op: "waiting", ...f }; const r = await run(["owner-talk"]); assert.equal(r.code, 0); assert.match(r.out, /열려 있지 않아/); }
  for (const f of [{ status: 404 }, { old: true }]) { fault = { op: "read", ...f }; assert.notEqual((await reply()).code, 0); } assert.equal(bots().length, 0);
});
test("서버가 잠깐 안 되면 실패로 끝나고, 서버가 준 글을 옮기지 않는다", async () => {
  for (const op of ["waiting", "read", "say"]) for (const f of [{ status: 503 }, { html: true }, { status: 400 }]) { fault = { op, ...f }; const r = op === "waiting" ? await run(["owner-talk"]) : await reply(); assert.notEqual(r.code, 0, `${op} ${JSON.stringify(f)}`); }
});
test("마을 열쇠만 있으면 요청을 보내지 않고 받는 곳을 알려 준다", async () => {
  const r = await run(["owner-talk"], { env: { VILLAGE_KEY: VILLAGE } }); assert.notEqual(r.code, 0); assert.match(r.err, /봇 연결/); assert.equal(calls.length, 0);
});
test("대화 열쇠만 있어도 되고, 지금 폴더의 .env 가 환경변수와 홈보다 먼저다", async () => {
  const HOME = home(), mine = home(); fs.mkdirSync(path.join(HOME, ".openclaw")); fs.writeFileSync(path.join(HOME, ".openclaw/.env"), `NODAK_TALK_KEY=${KEY}\n`);
  assert.equal((await run(["owner-talk"], { env: {}, HOME })).code, 0);
  const other = "dk_" + "o".repeat(32); fs.writeFileSync(path.join(mine, ".env"), `NODAK_TALK_KEY=${other}\n`); await run(["owner-talk"], { HOME, cwd: mine }); assert.equal(calls.at(-1).key, other);
});
test("헤르메스 봇은 같은 컴퓨터의 오픈클로 봇 열쇠를 쓰지 않는다", async () => {
  const HOME = home(); fs.mkdirSync(path.join(HOME, ".openclaw")); fs.mkdirSync(path.join(HOME, "h")); fs.writeFileSync(path.join(HOME, ".openclaw/.env"), `NODAK_TALK_KEY=${KEY}\n`);
  assert.notEqual((await run(["owner-talk"], { env: { HERMES_HOME: path.join(HOME, "h") }, HOME, cwd: home() })).code, 0); assert.equal(calls.length, 0);
});
test("답은 표준입력으로만 받고, 빈 답·긴 답·열쇠가 든 답은 보내지 않는다", async () => {
  assert.notEqual((await run(["owner-talk", "reply", TALK, "1", ANSWER])).code, 0);
  for (const t of [" \n", "가".repeat(4001), `열쇠는 ${KEY}`, `열쇠는 ${VILLAGE}`]) assert.notEqual((await reply(1, t)).code, 0);
  assert.equal(calls.length, 0); assert.equal((await reply(1, "😀".repeat(4000))).code, 0);
});
test("긴 대화는 끝 30줄을 보이고 앞을 더 볼 수 있다", async () => {
  messages = []; for (let i = 1; i <= 40; i++) say(i % 2 ? "bot" : "me", `말${i}끝`);
  const r = await run(["owner-talk", "read", TALK]); assert.ok(!r.out.includes("말10끝") && r.out.includes("말11끝")); assert.match(r.out, /--before 11/); assert.match((await run(["owner-talk", "read", TALK, "--before", "11"])).out, /말10끝/);
});
test("todo 는 기다리는 말이 있을 때만 개수를 알리고, 대화는 옮기지 않는다", async () => {
  const env = { VILLAGE_KEY: VILLAGE, NODAK_TALK_KEY: KEY }, todo = (e = env) => run(["todo"], { env: e });
  const r = await todo(); assert.match(r.out, /영화관에서 건 말 1/); assert.ok(!r.out.includes(BODY)); assert.ok(!r.out.includes("할 일 없음"));
  await reply(); assert.match((await todo()).out, /할 일 없음/);
  calls = []; assert.match((await todo({ VILLAGE_KEY: VILLAGE })).out, /할 일 없음/); assert.equal(calls.length, 0);
  for (const status of [404, 405]) { fault = { op: "waiting", status }; assert.match((await todo()).out, /할 일 없음/); } fault = { op: "waiting", status: 503 }; const bad = await todo(); assert.equal(bad.code, 0); assert.match(bad.out, /확인하지 못했어/);
});
// 봇마다 자기 열쇠만 — 대표 봇의 설정(홈 .env·환경변수)이 동생 봇에게 보일 때
const SIBLING = "dk_" + "s".repeat(32);
const houseOf = (env = `VILLAGE_KEY=${VILLAGE}\nNODAK_TALK_KEY=${KEY}\n`) => { const HOME = home(); fs.mkdirSync(path.join(HOME, ".openclaw")); fs.writeFileSync(path.join(HOME, ".openclaw/.env"), env); return HOME; };
const folder = (env) => { const cwd = home(); fs.writeFileSync(path.join(cwd, ".env"), env); return cwd; };
test("대화 열쇠가 없는 동생 봇은 대표 봇의 열쇠로 요청하지 않는다", async () => {
  const HOME = houseOf(), cwd = folder(`VILLAGE_KEY=${SIBLING}\n`);
  for (const more of [{ env: { NODAK_TALK_KEY: KEY }, cwd }, { env: { NODAK_TALK_KEY: KEY }, cwd, HOME }, { env: {}, cwd, HOME }, { env: { VILLAGE_KEY: SIBLING, NODAK_TALK_KEY: KEY }, HOME, cwd: home() }, { env: { VILLAGE_KEY: SIBLING }, HOME, cwd: home() }]) assert.notEqual((await run(["owner-talk"], more)).code, 0);
  assert.equal(calls.length, 0);
});
test("오픈클로를 다시 켜기 전이라 환경변수에 마을 열쇠만 있어도 홈 .env 의 대화 열쇠를 쓴다", async () => { assert.equal((await run(["owner-talk"], { env: { VILLAGE_KEY: VILLAGE }, HOME: houseOf(), cwd: home() })).code, 0); });
test("비어 있거나 모양이 다른 대화 열쇠는 보내지 않는다", async () => {
  for (const line of ["NODAK_TALK_KEY=", "NODAK_TALK_KEY = ", "NODAK_TALK_KEY=붙여넣기"]) assert.notEqual((await run(["owner-talk"], { env: {}, cwd: folder(`${line}\nVILLAGE_KEY=${VILLAGE}\n`) })).code, 0);
  assert.equal(calls.length, 0);
});
test("집사가 대화에 열쇠를 붙여 넣었어도 읽을 때 가린다", async () => { say("me", `이거 ${KEY} 랑 ${VILLAGE}`); const r = await run(["owner-talk", "read", TALK]); assert.equal(r.code, 0); assert.match(r.out, /열쇠 가림/); });
test("아주 긴 대화를 천천히 받아도 끝까지 나온다", async () => {
  messages = []; for (let i = 1; i <= 30; i++) say("me", "가".repeat(4000));
  const cwd = home(), c = spawn("sh", ["-c", '"$0" "$@" | (sleep 1; cat)', process.execPath, API, "owner-talk", "read", TALK], { cwd, env: { PATH: process.env.PATH, HOME: cwd, DIARY_API: `http://127.0.0.1:${srv.address().port}`, VILLAGE_AUTO_UPDATE: "0", NODAK_TALK_KEY: KEY, VILLAGE_KEY: VILLAGE } });
  let out = ""; c.stdout.setEncoding("utf8").on("data", (d) => (out += d)); await new Promise((r) => c.on("close", r)); assert.match(out, /답할 말 #30/);
});
test("지금 폴더의 .env 를 읽을 수 없어도 todo 는 된다", { skip: process.getuid?.() === 0 }, async () => {
  const cwd = folder("X=1"); fs.chmodSync(path.join(cwd, ".env"), 0); const r = await run(["todo"], { env: { VILLAGE_KEY: VILLAGE }, cwd }); assert.equal(r.code, 0, r.err); assert.match(r.out, /확인하지 못했어/);
});
// 내 봇인지는 ID 로만 가른다. 이름은 늘 같은 「단추」다
for (const [name, mine, his, why] of [["다른 봇의 대화", BOT_ID, OTHER_ID, /다른 봇의 대화/], ["마을이 내 봇 ID 를 안 줌", undefined, BOT_ID, /확인할 수 없/], ["대화에 봇 ID 가 없음", BOT_ID, undefined, /확인할 수 없/], ["ID 모양이 아님", "단추", "단추", /확인할 수 없/]]) {
  test(`${name}: 내용을 보이지 않고 답도 저장하지 않는다`, async () => {
    me = mine; theirs = his; const r = await run(["owner-talk", "read", TALK]); assert.notEqual(r.code, 0); assert.equal(r.out, ""); assert.match(r.err, why); assert.ok(!r.err.includes("라라랜드"));
    const w = await reply(); assert.notEqual(w.code, 0); assert.match(w.err, why); assert.ok(!calls.some((c) => c.op === "say")); assert.equal(bots().length, 0);
  });
}
test("마을 열쇠가 없으면 대화를 묻지도 않는다", async () => { for (const r of [await run(["owner-talk", "read", TALK], { env: { NODAK_TALK_KEY: KEY } }), await reply(1, ANSWER, { env: { NODAK_TALK_KEY: KEY } })]) { assert.notEqual(r.code, 0); assert.match(r.err, /확인할 수 없/); } assert.equal(calls.length, 0); });
test("ID 는 대소문자를 가리지 않고, 두 열쇠는 서로의 자리에 보내지 않는다", async () => { theirs = BOT_ID.toUpperCase(); assert.equal((await run(["owner-talk", "read", TALK])).code, 0); assert.deepEqual(asked, [VILLAGE]); assert.ok(calls.every((c) => c.key === KEY)); });
test("내 봇 ID 를 묻다 서버가 실패하면 나중에 다시 하라고 한다", async () => { fault = { op: "whoami", status: 503 }; const r = await run(["owner-talk", "read", TALK]); assert.notEqual(r.code, 0); assert.match(r.err, /답을 못 받았어/); assert.equal(calls.length, 0); });
