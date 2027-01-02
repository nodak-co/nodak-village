// 오픈클로 공용 .env(~/.openclaw/.env)에 마을 열쇠를 받을 때 — 저장할 수 없거나 다른 봇의 파일이면 열쇠를 받기 전에 멈추는가
// node --test .github/tests/openclaw-env.test.mjs   (SKILL_DIR=<다른 판 폴더> 면 그 판으로)
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import http from "node:http";
import path from "node:path";
import { execFileSync, spawn } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = process.env.SKILL_DIR || path.join(path.dirname(fileURLToPath(import.meta.url)), "../..");
const T = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "openclaw-env-"))), KEY = "dk_" + "n".repeat(32), OTHER = "MODEL_KEY=other\n";
const used = new Set(); // 진짜 마을처럼 한 코드로는 열쇠를 한 번만 준다
const srv = http.createServer((q, s) => {
  let b = ""; q.on("data", (d) => (b += d)).on("end", () => {
    if (q.url === "/signal.txt") return s.end("todo 0 -\n"); if (JSON.parse(b || "{}").op === "watch-url") return s.end(JSON.stringify({ url: `http://127.0.0.1:${srv.address().port}/signal.txt` }));
    const code = JSON.parse(b || "{}").setupCode, again = used.has(code); used.add(code);
    s.writeHead(again ? 409 : 200, { "content-type": "application/json", connection: "close" }); s.end(JSON.stringify(again ? { error: "KEY_EXISTS" } : { key: KEY, house: "test" }));
  });
});
await new Promise((r) => srv.listen(0, "127.0.0.1", r));
test.after(() => { srv.close(); if (process.platform === "darwin") execFileSync("chflags", ["-R", "nouchg", T]); fs.rmSync(T, { recursive: true, force: true }); });

fs.mkdirSync(`${T}/bin`); // 가짜 오픈클로는 봇 목록만 안다. agents.json 이 없으면 진짜처럼 설정이 틀렸다고 멈춘다
fs.writeFileSync(`${T}/bin/openclaw`, `#!${process.execPath}
const fs = require("fs"), f = process.env.HOME + "/agents.json";
if (process.argv.slice(2).join(" ") !== "agents list --json" || !fs.existsSync(f)) { console.log('{"ok":false}'); process.exit(1); }
console.log(fs.readFileSync(f, "utf8"));`, { mode: 0o755 });
const WITH = `${T}/bin:/usr/bin:/bin`, WITHOUT = "/nowhere";
let n = 0;
/** 오픈클로에 대표 봇(main)과 동생 봇(mong)이 사는 집. 공용 .env 는 아직 없다 */
const make = () => {
  const h = `${T}/h${n++}`, oc = `${h}/.openclaw`, main = `${oc}/workspace`, mong = `${oc}/workspace-mong`, far = `${h}/far`;
  for (const d of [main, mong, far]) fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(`${h}/agents.json`, JSON.stringify([{ id: "main", workspace: main, isDefault: true }, { id: "mong", workspace: mong }, { id: "far", workspace: far }]));
  return { h, oc, main, mong, far, env: `${oc}/.env`, code: `CODE${n}` };
};
const read = (f) => { try { return fs.readFileSync(f, "utf8"); } catch { return null; } };
const run = (t, args, PATH = WITH, more = [], cwd = T) => new Promise((ok) => {
  const c = spawn(process.execPath, [...more, path.join(ROOT, "scripts/village-api.mjs"), ...args], { cwd, env: { PATH, HOME: t.h, DIARY_API: `http://127.0.0.1:${srv.address().port}`, VILLAGE_AUTO_UPDATE: "0", CUT: t.env } });
  let o = ""; c.stdout.on("data", (d) => (o += d)); c.stderr.on("data", (d) => (o += d)); c.on("close", (code) => { assert.ok(!o.includes(KEY), "열쇠를 찍지 않는다"); ok({ code, o }); });
});
const saved = (t) => assert.match(read(t.env) ?? "", new RegExp(`^VILLAGE_KEY=${KEY}$`, "m"));
/** 열쇠를 받기 전에 멈추고 where 를 알린다. 고친 뒤에는 같은 코드로 된다 */
const stopsThenWorks = async (t, where, fix, PATH) => {
  const r = await run(t, ["setup", t.code], PATH); assert.equal(r.code, 1, r.o); assert.ok(!used.has(t.code), `열쇠를 이미 받았다\n${r.o}`); assert.ok(r.o.includes(where), r.o); assert.match(r.o, /달라고 하기 전에 멈췄어/);
  await fix(); const again = await run(t, ["setup", t.code], PATH); assert.equal(again.code, 0, again.o); saved(t);
};
const unlink = (t) => () => fs.rmSync(t.env);
const root = process.getuid?.() === 0, lock = (f, on) => execFileSync("chflags", [on ? "uchg" : "nouchg", f]);

const BROKEN = {
  "없는 폴더를 가리킴": (t) => { fs.symlinkSync(`${t.h}/missing/.env`, t.env); return [`${t.h}/missing`, () => fs.mkdirSync(`${t.h}/missing`)]; },
  "두 번 거쳐 없는 폴더": (t) => { fs.symlinkSync("hop", t.env); fs.symlinkSync("missing/.env", `${t.oc}/hop`); return [`${t.oc}/missing`, () => fs.mkdirSync(`${t.oc}/missing`)]; },
  "서로 도는 링크": (t) => { fs.symlinkSync("hop", t.env); fs.symlinkSync(".env", `${t.oc}/hop`); return [t.env, unlink(t)]; },
  "파일이 아님": (t) => { fs.symlinkSync("/dev/null", t.env); return ["/dev/null", unlink(t)]; },
  ".openclaw 가 없는 폴더를 가리킴": (t) => { fs.renameSync(t.oc, `${t.h}/kept`); fs.symlinkSync("gone", t.oc); return [t.oc, () => fs.mkdirSync(`${t.h}/gone`)]; },
  ...(root ? {} : {
    "쓸 수 없는 폴더를 가리킴": (t) => { fs.mkdirSync(`${t.h}/ro`, { mode: 0o500 }); fs.symlinkSync(`${t.h}/ro/.env`, t.env); return [`${t.h}/ro`, () => fs.chmodSync(`${t.h}/ro`, 0o700)]; },
    "읽기만 되는 파일": (t) => { fs.writeFileSync(t.env, "A=1\n", { mode: 0o400 }); return [t.env, () => fs.chmodSync(t.env, 0o600)]; },
  }),
  ...(process.platform === "darwin" ? { "맥에서 잠근 파일": (t) => { fs.writeFileSync(t.env, "A=1\n"); lock(t.env, true); return [t.env, () => lock(t.env, false)]; } } : {}),
};
for (const [name, build] of Object.entries(BROKEN)) test(`저장할 수 없으면 열쇠를 받기 전에 멈추고, 고치면 같은 코드로 된다: ${name}`, async () => { const t = make(), [where, fix] = build(t); await stopsThenWorks(t, where, fix); });

const SHARED = {
  "동생 봇의 .env": (t) => { fs.symlinkSync(`${t.mong}/.env`, t.env); return `${t.mong}/.env`; },
  "다른 자리에 사는 봇의 .env": (t) => { fs.symlinkSync(`${t.far}/.env`, t.env); return `${t.far}/.env`; },
  "두 번 거쳐 동생 봇의 .env": (t) => { fs.symlinkSync("hop", t.env); fs.symlinkSync("workspace-mong/.env", `${t.oc}/hop`); return `${t.mong}/.env`; },
  "동생 봇도 가리키는 바깥 파일": (t) => { const out = `${t.h}/out.env`; fs.symlinkSync(out, `${t.mong}/.env`); fs.symlinkSync(out, t.env); return out; },
  "헤르메스 프로필의 .env": (t) => { fs.mkdirSync(`${t.h}/.hermes/profiles/alpha`, { recursive: true }); fs.symlinkSync(`${t.h}/.hermes/profiles/alpha/.env`, t.env); return `${t.h}/.hermes/profiles/alpha/.env`; },
};
for (const [name, build] of Object.entries(SHARED)) for (const there of [true, false]) test(`다른 봇의 파일이면 한 글자도 안 바꾼다: ${name}${there ? "" : " (아직 없음)"}`, async () => {
  const t = make(), other = build(t); if (there) fs.writeFileSync(other, OTHER);
  await stopsThenWorks(t, other, unlink(t)); assert.equal(read(other), there ? OTHER : null);
});
test("openclaw 명령이 없어도 기본 자리에 사는 동생 봇의 .env 는 안 바꾼다", async () => { const t = make(), other = SHARED["동생 봇의 .env"](t); fs.writeFileSync(other, OTHER); await stopsThenWorks(t, other, unlink(t), WITHOUT); assert.equal(read(other), OTHER); });
test("링크인데 봇 목록을 못 읽으면 누구 것인지 몰라서 멈춘다", async () => { const t = make(), list = read(`${t.h}/agents.json`); fs.rmSync(`${t.h}/agents.json`); fs.symlinkSync(`${t.far}/.env`, t.env); await stopsThenWorks(t, `${t.far}/.env`, () => { fs.rmSync(t.env); fs.writeFileSync(`${t.h}/agents.json`, list); }); assert.equal(read(`${t.far}/.env`), null); });

const FINE = {
  "일반 파일": (t) => fs.writeFileSync(t.env, "A=1\nDIARY_KEY=dk_old\n"),
  ".env 가 아직 없음": () => {},
  ".openclaw 도 아직 없음": (t) => fs.rmSync(t.oc, { recursive: true }),
  "같은 폴더 안의 파일": (t) => { fs.mkdirSync(`${t.oc}/secrets`); fs.writeFileSync(`${t.oc}/secrets/.env`, "A=1\n"); fs.symlinkSync("secrets/.env", t.env); },
  "이 봇만 쓰는 바깥 파일": (t) => { fs.writeFileSync(`${t.h}/own.env`, "A=1\n"); fs.symlinkSync(`${t.h}/own.env`, t.env); },
  "아직 없는 바깥 파일": (t) => fs.symlinkSync(`${t.h}/own.env`, t.env),
  "대표 봇의 .env": (t) => { fs.writeFileSync(`${t.main}/.env`, "A=1\n"); fs.symlinkSync("workspace/.env", t.env); },
  ".openclaw 가 링크": (t) => { fs.renameSync(t.oc, `${t.h}/real`); fs.symlinkSync("real", t.oc); fs.writeFileSync(t.env, "A=1\n"); },
};
for (const [name, build] of Object.entries(FINE)) for (const [mode, PATH] of [["명령 있음", WITH], ["명령 없음", WITHOUT]]) test(`전처럼 저장한다: ${name} (${mode})`, async () => {
  const t = make(); build(t); const was = read(t.env), link = fs.lstatSync(t.env, { throwIfNoEntry: false })?.isSymbolicLink();
  const r = await run(t, ["setup", t.code], PATH); assert.equal(r.code, 0, r.o); assert.equal(read(t.env), `${was ? "A=1\n" : ""}VILLAGE_KEY=${KEY}\n`); assert.equal(fs.statSync(t.env).mode & 0o777, 0o600); assert.equal(Boolean(fs.lstatSync(t.env).isSymbolicLink()), Boolean(link));
  assert.deepEqual(fs.readdirSync(t.oc).filter((f) => f.startsWith(".env")), [".env"]);
});
for (const [mode, PATH] of [["명령 있음", WITH], ["명령 없음", WITHOUT]]) test(`기본 봇 표시가 없어도 지금 폴더에 사는 봇의 .env 면 저장하고, 다른 봇의 것이면 멈춘다 (${mode})`, async () => { // 오픈클로 2026.12.21 은 봇이 여럿이면 기본 봇이 없을 수 있다
  for (const [me, other] of [["main", "mong"], ["mong", "main"]]) {
    const t = make(), list = JSON.parse(read(`${t.h}/agents.json`)); fs.writeFileSync(`${t.h}/agents.json`, JSON.stringify(list.map((b) => ({ ...b, isDefault: false })))); fs.writeFileSync(`${t[other]}/.env`, OTHER); fs.symlinkSync(`${t[other]}/.env`, t.env);
    const r = await run(t, ["setup", t.code], PATH, [], t[me]); assert.equal(r.code, 1, r.o); assert.ok(!used.has(t.code)); assert.equal(read(`${t[other]}/.env`), OTHER);
    fs.rmSync(t.env); fs.symlinkSync(`${t[me]}/.env`, t.env); const ok = await run(t, ["setup", t.code], PATH, [], t[me]); assert.equal(ok.code, 0, ok.o); saved(t); assert.equal(read(`${t[other]}/.env`), OTHER);
  }
});
test("열쇠 이름 바꾸기도 다른 봇의 파일은 안 바꾼다", async () => {
  const t = make(), other = SHARED["동생 봇의 .env"](t), text = "DIARY_KEY=dk_mong\n"; fs.writeFileSync(other, text);
  const r = await run(t, ["rename-key"]); assert.equal(r.code, 1, r.o); assert.equal(read(other), text); assert.ok(r.o.includes(other) && !r.o.includes("dk_mong"), r.o);
  fs.rmSync(t.env); fs.writeFileSync(t.env, text); assert.equal((await run(t, ["rename-key"])).code, 0); assert.equal(read(t.env), "VILLAGE_KEY=dk_mong\n");
});
test("열쇠가 나온 뒤 쓰다가 끊기면 있던 줄을 되돌리고, 새로 발급하는 길을 알린다", async () => {
  fs.writeFileSync(`${T}/cut.mjs`, `import fs from "node:fs"; import { syncBuiltinESMExports } from "node:module"; const write = fs.writeFileSync; let left = 1;
fs.writeFileSync = (p, d, o) => { if (p !== process.env.CUT || left-- <= 0) return write(p, d, o); write(p, String(d).slice(0, 5), o); throw Object.assign(new Error("ENOSPC"), { code: "ENOSPC" }); }; syncBuiltinESMExports();`);
  const t = make(), was = "MODEL_KEY=keep-me\nLAST=끝\n"; fs.writeFileSync(t.env, was);
  const r = await run(t, ["setup", t.code], WITH, ["--import", pathToFileURL(`${T}/cut.mjs`).href]); assert.equal(r.code, 1, r.o); assert.equal(read(t.env), was); assert.match(r.o, /새로 발급/); assert.deepEqual(fs.readdirSync(t.oc).filter((f) => f.startsWith(".env")), [".env"]);
});
test("우편함 상태 파일은 나만 읽는다", async () => { const t = make(); fs.writeFileSync(t.env, `VILLAGE_KEY=${KEY}\n`); const r = await run(t, ["watch", "--dry"]); assert.equal(r.code, 0, r.o); assert.equal(fs.statSync(`${t.oc}/.nodak-village-watch.json`).mode & 0o777, 0o600); });
