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

// ── .env 가 링크인 집 ── 여기서는 진짜처럼 .env 파일에 쓰는 가짜 헤르메스를 쓴다. hermes 명령이 있을 때와 없을 때 모두
const BOTH = { "명령 있음": { PATH: `${path.join(path.dirname(fileURLToPath(import.meta.url)), "fake-switch-bin")}:${path.dirname(process.execPath)}:/usr/bin:/bin` }, "명령 없음": { PATH: "/nowhere" } };
const ALPHA = "MODEL_KEY=alpha\nVILLAGE_KEY=dk_alpha\n";
/** 기본 집 하나와 프로필 alpha 하나. 기본 집에는 .env 가 아직 없다 */
const pair = () => { const h = home(), alpha = `${h}/profiles/alpha`; fs.rmSync(`${h}/.env`); fs.mkdirSync(alpha, { recursive: true }); fs.writeFileSync(`${alpha}/.env`, ALPHA); return { h, alpha }; };
const keyOf = (dir) => (/^VILLAGE_KEY=(.*)$/m.exec(env0(dir)) || [])[1];
const isLink = (f) => fs.lstatSync(f).isSymbolicLink();
/** me 의 .env 가 결국 other 파일인 집들 */
const SHARED = {
  "기본 집 → 프로필": ({ h, alpha }) => { fs.symlinkSync("profiles/alpha/.env", `${h}/.env`); return { me: h, other: `${alpha}/.env` }; },
  "프로필 → 기본 집": ({ h, alpha }) => { fs.renameSync(`${alpha}/.env`, `${h}/.env`); fs.symlinkSync("../../.env", `${alpha}/.env`); return { me: alpha, other: `${h}/.env` }; },
  "링크 두 번": ({ h, alpha }) => { fs.symlinkSync("profiles/alpha/.env", `${h}/hop`); fs.symlinkSync("hop", `${h}/.env`); return { me: h, other: `${alpha}/.env` }; },
  "둘 다 같은 바깥 파일": ({ h, alpha }) => { const out = `${h}-shared.env`; fs.renameSync(`${alpha}/.env`, out); fs.symlinkSync(out, `${alpha}/.env`); fs.symlinkSync(out, `${h}/.env`); return { me: h, other: out }; },
  "다른 자리의 기본 헤르메스 집": ({ h }) => { fs.mkdirSync(`${h}/user/.hermes`, { recursive: true }); const other = `${h}/user/.hermes/.env`; fs.writeFileSync(other, ALPHA); fs.symlinkSync(other, `${h}/.env`); return { me: h, other, env: { HOME: `${h}/user` } }; },
};
for (const [mode, path_] of Object.entries(BOTH)) {
  test(`링크가 다른 봇의 .env 면 열쇠를 받기 전에 멈추고, 링크를 지우면 같은 코드로 된다 (${mode})`, async () => {
    for (const [name, make] of Object.entries(SHARED)) {
      const { me, other, env } = make(pair()), more = { ...path_, ...env }, was = fs.readFileSync(other, "utf8"); issued = 0;
      const r = await api(me, ["setup", "CODE"], more); assert.equal(r.code, 1, `${name}: ${r.o}`); assert.equal(issued, 0, name); assert.equal(fs.readFileSync(other, "utf8"), was, name);
      assert.ok(r.o.includes(other), `${name}: 실제 위치를 알린다\n${r.o}`); assert.match(r.o, /다른 헤르메스 봇/); assert.match(r.o, /링크를 지우/); assert.ok(!r.o.includes("dk_alpha"));
      fs.rmSync(`${me}/.env`); const again = await api(me, ["setup", "CODE"], more); assert.equal(again.code, 0, `${name}: ${again.o}`); assert.equal(issued, 1, name); assert.equal(keyOf(me), NEWKEY, name); assert.equal(fs.readFileSync(other, "utf8"), was, name);
    }
  });
  test(`아직 .env 가 없는 다른 프로필을 가리켜도 그 자리에 만들지 않는다 (${mode})`, async () => {
    const { h, alpha } = pair(); fs.rmSync(`${alpha}/.env`); fs.symlinkSync("profiles/alpha/.env", `${h}/.env`); issued = 0;
    const r = await api(h, ["setup", "CODE"], path_); assert.equal(r.code, 1, r.o); assert.equal(issued, 0); assert.ok(!fs.existsSync(`${alpha}/.env`));
  });
  test(`링크 끝에 저장할 수 없으면 열쇠를 받기 전에 멈추고, 고치면 같은 코드로 된다 (${mode})`, async () => {
    const BROKEN = {
      "폴더가 없음": [(h) => fs.symlinkSync("missing/.env", `${h}/.env`), (h) => `${h}/missing`, (h) => fs.mkdirSync(`${h}/missing`)],
      "두 번 거쳐 폴더가 없음": [(h) => { fs.symlinkSync("hop", `${h}/.env`); fs.symlinkSync("missing/.env", `${h}/hop`); }, (h) => `${h}/missing`, (h) => fs.mkdirSync(`${h}/missing`)],
      "서로 도는 링크": [(h) => { fs.symlinkSync("hop", `${h}/.env`); fs.symlinkSync(".env", `${h}/hop`); }, (h) => `${h}/.env`, (h) => fs.rmSync(`${h}/.env`)],
      "파일이 아님": [(h) => fs.symlinkSync("/dev/null", `${h}/.env`), () => "/dev/null", (h) => fs.rmSync(`${h}/.env`)],
    };
    if (process.getuid?.() !== 0) BROKEN["쓸 수 없는 폴더"] = [(h) => { fs.mkdirSync(`${h}/ro`, { mode: 0o500 }); fs.symlinkSync("ro/.env", `${h}/.env`); }, (h) => `${h}/ro`, (h) => fs.chmodSync(`${h}/ro`, 0o700)];
    for (const [name, [make, where, fix]] of Object.entries(BROKEN)) {
      const { h } = pair(); make(h); issued = 0;
      const r = await api(h, ["setup", "CODE"], path_); assert.equal(r.code, 1, `${name}: ${r.o}`); assert.equal(issued, 0, name); assert.ok(r.o.includes(where(h)), `${name}: ${r.o}`); assert.match(r.o, /달라고 하기 전에 멈췄어/);
      fix(h); const again = await api(h, ["setup", "CODE"], path_); assert.equal(again.code, 0, `${name}: ${again.o}`); assert.equal(keyOf(h), NEWKEY, name);
    }
  });
  test(`이 봇만 쓰는 파일이면 링크여도, 다른 집이 이 파일을 가리켜도 그대로 저장한다 (${mode})`, async () => {
    const FINE = {
      "같은 프로필 안": ({ h }) => { fs.mkdirSync(`${h}/secrets`); fs.writeFileSync(`${h}/secrets/.env`, "A=1\n"); fs.symlinkSync("secrets/.env", `${h}/.env`); return h; },
      "프로필 폴더 밖": ({ h }) => { fs.writeFileSync(`${h}-own.env`, "A=1\n"); fs.symlinkSync(`${h}-own.env`, `${h}/.env`); return h; },
      "프로필 폴더 밖, 파일은 아직 없음": ({ h }) => { fs.symlinkSync(`${h}-own.env`, `${h}/.env`); return h; },
      "프로필의 전용 파일이 기본 집 폴더 안": ({ h, alpha }) => { fs.mkdirSync(`${h}/secrets`); fs.renameSync(`${alpha}/.env`, `${h}/secrets/alpha.env`); fs.symlinkSync("../../secrets/alpha.env", `${alpha}/.env`); return alpha; },
      "집 폴더가 링크": ({ h }) => { fs.writeFileSync(`${h}/.env`, "A=1\n"); fs.symlinkSync(h, `${h}-via`); return `${h}-via`; },
      "프로필 폴더가 링크": ({ h, alpha }) => { fs.renameSync(alpha, `${h}-alpha`); fs.symlinkSync(`${h}-alpha`, alpha); return alpha; },
      "일반 파일을 다른 집이 가리킴": ({ h, alpha }) => { fs.symlinkSync("profiles/alpha/.env", `${h}/.env`); return alpha; },
    };
    for (const [name, make] of Object.entries(FINE)) {
      const me = make(pair()), link = isLink(`${me}/.env`); issued = 0;
      const r = await api(me, ["setup", "CODE"], path_); assert.equal(r.code, 0, `${name}: ${r.o}`); assert.equal(issued, 1, name); assert.equal(keyOf(me), NEWKEY, name); assert.equal(isLink(`${me}/.env`), link, name);
    }
  });
  test(`열쇠 이름 바꾸기와 주소 바꾸기도 다른 봇의 .env 를 안 건드린다 (${mode})`, async () => {
    const { h, alpha } = pair(), text = `DIARY_KEY=dk_alpha\nMATTERMOST_URL=${URL_}/old\n`; fs.writeFileSync(`${alpha}/.env`, text); fs.symlinkSync("profiles/alpha/.env", `${h}/.env`);
    const r = await api(h, ["rename-key"], path_); assert.equal(r.code, 1, r.o); assert.match(r.o, /다른 헤르메스 봇/); assert.equal(env0(alpha), text);
    const mine = `NODAK_MM_URL=${URL_}/old\nNODAK_MM_TOKEN=tok`; fs.writeFileSync(`${h}/bot`, mine);
    const m = await node(h, [path.join(ROOT, "scripts/mm/move.mjs"), "--env", `${h}/bot`, "--url", URL_, "--hermes"], path_); assert.equal(m.code, 1, m.o); assert.match(m.o, /다른 헤르메스 봇/); assert.equal(env0(alpha), text); assert.equal(fs.readFileSync(`${h}/bot`, "utf8"), mine);
  });
  const moved = async (h, env = path_) => { // 봇의 .env 는 헤르메스 집 밖 제 폴더에 둔다
    const dir = `${h}-bot`, was = `NODAK_MM_URL=${URL_}/old\nNODAK_MM_TOKEN=tok`, bot = `${dir}/.env`; fs.mkdirSync(dir, { recursive: true }); if (!fs.existsSync(bot)) fs.writeFileSync(bot, was);
    const r = await node(h, [path.join(ROOT, "scripts/mm/move.mjs"), "--env", bot, "--url", URL_, "--hermes"], env);
    return { ...r, was, now: fs.readFileSync(bot, "utf8"), copies: fs.readdirSync(dir).filter((f) => f !== ".env").map((f) => fs.readFileSync(`${dir}/${f}`, "utf8")), dir };
  };
  const OLD = `MATTERMOST_URL=${URL_}/old\n`;
  test(`주소 바꾸기가 헤르메스에서 멈추면 봇의 .env 도 그대로고 백업도 안 남긴다 (${mode})`, async () => {
    const STOPS = { "링크가 가리키는 폴더가 없음": (h) => fs.symlinkSync("missing/.env", `${h}/.env`), "링크가 가리키는 파일이 아직 없음": (h) => fs.symlinkSync(`${h}-own.env`, `${h}/.env`), ".env 가 없음": () => {} };
    for (const [name, make] of Object.entries(STOPS)) {
      const { h } = pair(); make(h); const r = await moved(h); assert.equal(r.code, 1, `${name}: ${r.o}`); assert.equal(r.now, r.was, name); assert.deepEqual(r.copies, [], name); assert.ok(!fs.existsSync(`${h}/.env`), name); assert.match(r.o, /RESULT .*아무것도 안 바꿨어/);
    }
  });
  test(`봇의 .env 를 못 고치면 헤르메스 주소도 되돌린다 (${mode})`, { skip: process.getuid?.() === 0 }, async () => {
    const { h } = pair(); fs.writeFileSync(`${h}/.env`, OLD); fs.mkdirSync(`${h}-bot`); fs.writeFileSync(`${h}-bot/.env`, `NODAK_MM_URL=${URL_}/old\nNODAK_MM_TOKEN=tok`, { mode: 0o400 });
    const r = await moved(h); assert.equal(r.code, 1, r.o); assert.equal(r.now, r.was); assert.deepEqual(r.copies, []); assert.equal(env0(h), OLD); assert.match(r.o, /RESULT .*헤르메스 주소는 바꾸기 전 그대로/);
  });
  test(`일반 파일과 이 봇만 쓰는 링크는 전처럼 주소가 바뀐다 (${mode})`, async () => {
    for (const link of [false, true]) {
      const { h } = pair(), file = link ? `${h}-own.env` : `${h}/.env`; fs.writeFileSync(file, OLD); if (link) fs.symlinkSync(file, `${h}/.env`);
      const r = await moved(h); assert.equal(r.code, 0, r.o); assert.equal(r.now, `NODAK_MM_URL=${URL_}\nNODAK_MM_TOKEN=tok`); assert.deepEqual(r.copies, [r.was]); assert.equal(env0(h), `MATTERMOST_URL=${URL_}\n`); assert.equal(isLink(`${h}/.env`), link);
    }
  });
}
test("헤르메스가 새 주소를 거절하면 봇의 .env 도 그대로고 백업도 안 남긴다", async () => {
  const old = `${URL_}/old`, h = home({ MATTERMOST_URL: old }, { "set MATTERMOST_URL": [1, "denied"] }), was = `NODAK_MM_URL=${old}\nNODAK_MM_TOKEN=tok`; fs.mkdirSync(`${h}-bot`); fs.writeFileSync(`${h}-bot/.env`, was);
  const r = await node(h, [path.join(ROOT, "scripts/mm/move.mjs"), "--env", `${h}-bot/.env`, "--url", URL_, "--hermes"]); assert.equal(r.code, 1, r.o); assert.match(r.o, /MATTERMOST_URL 를 못 넣었어/); assert.equal(fs.readFileSync(`${h}-bot/.env`, "utf8"), was); assert.deepEqual(fs.readdirSync(`${h}-bot`), [".env"]); assert.equal(store(h).MATTERMOST_URL, old);
});
// ── 주소 바꾸기 도중 쓰기가 끊길 때 ── 디스크를 채우지 않고, 정한 파일에 쓰는 처음 몇 번만 앞 절반을 쓰고 ENOSPC 를 낸다
fs.writeFileSync(`${T}/cut.mjs`, `import fs from "node:fs"; import { syncBuiltinESMExports } from "node:module";
const { writes = {}, copies = [], kill } = JSON.parse(process.env.CUT || "{}"), write = fs.writeFileSync, copy = fs.copyFileSync;
const cut = (p, d, o) => { const b = Buffer.from(d); write(p, b.subarray(0, b.length >> 1), o); if (kill) process.kill(process.pid, "SIGKILL"); throw Object.assign(new Error("ENOSPC: no space left on device"), { code: "ENOSPC" }); };
fs.writeFileSync = (p, d, o) => (writes[p]-- > 0 ? cut(p, d, o) : write(p, d, o));
fs.copyFileSync = (a, b, m) => (copies.includes(a) ? cut(b, fs.readFileSync(a), { mode: fs.statSync(a).mode }) : copy(a, b, m));
syncBuiltinESMExports();`);
const OLDURL = `${URL_}/old`, BOT = `# 봇\nNODAK_MM_URL=${OLDURL}\nNODAK_MM_TOKEN=tok\nVILLAGE_KEY=dk_bot\nLAST=끝`, HENV = `MODEL_KEY=secret\nMATTERMOST_URL=${OLDURL}\nLAST=끝\n`;
/** 봇의 .env 는 다른 폴더의 파일을 가리키는 링크(0600). cut(bot, hermes) 가 끊을 자리를 정한다 */
const broken = async (h, cut, env = {}) => {
  const dir = `${h}-bot`, bot = `${dir}/.env`, end = `${h}-real/bot.env`;
  if (!fs.existsSync(dir)) { fs.mkdirSync(dir); fs.mkdirSync(`${h}-real`); fs.writeFileSync(end, BOT, { mode: 0o600 }); fs.symlinkSync(end, bot); }
  const r = await node(h, ["--import", pathToFileURL(`${T}/cut.mjs`).href, path.join(ROOT, "scripts/mm/move.mjs"), "--env", bot, "--url", URL_, "--hermes"], { CUT: JSON.stringify(cut(bot, `${h}/.env`)), ...env });
  assert.ok(isLink(bot)); assert.equal(fs.statSync(end).mode & 0o777, 0o600); assert.deepEqual(fs.readdirSync(`${h}-real`), ["bot.env"]); assert.ok(!r.o.includes("dk_bot") && !r.o.includes("secret"));
  const left = fs.readdirSync(dir).filter((f) => f !== ".env").map((f) => `${dir}/${f}`);
  for (const f of left) assert.equal(fs.statSync(f).mode & 0o777, 0o600);
  return { ...r, bot, left, now: fs.readFileSync(bot, "utf8"), result: JSON.parse((/^RESULT (.*)$/m.exec(r.o) || [])[1] || "null") };
};
const intact = (r) => { assert.equal(r.code, 1, r.o); assert.equal(r.now, BOT); assert.deepEqual(r.left, []); assert.equal(r.result.envBackup, undefined); };
/** 되돌리지 못했으면 원래 내용이 백업에 온전히 있고, 그 위치를 알린다 */
const rescued = (r) => { assert.equal(r.code, 1, r.o); assert.notEqual(r.now, BOT); assert.equal(r.left.length, 1, "백업이 남아야 한다"); assert.equal(fs.readFileSync(r.left[0], "utf8"), BOT); assert.equal(r.result.envBackup, r.left[0]); assert.ok(r.result.error.includes(r.left[0])); };
for (const [mode, path_] of Object.entries(BOTH)) {
  test(`봇의 .env 를 쓰다 끊기면 원래 내용으로 되돌리고, 못 되돌리면 백업을 남긴다 (${mode})`, async () => {
    for (const [times, check] of [[1, intact], [2, rescued]]) {
      const h = home(); fs.writeFileSync(`${h}/.env`, HENV); const r = await broken(h, (bot) => ({ writes: { [bot]: times } }), path_);
      check(r); assert.equal(env0(h), HENV); assert.match(r.result.error, /헤르메스 주소는 바꾸기 전 그대로/); assert.ok(r.result.error.includes(OLDURL));
    }
  });
  test(`백업을 만들다 끊기면 아무것도 안 바꾸고 조각도 안 남긴다 (${mode})`, async () => {
    const h = home(); fs.writeFileSync(`${h}/.env`, HENV); const r = await broken(h, (bot) => ({ copies: [bot] }), path_); intact(r); assert.equal(env0(h), HENV); assert.match(r.result.error, /아무것도 안 바꿨어/);
  });
}
test("헤르메스 주소까지 못 되돌려도 봇의 .env 내용은 남고, 지금 주소를 사실대로 말한다", async () => {
  for (const [times, check] of [[1, intact], [2, rescued]]) {
    const h = home({ MATTERMOST_URL: OLDURL }, { "set MATTERMOST_URL": [2, "denied"] }), r = await broken(h, (bot) => ({ writes: { [bot]: times } }));
    check(r); assert.equal(store(h).MATTERMOST_URL, URL_); assert.ok(r.result.error.includes(`헤르메스 주소는 새 주소(${URL_})로 남았어`), r.result.error); assert.ok(!/되돌렸어/.test(r.result.error), r.result.error);
  }
});
test("헤르메스에 넣은 뒤 확인에서 실패하면 정말 되돌려졌는지 다시 읽어서 말한다", async () => {
  // 주소 조회: 1 사전 확인 · 2 바꾸기 전 값 · 3 묶음의 옛 값 · 4 넣은 것 확인(실패). 넣기: 1 새 주소 · 2 되돌리기
  for (const [more, now, says] of [[{}, OLDURL, `헤르메스 주소는 바꾸기 전 그대로(${OLDURL})`], [{ "set MATTERMOST_URL": [2, "denied"] }, URL_, `헤르메스 주소는 새 주소(${URL_})로 남았어`]]) {
    const h = home({ MATTERMOST_URL: OLDURL }, { "get MATTERMOST_URL": [4, FLAKY], ...more }), r = await broken(h, () => ({}));
    intact(r); assert.equal(store(h).MATTERMOST_URL, now); assert.ok(r.result.error.includes(says), r.result.error);
  }
});
test("hermes 가 없을 때 헤르메스 .env 를 쓰다 끊겨도 그 안의 다른 열쇠를 잃지 않는다", async () => {
  for (const times of [1, 2]) {
    const h = home(); fs.writeFileSync(`${h}/.env`, HENV); fs.chmodSync(`${h}/.env`, 0o600); const was = fs.readdirSync(h), r = await broken(h, (_, hermes) => ({ writes: { [hermes]: times } }), { PATH: "/nowhere" }); intact(r);
    const left = fs.readdirSync(h).filter((f) => !was.includes(f)).map((f) => `${h}/${f}`);
    if (times === 1) { assert.equal(env0(h), HENV); assert.deepEqual(left, []); }
    else { assert.equal(left.length, 1); assert.equal(fs.readFileSync(left[0], "utf8"), HENV); assert.equal(fs.statSync(left[0]).mode & 0o777, 0o600); assert.ok(r.result.error.includes(left[0]), r.result.error); }
  }
});
test("봇의 .env 를 쓰다 프로그램이 죽어도 백업이 남고, 다시 돌리면 그 위치를 알린다", async () => {
  const h = home({ MATTERMOST_URL: OLDURL }), r = await broken(h, (bot) => ({ writes: { [bot]: 1 }, kill: true }));
  assert.notEqual(r.code, 0); assert.equal(r.left.length, 1); assert.equal(fs.readFileSync(r.left[0], "utf8"), BOT);
  const again = await broken(h, () => ({})); assert.equal(again.code, 1); assert.ok(again.result.error.includes(r.left[0]), again.o);
  fs.copyFileSync(r.left[0], r.bot); assert.equal((await broken(h, () => ({}))).code, 0); assert.equal(store(h).MATTERMOST_URL, URL_);
});
// 오픈클로 쪽: 설정이 된 뒤에만 봇의 .env 를 고친다. how = 가짜 오픈클로가 멈추는 자리
const ocMove = async (how, { accounts = { village: { baseUrl: OLDURL }, work: { baseUrl: "https://work.example" } }, cut = 0, prep = () => {} } = {}) => {
  const h = home(), dir = `${h}-bot`, cfg = `${h}/openclaw.json`, before = JSON.stringify(accounts), own = `${h}-own.env`; fs.mkdirSync(dir); fs.mkdirSync(`${h}/bin`); fs.writeFileSync(cfg, before); fs.writeFileSync(own, BOT, { mode: 0o600 }); fs.symlinkSync(own, `${dir}/.env`);
  fs.writeFileSync(`${h}/bin/openclaw`, `#!${process.execPath}
const fs = require("fs"), a = process.argv.slice(2).join(" "), f = ${JSON.stringify(cfg)}, how = ${JSON.stringify(how)}, all = JSON.parse(fs.readFileSync(f)), no = () => { console.error("invalid"); process.exit(1); };
if (a === "config file") how === "nofile" ? no() : console.log(f);
else if (a.startsWith("config get")) how === "noread" ? no() : console.log(JSON.stringify(all));
else if (a.startsWith("config patch")) { const p = JSON.parse(fs.readFileSync(0)).channels.mattermost.accounts; if (a.includes("--dry-run")) { if (how === "dry") no(); } else { for (const k in p) Object.assign(all[k], p[k]); fs.writeFileSync(f, JSON.stringify(all)); if (how === "patch") no(); } }
else console.log("Mattermost village connected");`, { mode: 0o755 });
  fs.writeFileSync(`${T}/now.mjs`, "const t = globalThis.setTimeout; globalThis.setTimeout = (f, ms, ...a) => t(f, ms === 15000 ? 0 : ms, ...a);"); const undo = prep(own);
  const r = await node(h, ["--import", pathToFileURL(`${T}/now.mjs`).href, "--import", pathToFileURL(`${T}/cut.mjs`).href, path.join(ROOT, "scripts/mm/move.mjs"), "--env", `${dir}/.env`, "--url", URL_], { PATH: `${h}/bin:/usr/bin:/bin`, CUT: JSON.stringify({ writes: { [`${dir}/.env`]: cut } }) }); undo?.();
  assert.ok(isLink(`${dir}/.env`)); assert.equal(fs.statSync(own).mode & 0o777, 0o600); assert.ok(!r.o.includes("dk_bot"));
  return { ...r, before, cfg: fs.readFileSync(cfg, "utf8"), now: fs.readFileSync(own, "utf8"), left: fs.readdirSync(dir).filter((f) => f !== ".env").map((f) => `${dir}/${f}`), result: JSON.parse((/^RESULT (.*)$/m.exec(r.o) || [])[1] || "null") };
};
test("오픈클로 봇의 주소 바꾸기가 되면 두 주소가 바뀌고 백업이 남는다", async () => {
  const r = await ocMove("ok"); assert.equal(r.code, 0, r.o); assert.equal(r.now, BOT.replace(OLDURL, URL_)); assert.equal(r.cfg, r.before.replace(OLDURL, URL_));
  assert.equal(fs.readFileSync(r.result.envBackup, "utf8"), BOT); assert.equal(fs.statSync(r.result.envBackup).mode & 0o777, 0o600);
});
for (const [how, opts] of [["patch"], ["dry"], ["nofile"], ["noread"], ["계정 없음", { accounts: { work: { baseUrl: "https://work.example" } } }], ["봇의 .env 를 쓰다 끊김", { cut: 1 }],
  ...(process.getuid?.() === 0 ? [] : [["봇의 .env 가 읽기만 됨", { prep: (f) => { fs.chmodSync(f, 0o400); return () => fs.chmodSync(f, 0o600); } }]])])
  test(`오픈클로 봇의 주소 바꾸기가 실패하면 봇의 .env 와 오픈클로 설정이 모두 그대로다: ${how}`, async () => { const r = await ocMove(how, opts); intact(r); assert.equal(r.cfg, r.before); });
test("오픈클로 봇의 .env 를 쓰다 끊기고 되돌리지도 못하면 백업 위치를 알린다", async () => { const r = await ocMove("ok", { cut: 2 }); rescued(r); assert.equal(r.cfg, r.before); });

test("매터모스트 연결도 링크가 다른 봇의 .env 면 설정을 하나도 안 바꾼다", async () => {
  const { h, alpha } = pair(); fs.symlinkSync("profiles/alpha/.env", `${h}/.env`);
  const r = await connect(h, BOTH["명령 있음"]); assert.equal(r.code, 1, r.o); assert.match(r.o, /다른 헤르메스 봇/); assert.equal(env0(alpha), ALPHA); assert.ok(!fs.existsSync(`${h}/config.json`)); assert.ok(!r.o.includes("newtoken"));
  fs.rmSync(`${h}/.env`); assert.equal((await connect(h, BOTH["명령 있음"])).code, 0); assert.match(env0(h), /^MATTERMOST_TOKEN=newtoken$/m); assert.equal(env0(alpha), ALPHA);
});
// ── config.yaml 이 링크인 집 ── 관리자 명단을 넣을 때만 그 파일을 고친다
const CONF = '{"model":"alpha"}';
const SAMECONF = {
  "프로필의 config.yaml": ({ h, alpha }) => { fs.writeFileSync(`${alpha}/config.yaml`, CONF); fs.symlinkSync("profiles/alpha/config.yaml", `${h}/config.yaml`); return `${alpha}/config.yaml`; },
  "링크 두 번": ({ h, alpha }) => { fs.writeFileSync(`${alpha}/config.yaml`, CONF); fs.symlinkSync("profiles/alpha/config.yaml", `${h}/hop`); fs.symlinkSync("hop", `${h}/config.yaml`); return `${alpha}/config.yaml`; },
  "둘 다 같은 바깥 파일": ({ h, alpha }) => { const out = `${h}-shared.yaml`; fs.writeFileSync(out, CONF); for (const d of [h, alpha]) fs.symlinkSync(out, `${d}/config.yaml`); return out; },
};
for (const [name, make] of Object.entries(SAMECONF)) test(`config.yaml 이 다른 봇의 것이면 관리자 명단을 안 넣고 멈춘다: ${name}`, async () => {
  const p = pair(), other = make(p); fs.writeFileSync(`${p.h}/.env`, "MODEL_KEY=secret\n");
  const r = await connect(p.h, BOTH["명령 있음"]); assert.equal(r.code, 1, r.o); assert.equal(fs.readFileSync(other, "utf8"), CONF); assert.equal(env0(p.h), "MODEL_KEY=secret\n"); assert.ok(r.o.includes(other), r.o); assert.match(r.o, /RESULT .*링크/); assert.ok(!r.o.includes("newtoken"));
  fs.rmSync(`${p.h}/config.yaml`); fs.writeFileSync(`${p.h}/config.yaml`, CONF); const again = await connect(p.h, BOTH["명령 있음"]); assert.equal(again.code, 0, again.o); assert.equal(fs.readFileSync(other, "utf8"), CONF); assert.ok(fs.readFileSync(`${p.h}/config.yaml`, "utf8").includes(OWNER));
});
test("config.yaml 을 고칠 일이 없거나 이 봇만 쓰는 파일이면 링크여도 전처럼 연결한다", async () => {
  const both = JSON.stringify({ "mattermost.allow_admin_from": [OWNER], "mattermost.group_allow_admin_from": [OWNER] }), shared = pair(); fs.writeFileSync(`${shared.alpha}/config.yaml`, both); fs.symlinkSync("profiles/alpha/config.yaml", `${shared.h}/config.yaml`);
  const r = await connect(shared.h, BOTH["명령 있음"]); assert.equal(r.code, 0, r.o); assert.equal(fs.readFileSync(`${shared.alpha}/config.yaml`, "utf8"), both);
  for (const own of [({ h }) => `${h}-own.yaml`, ({ h }) => `${h}/own.yaml`]) { const p = pair(), f = own(p); fs.writeFileSync(f, CONF); fs.symlinkSync(f, `${p.h}/config.yaml`); const o = await connect(p.h, BOTH["명령 있음"]); assert.equal(o.code, 0, o.o); assert.ok(fs.readFileSync(f, "utf8").includes(OWNER)); assert.ok(isLink(`${p.h}/config.yaml`)); }
});
