// 헤르메스 집의 값은 헤르메스 명령으로 하나씩만 — 못 읽은 값을 빈 값으로 넘기지 않는가, 다른 프로필을 안 건드리는가, 넣다 멈추면 되돌리는가
// node --test .github/tests/hermes-env.test.mjs   (SKILL_DIR=<다른 판 폴더> 면 그 판으로)
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import http from "node:http";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = process.env.SKILL_DIR || path.join(path.dirname(fileURLToPath(import.meta.url)), "../..");
const T = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "hermes-env-")));
const OWNER = "o".repeat(26), OTHER = "x".repeat(26), NEWKEY = "dk_" + "n".repeat(32);
let issued = 0;
const srv = http.createServer((q, s) => {
  let b = ""; q.on("data", (d) => (b += d)).on("end", () => {
    const p = q.url.split("?")[0]; let o = {};
    if (p === "/api/diary") issued++, o = { key: NEWKEY, house: "test" };
    else if (p === "/api/v4/users/me") o = { id: "me", username: "bot", is_bot: true, create_at: 1 };
    else if (p === "/api/v4/users/me/teams") o = []; else if (p === "/api/v4/channels/direct") o = { id: "dm" };
    s.writeHead(200, { "content-type": "application/json", connection: "close" }); s.end(JSON.stringify(o));
  });
});
await new Promise((r) => srv.listen(0, "127.0.0.1", r));
const URL_ = `http://127.0.0.1:${srv.address().port}`;
test.after(() => { srv.close(); fs.rmSync(T, { recursive: true, force: true }); });

// 진짜 헤르메스 1.1.1 처럼: --profile 이 없으면 active_profile 로 간다. fail = { "get KEY": [몇 번째, 오류글] }
const FAKE = `#!${process.execPath}
const fs = require("fs"), path = require("path"), a = process.argv.slice(2), H = process.env.HERMES_HOME, root = path.basename(path.dirname(H)) === "profiles" ? path.dirname(path.dirname(H)) : H;
fs.appendFileSync(root + "/calls", a.join(" ") + "\\n");
if (process.env.OLD) { console.error("hermes: error: argument command: invalid choice: 'env-path'"); process.exit(2); }
let who = H === root ? (fs.existsSync(root + "/active_profile") ? fs.readFileSync(root + "/active_profile", "utf8").trim() : "default") : path.basename(H);
if (a[0] === "--profile") { who = a[1]; a.splice(0, 2); }
const home = who === "default" ? root : root + "/profiles/" + who, f = home + "/store.json", [, op, ...r] = a, raw = r[0] === "--raw" && r.shift(), k = r[0];
const ff = root + "/fail.json", fail = fs.existsSync(ff) ? JSON.parse(fs.readFileSync(ff)) : {}, hit = fail[op + " " + (k || "")];
if (hit && --hit[0] === 0) { fs.writeFileSync(ff, JSON.stringify(fail)); console.error(hit[1]); process.exit(hit[2] ?? 9); } if (hit) fs.writeFileSync(ff, JSON.stringify(fail));
const s = fs.existsSync(f) ? JSON.parse(fs.readFileSync(f)) : {}, save = () => { fs.writeFileSync(f, JSON.stringify(s)); fs.appendFileSync(root + "/states", JSON.stringify(s) + "\\n"); };
if (op === "env-path") console.log(home + "/.env");
if (op !== "env-path" && op !== "set" && !(k in s) && !(op === "get" && process.env[k])) { console.error("Config key not set: " + k); process.exit(1); }
if (op === "get") console.log(raw || k.includes(".") ? process.env[k] ?? s[k] : "ab...cd");
if (op === "set") { s[k] = r[1]; save(); } if (op === "unset") { delete s[k]; save(); }`;
fs.mkdirSync(`${T}/bin`); fs.writeFileSync(`${T}/bin/hermes`, FAKE, { mode: 0o755 });
let n = 0;
const home = (store = {}, fail) => { const h = path.join(T, `h${n++}`); fs.mkdirSync(h); fs.writeFileSync(`${h}/.env`, "MODEL_KEY=secret\n"); fs.writeFileSync(`${h}/store.json`, JSON.stringify(store)); if (fail) fs.writeFileSync(`${h}/fail.json`, JSON.stringify(fail)); return h; };
const store = (h) => JSON.parse(fs.readFileSync(`${h}/store.json`));
const calls = (h) => (fs.existsSync(`${h}/calls`) ? fs.readFileSync(`${h}/calls`, "utf8") : "");
const env0 = (h) => fs.readFileSync(`${h}/.env`, "utf8");
const node = (h, args, env = {}) => new Promise((ok) => {
  const c = spawn(process.execPath, args, { cwd: T, env: { PATH: `${T}/bin:/usr/bin:/bin`, HOME: T, HERMES_HOME: h, DIARY_API: URL_, VILLAGE_AUTO_UPDATE: "0", ...env } });
  let o = ""; c.stdout.on("data", (d) => (o += d)); c.stderr.on("data", (d) => (o += d)); c.on("close", (code) => ok({ code, o }));
});
const api = (h, args, env) => node(h, [path.join(ROOT, "scripts/village-api.mjs"), ...args], env);
const lib = (h, code, env) => node(h, ["--input-type=module", "-e", `import { hermesEnv } from ${JSON.stringify(pathToFileURL(path.join(ROOT, "scripts/_hermes.mjs")).href)}; const e = hermesEnv(${JSON.stringify(`${h}/.env`)}); ${code}`], env);
const connect = (h, env) => { fs.writeFileSync(`${T}/mm`, `NODAK_MM_URL=${URL_}\nNODAK_MM_TOKEN=newtoken\nNODAK_MM_USERNAME=bot\nNODAK_MM_OWNER_ID=${OWNER}\n`); return node(h, [path.join(ROOT, "scripts/mm/connect.mjs"), "--env", `${T}/mm`, "--hermes"], env); };
const FLAKY = "temporary backend not set up", LIVE = { MATTERMOST_URL: `${URL_}/`, MATTERMOST_TOKEN: "oldtoken", MATTERMOST_ALLOWED_USERS: OWNER, MATTERMOST_HOME_CHANNEL: "home" };

test("명령으로 넣고 가려지지 않은 값을 읽는다. 비밀 파일은 열지도 바꾸지도 않는다", async () => {
  const h = home(); fs.chmodSync(`${h}/.env`, 0); const r = await lib(h, 'e.set("VILLAGE_KEY", "dk_1"); console.log(e.get("VILLAGE_KEY"), "[" + e.get("NOPE") + "]")');
  fs.chmodSync(`${h}/.env`, 0o600); assert.equal(r.o.trim(), "dk_1 []"); assert.equal(env0(h), "MODEL_KEY=secret\n"); assert.match(calls(h), /--profile default config set VILLAGE_KEY/);
});
test("이 명령을 모르는 옛 헤르메스와 hermes 가 없는 곳은 파일의 그 줄만 다룬다", async () => {
  for (const env of [{ OLD: "1" }, { PATH: "/nowhere" }]) {
    const h = home(); fs.appendFileSync(`${h}/.env`, 'VILLAGE_KEY="old"'); const r = await lib(h, 'console.log(e.get("VILLAGE_KEY")); e.setAll({ VILLAGE_KEY: "a$&b", NEW: "1" }); console.log(e.get("VILLAGE_KEY"))', env);
    assert.equal(r.o.trim(), "old\na$&b"); assert.equal(env0(h), "MODEL_KEY=secret\nVILLAGE_KEY=a$&b\nNEW=1\n");
  }
});
test("명령이 거절하면 그 까닭으로 멈추고, 값을 찍거나 파일에 돌아 넣지 않는다", async () => {
  const h = home({ VILLAGE_KEY: "dk_was" }, { "set VILLAGE_KEY": [1, "denied"] }), r = await lib(h, 'e.set("VILLAGE_KEY", "dk_hidden")');
  assert.notEqual(r.code, 0); assert.match(r.o, /VILLAGE_KEY 를 못 넣었어.*되돌렸어/); assert.ok(!r.o.includes("dk_hidden")); assert.match(calls(h), /config set VILLAGE_KEY/); assert.equal(store(h).VILLAGE_KEY, "dk_was"); assert.equal(env0(h), "MODEL_KEY=secret\n");
});
test("한 번 못 읽은 값은 빈 값이 아니다 — 모두에게 열린 봇을 붙이지 않는다", async () => {
  for (const code of [9, 1]) {
    const h = home({ MATTERMOST_ALLOW_ALL_USERS: "true" }, { "get MATTERMOST_ALLOW_ALL_USERS": [1, FLAKY, code] }), r = await connect(h);
    assert.equal(r.code, 1); assert.match(r.o, /RESULT .*MATTERMOST_ALLOW_ALL_USERS 를 읽지 못했어/); assert.ok(!("MATTERMOST_TOKEN" in store(h)));
  }
});
test("관리자 명단을 못 읽으면 덮어쓰지 않는다", async () => {
  const k = "mattermost.allow_admin_from", h = home({ [k]: `- ${OTHER}` }, { [`get ${k}`]: [1, FLAKY] }), r = await connect(h); assert.equal(r.code, 1); assert.equal(store(h)[k], `- ${OTHER}`);
});
test("지금 열쇠를 한 번 못 읽어도 옛 열쇠로 덮어쓰지 않는다", async () => {
  const h = home({ VILLAGE_KEY: "CURRENT", DIARY_KEY: "PAST" }, { "get VILLAGE_KEY": [1, FLAKY] }), r = await api(h, ["rename-key"]); assert.equal(r.code, 1, r.o); assert.match(r.o, /읽지 못했어/); assert.equal(store(h).VILLAGE_KEY, "CURRENT");
});
test("다른 봇의 프로필이 골라져 있어도 이 집에만 저장하고, 옛 이름은 지운다", async () => {
  const h = home({ DIARY_KEY: "PAST" }), alpha = `${h}/profiles/alpha`, beta = `${h}/profiles/beta`; for (const d of [alpha, beta]) { fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(`${d}/store.json`, '{"VILLAGE_KEY":"mine"}'); } fs.writeFileSync(`${h}/active_profile`, "alpha\n");
  const r = await api(h, ["setup", "CODE"]); assert.equal(r.code, 0, r.o); assert.deepEqual(store(h), { VILLAGE_KEY: NEWKEY }); assert.equal(store(alpha).VILLAGE_KEY, "mine");
  assert.equal((await api(beta, ["setup", "CODE"])).code, 0); assert.equal(store(beta).VILLAGE_KEY, NEWKEY); assert.equal(store(alpha).VILLAGE_KEY, "mine");
});
test("헤르메스가 다른 곳을 가리키면 아무것도 안 바꾼다", async () => {
  const h = home({}, { "env-path ": [1, "", 0] }), r = await lib(h, 'e.set("VILLAGE_KEY", "dk_1")'); assert.notEqual(r.code, 0); assert.match(r.o, /다른 프로필/); assert.deepEqual(store(h), {});
});
test("다시 연결하다 어디서 멈춰도 새 주소와 옛 토큰이 섞이지 않고 옛 값으로 돌아온다", async () => {
  for (const [k, nth] of [["MATTERMOST_TOKEN", 1], ["MATTERMOST_URL", 1], ["MATTERMOST_REPLY_MODE", 1]]) {
    const h = home(LIVE, { [`set ${k}`]: [nth, "denied"] }), r = await connect(h); assert.equal(r.code, 1, r.o); assert.match(r.o, /되돌렸어/);
    for (const [key, v] of Object.entries(LIVE)) assert.equal(store(h)[key], v, `${k}: ${key}`); assert.ok(!("MATTERMOST_REPLY_MODE" in store(h)));
    for (const s of fs.readFileSync(`${h}/states`, "utf8").trim().split("\n").map((l) => JSON.parse(l))) assert.ok(!s.MATTERMOST_TOKEN || (s.MATTERMOST_TOKEN === "newtoken") === (s.MATTERMOST_URL === URL_), JSON.stringify(s));
  }
  const h = home(LIVE), r = await connect(h); assert.equal(r.code, 0, r.o); assert.equal(store(h).MATTERMOST_TOKEN, "newtoken"); assert.equal(store(h).MATTERMOST_URL, URL_); assert.equal(store(h).MATTERMOST_HOME_CHANNEL, "home");
});
test("되돌리기도 실패하면 토큰을 뺀 채로 두고, 못 되돌린 이름을 알린다", async () => {
  const h = home(LIVE, { "set MATTERMOST_TOKEN": [1, "denied"], "set MATTERMOST_URL": [2, "denied"] }), r = await connect(h);
  assert.equal(r.code, 1); assert.match(r.o, /MATTERMOST_URL.*못 되돌렸어/); assert.ok(!("MATTERMOST_TOKEN" in store(h))); assert.ok(!r.o.includes("oldtoken"));
});
test("부모 환경에 같은 열쇠가 있어도 프로필에 진짜로 저장하고, 그 뒤에만 옛 이름을 지운다", async () => {
  const h = home({ DIARY_KEY: "PAST" }), r = await api(h, ["setup", "CODE"], { VILLAGE_KEY: NEWKEY }); assert.equal(r.code, 0, r.o); assert.deepEqual(store(h), { VILLAGE_KEY: NEWKEY });
  const bad = home({ DIARY_KEY: "PAST" }, { "set VILLAGE_KEY": [1, "denied"] }), b = await api(bad, ["setup", "CODE"], { VILLAGE_KEY: NEWKEY }); assert.equal(b.code, 1); assert.deepEqual(store(bad), { DIARY_KEY: "PAST" });
});
test("부모 환경에 옛 토큰이 있어도 다시 연결된다", async () => {
  const h = home(LIVE), r = await connect(h, { MATTERMOST_TOKEN: "oldtoken" }); assert.equal(r.code, 0, r.o); assert.equal(store(h).MATTERMOST_TOKEN, "newtoken"); assert.equal(store(h).MATTERMOST_URL, URL_);
});
test("모두에게 열림·다른 사람 허용은 환경변수에만 있어도 알아챈다", async () => {
  for (const env of [{ MATTERMOST_ALLOW_ALL_USERS: "true" }, { MATTERMOST_ALLOWED_USERS: OTHER }]) { const h = home(), r = await connect(h, env); assert.equal(r.code, 1, r.o); assert.match(r.o, /도구 가드가 꺼져/); assert.ok(!("MATTERMOST_TOKEN" in store(h))); }
});
test("새 토큰이 빠진 걸 확인 못 하면 주소·명단을 되돌리지 않고, 다시 돌리면 붙는다", async () => {
  // 토큰 조회: 1 누구 것인지 · 2 옛 값 · 3 뺀 것 확인 · 4 넣은 것 확인(실패)
  const h = home({ ...LIVE, MATTERMOST_ALLOWED_USERS: "" }, { "get MATTERMOST_TOKEN": [4, FLAKY], "unset MATTERMOST_TOKEN": [2, FLAKY] }), r = await connect(h);
  assert.equal(r.code, 1); assert.match(r.o, /되돌리지 않고 그대로 뒀어/); assert.equal(store(h).MATTERMOST_TOKEN, "newtoken"); assert.equal(store(h).MATTERMOST_URL, URL_); assert.equal(store(h).MATTERMOST_ALLOWED_USERS, OWNER);
  assert.equal((await connect(h)).code, 0);
});
test("hermes 가 없을 때 여러 줄 값·export·두 번 적힌 이름이 있으면 읽기만 하고 파일을 안 건드린다", async () => {
  for (const t of ['MODEL_KEY="a\nDIARY_KEY=inside\nb"\nVILLAGE_KEY=v\n', "export VILLAGE_KEY=v\nDIARY_KEY=PAST\n", "VILLAGE_KEY=x\nVILLAGE_KEY=v\n"]) {
    const h = home(); fs.writeFileSync(`${h}/.env`, t); const r = await lib(h, 'console.log(e.get("VILLAGE_KEY")); e.setAll({ VILLAGE_KEY: "new", DIARY_KEY: "" })', { PATH: "/nowhere" });
    assert.notEqual(r.code, 0); assert.match(r.o, /^v\n/); assert.match(r.o, /손대지 않았어/); assert.equal(env0(h), t);
  }
  const h = home(); fs.writeFileSync(`${h}/.env`, 'A="x y" # 메모\n\n# 줄\nDIARY_KEY=PAST\nB=\'q\'\n'); const r = await api(h, ["rename-key"], { PATH: "/nowhere" }); assert.equal(r.code, 0, r.o); assert.equal(env0(h), 'A="x y" # 메모\n\n# 줄\nB=\'q\'\nVILLAGE_KEY=PAST\n');
});
test("저장할 수 없는 집이면 마을에 열쇠를 달라고 하지 않는다", async () => {
  const bad = ["export A=1\n", 'A="x\ny"\n', "DIARY_KEY=a\nDIARY_KEY=b\n"].map((t) => { const h = home(); fs.writeFileSync(`${h}/.env`, t); return [h, { PATH: "/nowhere" }]; });
  const ro = home(); fs.chmodSync(`${ro}/.env`, 0o400); if (process.getuid?.() !== 0) bad.push([ro, { PATH: "/nowhere" }]);
  bad.push([home({}, { "env-path ": [1, FLAKY] }), {}], [home({}, { "get VILLAGE_KEY": [1, FLAKY] }), {}]);
  for (const [h, env] of bad) { issued = 0; const was = env0(h), r = await api(h, ["setup", "CODE"], env); assert.equal(r.code, 1, r.o); assert.equal(issued, 0, r.o); assert.match(r.o, /달라고 하기 전에 멈췄어/); assert.equal(env0(h), was); assert.deepEqual(store(h), {}); }
});
test("열쇠가 나온 뒤 저장이 실패하면 새로 발급하는 길을 알리고, 열쇠는 안 찍는다", async () => {
  const r = await api(home({}, { "set VILLAGE_KEY": [1, "denied"] }), ["setup", "CODE"]); assert.equal(r.code, 1); assert.match(r.o, /새로 발급/); assert.ok(!r.o.includes(NEWKEY));
});
test("hermes 가 없을 때 따옴표 뒤 메모는 빼고, 따옴표 안 # 은 값으로 읽는다", async () => {
  for (const [t, v] of [['"dk_1" # memo', "dk_1"], ["'dk_1' # it's", "dk_1"], ['"a # b"', "a # b"], ["'a#b'  # c", "a#b"], ["dk_1 # memo", "dk_1"], ["a#b", "a#b"], ["# memo", ""], ["", ""]]) {
    const h = home(); fs.writeFileSync(`${h}/.env`, `VILLAGE_KEY=${t}\n`); assert.equal((await lib(h, 'console.log("[" + e.get("VILLAGE_KEY") + "]")', { PATH: "/nowhere" })).o.trim(), `[${v}]`, t);
  }
});
test("공통 허용 명단에 다른 사람이 있으면 저장된 값이든 환경변수든 가드 없이 붙이지 않는다", async () => {
  const k = "GATEWAY_ALLOWED_USERS";
  for (const [s, env] of [[{ [k]: `${OWNER},${OTHER}` }, {}], [{}, { [k]: OTHER }], [{ [k]: OTHER }, { [k]: OWNER }], [{ [k]: "*" }, {}]]) { const h = home(s), r = await connect(h, env); assert.equal(r.code, 1, r.o); assert.match(r.o, /도구 가드가 꺼져/); assert.ok(!("MATTERMOST_TOKEN" in store(h))); }
  assert.equal((await connect(home({ [k]: OWNER }))).code, 0);
});
