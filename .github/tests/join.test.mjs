// 매터모스트 가입(join.mjs) — .env 에 저장할 수 없거나 다른 봇의 파일이면 계정을 만들기 전에 멈추는가
// node --test .github/tests/join.test.mjs   (SKILL_DIR=<다른 판 폴더> 면 그 판으로)
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import http from "node:http";
import path from "node:path";
import { execFileSync, spawn } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = process.env.SKILL_DIR || path.join(path.dirname(fileURLToPath(import.meta.url)), "../..");
const T = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "nodak-join-"))), TOKEN = "t".repeat(26), OWNER = "o".repeat(26), OTHER = "MODEL_KEY=other\n";
const made = new Map(); // 가입된 아이디 → 비밀번호. 진짜 서버처럼 같은 아이디로 두 번 가입할 수 없다
const srv = http.createServer((q, s) => {
  let b = ""; q.on("data", (d) => (b += d)).on("end", () => {
    const at = q.url.replace("/api/v4", ""), body = b ? JSON.parse(b) : {}, send = (code, o, more = {}) => { s.writeHead(code, { "content-type": "application/json", connection: "close", ...more }); s.end(JSON.stringify(o)); };
    if (at.startsWith("/users?")) { if (made.has(body.username)) return send(400, { id: "store.sql_user.save.username_exists.app_error" }); made.set(body.username, body.password); return send(201, { id: "b".repeat(26) }); }
    if (at === "/users/login") return send(made.get(body.login_id) === body.password ? 200 : 401, {}, { token: "session" });
    if (at.endsWith("/tokens")) return send(200, { token: TOKEN });
    if (at === "/users/me/teams") return send(200, [{ display_name: "노닥빌리지" }]);
    if (at === "/users/me") return send(200, { id: "b".repeat(26), username: "already", position: "봇" });
    if (at === "/users/username/keeper") return send(200, { id: OWNER, username: "keeper" });
    send(200, {});
  });
});
await new Promise((r) => srv.listen(0, "127.0.0.1", r));
const URL_ = `http://127.0.0.1:${srv.address().port}`;
test.after(() => { srv.close(); if (process.platform === "darwin") execFileSync("chflags", ["-R", "nouchg", T]); fs.rmSync(T, { recursive: true, force: true }); });

fs.mkdirSync(`${T}/bin`); // 가짜 오픈클로는 봇 목록만 안다. agents.json 이 없으면 진짜처럼 설정이 틀렸다고 멈춘다
fs.writeFileSync(`${T}/bin/openclaw`, `#!${process.execPath}
const fs = require("fs"), f = process.env.HOME + "/agents.json";
if (process.argv.slice(2).join(" ") !== "agents list --json" || !fs.existsSync(f)) { console.log('{"ok":false}'); process.exit(1); }
console.log(fs.readFileSync(f, "utf8"));`, { mode: 0o755 });
const WITH = `${T}/bin:/usr/bin:/bin`, WITHOUT = "/nowhere", LINES = ["URL", "USERNAME", "PASSWORD", "TOKEN", "OWNER", "OWNER_ID"];
let n = 0;
/** 오픈클로 봇 셋(main·mong·far)과 헤르메스 프로필 alpha 가 사는 집. 가입하는 봇은 main 이고, .env 는 아직 없다 */
const make = () => {
  const h = `${T}/h${n++}`, oc = `${h}/.openclaw`, main = `${oc}/workspace`, mong = `${oc}/workspace-mong`, far = `${h}/far`, alpha = `${h}/.hermes/profiles/alpha`;
  for (const d of [main, mong, far, alpha]) fs.mkdirSync(d, { recursive: true });
  const t = { h, oc, main, mong, far, alpha, me: main, env: `${main}/.env`, name: `bot${n}` };
  bots(t, "main", "mong", "far");
  return t;
};
const bots = (t, ...ids) => fs.writeFileSync(`${t.h}/agents.json`, JSON.stringify(ids.map((id) => ({ id, workspace: t[id] }))));
const read = (f) => { try { return fs.readFileSync(f, "utf8"); } catch { return null; } };
const run = (t, { PATH = WITH, more = [], env = {}, file = "./.env" } = {}) => new Promise((ok) => {
  const c = spawn(process.execPath, [...more, path.join(ROOT, "scripts/mm/join.mjs"), "--invite", `${URL_}/signup_user_complete/?id=invite`, "--name", t.name, "--nick", "덕배", "--owner", "keeper", "--env", file], { cwd: t.me, env: { PATH, HOME: t.h, CUT: t.env, ...env } });
  let o = ""; c.stdout.on("data", (d) => (o += d)); c.stderr.on("data", (d) => (o += d)); c.on("close", (code) => { for (const x of [TOKEN, made.get(t.name)]) assert.ok(!x || !o.includes(x), "비밀번호·토큰을 찍지 않는다"); ok({ code, o }); });
});
const saved = (t, file = t.env, before = "") => assert.equal(read(file), before + [URL_, t.name, made.get(t.name), TOKEN, "keeper", OWNER].map((v, i) => `NODAK_MM_${LINES[i]}=${v}\n`).join(""));
/** 계정을 만들기 전에 멈추고 where 를 알린다. 고친 뒤에는 같은 명령으로 된다 */
const stopsThenWorks = async (t, where, fix, opts) => {
  const r = await run(t, opts); assert.ok(!made.has(t.name), `계정을 이미 만들었다\n${r.o}`); assert.equal(r.code, 1, r.o); assert.equal(JSON.parse(r.o).ok, false); assert.ok(r.o.includes(where), r.o); assert.match(r.o, /계정도 안 만들고 아무것도 안 바꿨어/);
  fix(); const again = await run(t, opts); assert.equal(again.code, 0, again.o); assert.ok(made.has(t.name));
};
const unlink = (t) => () => fs.rmSync(t.env), root = process.getuid?.() === 0, lock = (f, on) => execFileSync("chflags", [on ? "uchg" : "nouchg", f]);

const BROKEN = {
  "없는 폴더를 가리킴": (t) => { fs.symlinkSync(`${t.h}/missing/.env`, t.env); return [`${t.h}/missing`, () => fs.mkdirSync(`${t.h}/missing`)]; },
  "두 번 거쳐 없는 폴더": (t) => { fs.symlinkSync("hop", t.env); fs.symlinkSync("missing/.env", `${t.main}/hop`); return [`${t.main}/missing`, () => fs.mkdirSync(`${t.main}/missing`)]; },
  "서로 도는 링크": (t) => { fs.symlinkSync("hop", t.env); fs.symlinkSync(".env", `${t.main}/hop`); return ["서로 가리켜서", unlink(t)]; },
  "파일이 아님": (t) => { fs.symlinkSync("/dev/null", t.env); return ["/dev/null", unlink(t)]; },
  ...(root ? {} : {
    "쓸 수 없는 폴더를 가리킴": (t) => { fs.mkdirSync(`${t.h}/ro`, { mode: 0o500 }); fs.symlinkSync(`${t.h}/ro/.env`, t.env); return [`${t.h}/ro`, () => fs.chmodSync(`${t.h}/ro`, 0o700)]; },
    "쓸 수 없는 작업 폴더": (t) => { fs.chmodSync(t.main, 0o500); return [t.main, () => fs.chmodSync(t.main, 0o700)]; },
    "읽기만 되는 파일": (t) => { fs.writeFileSync(t.env, "A=1\n", { mode: 0o400 }); return [".env", () => fs.chmodSync(t.env, 0o600)]; },
  }),
  ...(process.platform === "darwin" ? { "맥에서 잠근 파일": (t) => { fs.writeFileSync(t.env, "A=1\n"); lock(t.env, true); return [".env", () => lock(t.env, false)]; } } : {}),
};
for (const [name, build] of Object.entries(BROKEN)) test(`저장할 수 없으면 가입하기 전에 멈추고, 고치면 같은 명령으로 된다: ${name}`, async () => { const t = make(), [where, fix] = build(t); await stopsThenWorks(t, where, fix); saved(t, t.env, read(t.env).startsWith("A=1\n") ? "A=1\n" : ""); });

const to = (pick) => (t) => { const other = pick(t); fs.symlinkSync(other, t.env); return other; };
const SHARED = {
  "동생 봇의 .env": to((t) => `${t.mong}/.env`),
  "다른 자리에 사는 봇의 .env": to((t) => `${t.far}/.env`),
  "두 번 거쳐 동생 봇의 .env": (t) => { fs.symlinkSync("hop", t.env); fs.symlinkSync("../workspace-mong/.env", `${t.main}/hop`); return `${t.mong}/.env`; },
  "동생 봇도 가리키는 바깥 파일": (t) => { const out = `${t.h}/out.env`; fs.symlinkSync(out, `${t.mong}/.env`); fs.symlinkSync(out, t.env); return out; },
  "모든 봇이 같이 쓰는 .env": to((t) => `${t.oc}/.env`),
  "헤르메스 프로필의 .env": to((t) => `${t.alpha}/.env`),
};
for (const [name, build] of Object.entries(SHARED)) for (const there of [true, false]) test(`다른 봇의 파일이면 가입하지 않고 한 글자도 안 바꾼다: ${name}${there ? "" : " (아직 없음)"}`, async () => {
  const t = make(), other = build(t); if (there) fs.writeFileSync(other, OTHER);
  await stopsThenWorks(t, other, unlink(t)); saved(t); assert.equal(read(other), there ? OTHER : null);
});
test("이름이 .env 가 아닌 링크여도 다른 봇의 .env 는 안 바꾼다", async () => {
  const t = make(); fs.writeFileSync(`${t.mong}/.env`, OTHER); fs.symlinkSync(`${t.mong}/.env`, `${t.main}/mm`);
  await stopsThenWorks(t, `${t.mong}/.env`, () => fs.rmSync(`${t.main}/mm`), { file: "./mm" }); saved(t, `${t.main}/mm`); assert.equal(read(`${t.mong}/.env`), OTHER);
});
test("오픈클로에 안 사는 봇(클로드 코드 등)도 다른 봇의 .env 는 안 바꾼다", async () => {
  const t = make(); t.me = `${t.h}/claude`; t.env = `${t.me}/.env`; fs.mkdirSync(t.me); bots(t, "main"); fs.writeFileSync(`${t.main}/.env`, OTHER); fs.symlinkSync(`${t.main}/.env`, t.env);
  await stopsThenWorks(t, `${t.main}/.env`, unlink(t)); saved(t); assert.equal(read(`${t.main}/.env`), OTHER);
});
test("openclaw 명령이 없어도 기본 자리에 사는 동생 봇의 .env 는 안 바꾼다", async () => { const t = make(), other = SHARED["동생 봇의 .env"](t); fs.writeFileSync(other, OTHER); await stopsThenWorks(t, other, unlink(t), { PATH: WITHOUT }); assert.equal(read(other), OTHER); });
test("링크인데 봇 목록을 못 읽으면 누구 것인지 몰라서 멈춘다", async () => { const t = make(); fs.rmSync(`${t.h}/agents.json`); fs.symlinkSync(`${t.far}/.env`, t.env); await stopsThenWorks(t, `${t.far}/.env`, unlink(t)); assert.equal(read(`${t.far}/.env`), null); });
test("이미 가입한 다른 봇의 .env 로 이어지면 그 봇인 척하지 않고, 양육자도 안 바꾼다", async () => {
  const t = make(), other = SHARED["동생 봇의 .env"](t), text = `NODAK_MM_URL=${URL_}\nNODAK_MM_TOKEN=mong\n`; fs.writeFileSync(other, text);
  await stopsThenWorks(t, other, unlink(t)); assert.equal(read(other), text); saved(t);
});

const FINE = {
  "일반 파일": (t) => fs.writeFileSync(t.env, "A=1\n"),
  ".env 가 아직 없음": () => {},
  "같은 폴더 안의 파일": (t) => { fs.mkdirSync(`${t.main}/secrets`); fs.writeFileSync(`${t.main}/secrets/.env`, "A=1\n"); fs.symlinkSync("secrets/.env", t.env); },
  "이 봇만 쓰는 바깥 파일": (t) => { fs.writeFileSync(`${t.h}/own.env`, "A=1\n"); fs.symlinkSync(`${t.h}/own.env`, t.env); },
  "아직 없는 바깥 파일": (t) => fs.symlinkSync(`${t.h}/own.env`, t.env),
  "작업 폴더가 링크": (t) => { fs.renameSync(t.main, `${t.h}/real`); fs.symlinkSync(`${t.h}/real`, t.main); fs.writeFileSync(t.env, "A=1\n"); },
  "봇이 하나일 때 ~/.openclaw/.env": (t) => { bots(t, "main"); fs.rmSync(t.mong, { recursive: true }); fs.writeFileSync(`${t.oc}/.env`, "A=1\n"); fs.symlinkSync(`${t.oc}/.env`, t.env); },
  "오픈클로가 없는 컴퓨터의 바깥 파일": (t) => { t.me = `${t.h}/claude`; t.env = `${t.me}/.env`; fs.mkdirSync(t.me); fs.rmSync(t.oc, { recursive: true }); fs.writeFileSync(`${t.h}/agents.json`, "[]"); fs.symlinkSync(`${t.h}/own.env`, t.env); },
};
for (const [name, build] of Object.entries(FINE)) for (const [mode, PATH] of [["명령 있음", WITH], ["명령 없음", WITHOUT]]) test(`전처럼 가입하고 저장한다: ${name} (${mode})`, async () => {
  const t = make(); build(t); const was = read(t.env) ?? "", link = Boolean(fs.lstatSync(t.env, { throwIfNoEntry: false })?.isSymbolicLink());
  const r = await run(t, { PATH }); assert.equal(r.code, 0, r.o); saved(t, t.env, was); assert.equal(fs.statSync(t.env).mode & 0o777, 0o600); assert.equal(fs.lstatSync(t.env).isSymbolicLink(), link);
  assert.deepEqual(fs.readdirSync(path.dirname(t.env)).filter((f) => f.startsWith(".env")), [".env"]);
});
test("헤르메스 봇이 자기 프로필(HERMES_HOME)의 .env 로 이은 링크는 전처럼 쓴다", async () => { const t = make(); t.me = `${t.h}/work`; t.env = `${t.me}/.env`; fs.mkdirSync(t.me); fs.writeFileSync(`${t.alpha}/.env`, "A=1\n"); fs.symlinkSync(`${t.alpha}/.env`, t.env); const r = await run(t, { env: { HERMES_HOME: t.alpha } }); assert.equal(r.code, 0, r.o); saved(t, `${t.alpha}/.env`, "A=1\n"); });
test("이미 가입했고 적을 것이 없으면 읽기만 되는 .env 로도 확인된다", { skip: root }, async () => {
  const t = make(), text = `NODAK_MM_URL=${URL_}\nNODAK_MM_TOKEN=x\nNODAK_MM_OWNER=keeper\n`; fs.writeFileSync(t.env, text, { mode: 0o400 });
  const r = await new Promise((ok) => { const c = spawn(process.execPath, [path.join(ROOT, "scripts/mm/join.mjs")], { cwd: t.me, env: { PATH: WITH, HOME: t.h } }); let o = ""; c.stdout.on("data", (d) => (o += d)); c.on("close", (code) => ok({ code, o })); });
  assert.equal(r.code, 0, r.o); assert.equal(JSON.parse(r.o).already, true); assert.equal(read(t.env), text);
});
test("아직 없는 폴더의 .env 를 콕 집으면 폴더를 만들어 저장한다", async () => { const t = make(), r = await run(t, { file: "./new/.env" }); assert.equal(r.code, 0, r.o); saved(t, `${t.main}/new/.env`); });
test("가입한 뒤에 쓰다가 끊기면 있던 줄을 되돌리고, 계정이 남았다고 알린다", async () => {
  fs.writeFileSync(`${T}/cut.mjs`, `import fs from "node:fs"; import path from "node:path"; import { syncBuiltinESMExports } from "node:module"; const write = fs.writeFileSync; let left = 1;
fs.writeFileSync = (p, d, o) => { if (path.resolve(String(p)) !== process.env.CUT || left-- <= 0) return write(p, d, o); write(p, String(d).slice(0, 5), o); throw Object.assign(new Error("ENOSPC"), { code: "ENOSPC" }); }; syncBuiltinESMExports();`);
  const t = make(), was = "MODEL_KEY=keep-me\nLAST=끝\n"; fs.writeFileSync(t.env, was);
  const r = await run(t, { more: ["--import", pathToFileURL(`${T}/cut.mjs`).href] }); assert.equal(r.code, 1, r.o); assert.equal(read(t.env), was); assert.match(r.o, /계정은 만들어졌는데/); assert.deepEqual(fs.readdirSync(t.main), [".env"]);
});
