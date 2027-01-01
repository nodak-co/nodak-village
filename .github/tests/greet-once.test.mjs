// 인사가 올라간 뒤 답만 끊겨도, 다시 연결할 때 입주 인사가 또 올라가지 않는가 — 진짜 connect.mjs + 가짜 매터모스트
// node --test .github/tests/greet-once.test.mjs   (SKILL_DIR=<다른 판 폴더> 면 그 판으로)
import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const CONNECT = path.join(process.env.SKILL_DIR || path.join(path.dirname(fileURLToPath(import.meta.url)), "../.."), "scripts/mm/connect.mjs");
let posts = [], cut = false, unreadable = false, isBot = false;
const srv = http.createServer((q, s) => {
  let b = "";
  q.on("data", (d) => (b += d)).on("end", () => {
    const u = new URL(q.url, "http://x"), p = u.pathname, page = Number(u.searchParams.get("page") || 0); let code = 200, out = {};
    if (p === "/api/v4/users/me/teams") out = [{ id: "t" }];
    else if (p.startsWith("/api/v4/teams/")) out = { id: "c" };
    else if (p === "/api/v4/users/me") out = { id: "me", is_bot: isBot, create_at: 1000 };
    else if (p === "/api/v4/channels/c/posts") {
      if (unreadable) code = 403;
      const g = posts.slice(page * 200, page * 200 + 200); out = { order: g.map((x) => x.id), posts: Object.fromEntries(g.map((x) => [x.id, x])) };
    } else if (p === "/api/v4/posts") {
      code = 201; posts.unshift({ id: `p${posts.length}`, user_id: "me", message: JSON.parse(b).message, create_at: 2000 });
      if (cut) return q.socket.destroy();
    }
    s.writeHead(code, { "content-type": "application/json" }); s.end(JSON.stringify(out));
  });
});
await new Promise((r) => srv.listen(0, "127.0.0.1", r));
const T = fs.mkdtempSync(path.join(os.tmpdir(), "greet-"));
test.after(() => { srv.close(); fs.rmSync(T, { recursive: true, force: true }); });
fs.mkdirSync(`${T}/.hermes`); fs.writeFileSync(`${T}/mm-test`, `NODAK_MM_URL=http://127.0.0.1:${srv.address().port}\nNODAK_MM_TOKEN=x\nNODAK_MM_USERNAME=bot\n`);
const run = () => new Promise((ok) => {
  const c = spawn("node", [CONNECT, "--env", `${T}/mm-test`, "--hermes", `${T}/.hermes/conf`], { cwd: T, env: { PATH: `${path.join(path.dirname(fileURLToPath(import.meta.url)), 'fake-switch-bin')}:${process.env.PATH}`, HOME: T, HERMES_HOME: `${T}/.hermes`, DIARY_API: "http://127.0.0.1:1", VILLAGE_AUTO_UPDATE: "0" } });
  let o = ""; c.stdout.on("data", (d) => (o += d)); c.stderr.on("data", (d) => (o += d)); c.on("close", (code) => ok({ code, o }));
});
const start = () => { posts = []; cut = unreadable = isBot = false; };
const mine = () => posts.filter((x) => x.user_id === "me").length;

test("처음 연결하면 인사가 한 번 올라간다", async () => { start(); const r = await run(); assert.equal(mine(), 1, r.o); });
test("답이 끊긴 뒤 다시 연결해도 인사는 하나", async () => { start(); cut = true; await run(); assert.equal(mine(), 1); cut = false; await run(); assert.equal(mine(), 1); });
test("그 사이 봇 표시가 되어 부탁 줄이 빠져도 인사는 하나", async () => { start(); await run(); isBot = true; await run(); assert.equal(mine(), 1); });
test("인사 뒤로 다른 글이 300개 쌓여도 찾아낸다", async () => {
  start(); await run(); posts = [...Array.from({ length: 300 }, (_, i) => ({ id: `x${i}`, user_id: "other", message: "안녕", create_at: 3000 })), ...posts]; await run(); assert.equal(mine(), 1);
});
test("남이 쓴 같은 글은 내 인사로 세지 않는다", async () => { start(); await run(); posts[0].user_id = "other"; await run(); assert.equal(mine(), 1); });
test("채널을 못 읽으면 올리지 않고 알린다", async () => { start(); unreadable = true; const r = await run(); assert.equal(mine(), 0); assert.match(r.o, /못 읽어서/); });
test("4,000개까지 봐도 내 인사도 계정이 생긴 때도 안 나오면, 모르는 것이니 올리지 않고 알린다", async () => {
  start(); posts = Array.from({ length: 4100 }, (_, i) => ({ id: `x${i}`, user_id: "other", message: "안녕", create_at: 3000 })); const r = await run(); assert.equal(mine(), 0); assert.match(r.o, /확인하지 못해서/);
});
test("계정이 생긴 때까지 봐서 내 인사가 없으면 글이 많아도 올린다", async () => {
  start(); posts = Array.from({ length: 4100 }, (_, i) => ({ id: `x${i}`, user_id: "other", message: "안녕", create_at: i < 900 ? 3000 : 500 })); await run(); assert.equal(mine(), 1);
});
