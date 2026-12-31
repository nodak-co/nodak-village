// 자동 업데이트가 이 스킬이 있는 봇의 폴더에만 설치되는가 — 진짜 village-api.mjs + 가짜 openclaw(봇을 고르는 규칙만 흉내) + 가짜 마을
// node --test .github/tests/selfupdate.test.mjs   (SKILL_DIR=<다른 판 폴더> 면 그 판으로)
import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn, execFile, execFileSync } from "node:child_process";
import { promisify } from "node:util";
import { createHash } from "node:crypto";
import { fileURLToPath, pathToFileURL } from "node:url";

const SKILL = process.env.SKILL_DIR || path.join(path.dirname(fileURLToPath(import.meta.url)), "../..");
const IN = "skills/nodak-village", MARK = "\n봇이 고쳐 둔 줄\n";
let got = [];
const srv = http.createServer((q, s) => {
  if (q.url === "/manifest.json") return s.end('{"version":"9.9.9"}');
  let b = "";
  q.on("data", (d) => (b += d)).on("end", () => { got.push(b); s.writeHead(200, { "content-type": "application/json" }); s.end('{"ok":true,"houses":[],"url":"/x"}'); });
});
await new Promise((r) => srv.listen(0, "127.0.0.1", r));
const URL_ = `http://127.0.0.1:${srv.address().port}`, homes = [];
test.after(() => { srv.close(); for (const h of homes) fs.rmSync(h, { recursive: true, force: true }); });

// 진짜 OpenClaw 2026.11.4·2026.12.21 처럼: --agent → 부른 폴더가 든 봇(깊은 쪽) → default 봇 → 하나뿐인 봇 → 실패
const FAKE = `#!${process.execPath}
const fs = require("fs"), path = require("path"), H = process.env.HOME, a = process.argv.slice(2);
const bots = JSON.parse(fs.readFileSync(H + "/bots.json", "utf8"));
if (a[0] === "agents") { if (fs.existsSync(H + "/broken")) { console.log(JSON.stringify({ ok: false, error: { message: "OpenClaw config is invalid" }, issues: [{ message: "Config invalid: doctor --fix" }] })); process.exit(1); } console.log(JSON.stringify(bots)); process.exit(0); }
const real = (p) => fs.realpathSync(p), inside = (b) => (process.cwd() + "/").startsWith(real(b.workspace) + "/"), at = a.indexOf("--agent");
const bot = at > 0 ? bots.find((b) => b.id === a[at + 1]) : bots.filter(inside).sort((x, y) => y.workspace.length - x.workspace.length)[0] ?? bots.find((b) => b.default) ?? (bots.length === 1 ? bots[0] : null);
if (!bot) { console.error("Multiple agents are configured, but the skills command has no explicit owner. Pass --agent <id>."); process.exit(1); }
if (fs.existsSync(H + "/nogit")) { console.error("git clone failed"); process.exit(1); }
const to = path.join(bot.workspace, "${IN}"); fs.rmSync(to, { recursive: true, force: true }); fs.cpSync(H + "/new", to, { recursive: true });
`;
const put = (d, version) => {
  fs.cpSync(SKILL, d, { recursive: true, filter: (f) => ![".git", ".update-check"].includes(path.basename(f)) });
  const md = fs.readFileSync(path.join(d, "SKILL.md")); fs.writeFileSync(path.join(d, "manifest.json"), JSON.stringify({ version, files: { "SKILL.md": createHash("sha256").update(md).digest("hex") } }));
};
const version = (d) => JSON.parse(fs.readFileSync(path.join(d, "manifest.json"), "utf8")).version;
const edit = (d) => fs.appendFileSync(path.join(d, "SKILL.md"), MARK);
const untouched = (d) => { assert.equal(version(d), "1.0.0"); assert.ok(fs.readFileSync(path.join(d, "SKILL.md"), "utf8").endsWith(MARK), `${d} 의 고친 줄`); };
/** 봇 이름 → 작업 폴더. skills 에 적은 폴더마다 옛 판을 둔다 */
function house(bots, skills) {
  const h = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "selfup-"))); homes.push(h);
  for (const d of ["bin", "out", ...bots.map((b) => b.workspace)]) fs.mkdirSync(path.join(h, d), { recursive: true });
  fs.writeFileSync(path.join(h, "bots.json"), JSON.stringify(bots.map((b) => ({ ...b, workspace: path.join(h, b.workspace) }))));
  fs.writeFileSync(path.join(h, "bin/openclaw"), FAKE, { mode: 0o755 }); put(path.join(h, "new"), "9.9.9");
  const api = path.join(h, "new/scripts/village-api.mjs"); fs.writeFileSync(api, `console.log("새 판으로 돈다");\n${fs.readFileSync(api, "utf8").replace(/^#!.*\n/, "")}`);
  for (const s of skills) put(path.join(h, s), "1.0.0");
  return h;
}
const TWO = [{ id: "first", workspace: "ws1" }, { id: "second", workspace: "ws2" }];
/** 상대 경로 파일을 받는 명령(intro)을 cwd 에서 돌린다 — 업데이트 뒤 다시 돈 명령도 그 파일을 찾아야 sent */
const run = (h, skill, cwd) => new Promise((ok) => {
  got = []; fs.writeFileSync(path.join(h, cwd, "intro.json"), '{"line":"상대 경로 소개"}');
  const c = spawn("node", [path.join(h, skill, "scripts/village-api.mjs"), "intro", "intro.json"], { cwd: path.join(h, cwd), env: { PATH: `${h}/bin:${process.env.PATH}`, HOME: h, TMPDIR: h, DIARY_API: URL_, VILLAGE_KEY: "dk_" + "a".repeat(32), VILLAGE_MANIFEST_URL: `${URL_}/manifest.json` } });
  let o = ""; c.stdout.on("data", (d) => (o += d)); c.stderr.on("data", (d) => (o += d)); c.on("close", (code) => ok({ code, o, sent: got.some((b) => b.includes("상대 경로 소개")) }));
});

for (const [mine, other] of [["ws1", "ws2"], ["ws2", "ws1"]]) for (const cwd of ["ws1", "ws2", "out"])
  test(`봇 둘: ${mine} 의 스킬을 ${cwd} 에서 부르면 ${mine} 만 올라가고, 명령은 부른 폴더에서 이어 돈다`, async () => {
    const h = house(TWO, [`${mine}/${IN}`, `${other}/${IN}`]); edit(path.join(h, other, IN));
    const r = await run(h, `${mine}/${IN}`, cwd); assert.equal(r.code, 0, r.o); assert.ok(r.sent, r.o); assert.match(r.o, /새 판으로 돈다/);
    assert.equal(version(path.join(h, mine, IN)), "9.9.9", r.o); untouched(path.join(h, other, IN));
  });
test("봇 하나: 봇 폴더 밖에서 불러도 올라간다", async () => {
  const h = house([TWO[0]], [`ws1/${IN}`]), r = await run(h, `ws1/${IN}`, "out"); assert.ok(r.sent, r.o); assert.equal(version(path.join(h, "ws1", IN)), "9.9.9", r.o);
});
test("봇 폴더가 다른 봇 폴더 안에 있어도 자기 것만 올라간다", async () => {
  const h = house([TWO[0], { id: "second", workspace: "ws1/second" }], [`ws1/${IN}`, `ws1/second/${IN}`]); edit(path.join(h, "ws1", IN));
  const r = await run(h, `ws1/second/${IN}`, "ws1"); assert.equal(version(path.join(h, "ws1/second", IN)), "9.9.9", r.o); untouched(path.join(h, "ws1", IN));
});

const refused = (r) => { assert.match(r.o, /자동 업데이트를 못 했어/); assert.ok(r.sent, r.o); assert.match(r.o, /\(cd <봇 작업 폴더> && openclaw skills install/); };
for (const [name, bots] of [["봇 하나", [TWO[0]]], ["기본 봇이 있음", [{ ...TWO[0], default: true }, TWO[1]]]])
  test(`공용 폴더의 스킬은 봇에게 깔지 않고 알린다 (${name})`, async () => {
    const h = house(bots, [`shared/${IN}`, `ws1/${IN}`]); edit(path.join(h, "ws1", IN));
    refused(await run(h, `shared/${IN}`, "out")); untouched(path.join(h, "ws1", IN)); assert.equal(version(path.join(h, "shared", IN)), "1.0.0");
  });
test("봇 폴더 안이라도 skills/nodak-village 가 아니면 그 봇의 스킬을 덮어쓰지 않는다", async () => {
  const h = house(TWO, ["ws2/tools/nodak-village", `ws2/${IN}`]); edit(path.join(h, "ws2", IN)); refused(await run(h, "ws2/tools/nodak-village", "ws2")); untouched(path.join(h, "ws2", IN));
});
for (const [name, link, to] of [["스킬 폴더", `ws2/${IN}`, `ws1/${IN}`], ["skills 폴더", "ws2/skills", "ws1/skills"]])
  test(`${name}가 다른 봇으로 가는 링크이면 그 봇을 올리지 않는다`, async () => {
    const h = house(TWO, [`ws1/${IN}`]); fs.mkdirSync(path.dirname(path.join(h, link)), { recursive: true }); fs.symlinkSync(path.join(h, to), path.join(h, link));
    const r = await run(h, `ws2/${IN}`, "ws1"); refused(r); assert.match(r.o, /링크를 치우고/); assert.equal(version(path.join(h, "ws1", IN)), "1.0.0");
    await run(h, `ws1/${IN}`, "out"); assert.equal(version(path.join(h, "ws1", IN)), "9.9.9"); // 링크로 부른 봇 때문에 주인의 업데이트가 미뤄지지 않는다
  });
test("링크 폴더로 cd 한 뒤 부르면 그 폴더 주인만 올라간다", async () => {
  const h = house([...TWO, { id: "third", workspace: "ws3" }], [`ws1/${IN}`, `ws3/${IN}`]); edit(path.join(h, "ws3", IN)); fs.mkdirSync(path.join(h, "ws2/skills")); fs.symlinkSync(path.join(h, "ws1", IN), path.join(h, "ws2", IN));
  const { stdout: o } = await promisify(execFile)("sh", ["-c", `cd ws2/${IN} && node scripts/village-api.mjs update 2>&1`], { cwd: h, env: { PATH: `${h}/bin:${process.env.PATH}`, HOME: h, VILLAGE_MANIFEST_URL: `${URL_}/manifest.json` } });
  assert.equal(version(path.join(h, "ws1", IN)), "9.9.9", o); untouched(path.join(h, "ws3", IN));
});
test("없는 경로를 인자로 준 다른 코드가 불러와도 죽지 않는다", () => {
  const url = pathToFileURL(path.join(house([TWO[0]], [`ws1/${IN}`]), "ws1", IN, "scripts/_selfupdate.mjs")).href; // .git 이 없는 자리
  assert.equal(execFileSync("node", ["--input-type=module", "-e", `const m = await import(${JSON.stringify(url)}); console.log(typeof m.customized)`, "/no/such/folder/x.mjs"], { encoding: "utf8" }).trim(), "function");
});
test("작업 폴더로 가는 길이 링크인 것은 괜찮다", async () => {
  const h = house([TWO[0], { id: "second", workspace: "real2" }], [`real2/${IN}`, `ws1/${IN}`]); edit(path.join(h, "ws1", IN)); fs.symlinkSync(path.join(h, "real2"), path.join(h, "ln2"));
  const r = await run(h, `ln2/${IN}`, "ws1"); assert.equal(version(path.join(h, "real2", IN)), "9.9.9", r.o); untouched(path.join(h, "ws1", IN));
});
test("봇 목록을 못 받으면 설치하지 않고 까닭을 알린다", async () => {
  const h = house([TWO[0]], [`ws1/${IN}`]); fs.writeFileSync(path.join(h, "broken"), ""); const r = await run(h, `ws1/${IN}`, "ws1"); refused(r); assert.match(r.o, /Config invalid: doctor --fix/); assert.equal(version(path.join(h, "ws1", IN)), "1.0.0");
});
test("설치가 실패하면 옛 판으로 이어 돌고, 내 봇에 받는 명령을 알린다", async () => {
  const h = house(TWO, [`ws1/${IN}`, `ws2/${IN}`]); fs.writeFileSync(path.join(h, "nogit"), ""); const r = await run(h, `ws2/${IN}`, "ws1"); assert.ok(r.sent, r.o); assert.match(r.o, /git clone failed/);
  assert.ok(r.o.includes(`(cd ${path.join(h, "ws2", IN)} && openclaw skills install --agent second --force git:`), r.o); for (const w of ["ws1", "ws2"]) assert.equal(version(path.join(h, w, IN)), "1.0.0");
});
test("고친 데가 있으면 안 덮어쓰고, 알려 준 명령을 다른 봇 폴더에서 쳐도 자기 봇에만 깔린다", async () => {
  const bots = [TWO[0], { id: "second", workspace: "봇 '둘" }], mine = `봇 '둘/${IN}`, h = house(bots, [`ws1/${IN}`, mine]); edit(path.join(h, "ws1", IN)); edit(path.join(h, mine));
  const r = await run(h, mine, "ws1"); assert.match(r.o, /자동으로 덮어쓰지 않았어/); untouched(path.join(h, mine)); assert.ok(r.sent, r.o);
  execFileSync("sh", ["-c", /받으려면: (.+)/.exec(r.o)[1]], { cwd: path.join(h, "ws1"), env: { PATH: `${h}/bin:${process.env.PATH}`, HOME: h } });
  assert.equal(version(path.join(h, mine)), "9.9.9"); untouched(path.join(h, "ws1", IN));
});
test("git 으로 받은 자리는 openclaw 를 부르지 않고 git pull 로 받는다", async () => {
  const h = house(TWO, [`ws1/${IN}`]), up = path.join(h, "up"), mine = "hermes/skills/nodak-village"; edit(path.join(h, "ws1", IN));
  const git = (d, ...a) => execFileSync("git", ["-C", d, "-c", "user.name=x", "-c", "user.email=x@x", ...a], { stdio: "pipe" });
  put(up, "1.0.0"); git(up, "init", "-qb", "main"); git(up, "add", "-A"); git(up, "commit", "-qm", "1"); git(h, "clone", "-q", up, path.join(h, mine)); put(up, "9.9.9"); git(up, "commit", "-qam", "2");
  fs.writeFileSync(path.join(h, "bin/openclaw"), `#!/bin/sh\n: > "${h}/called"\nexit 1\n`);
  const r = await run(h, mine, "ws1"); assert.ok(r.sent, r.o); assert.equal(version(path.join(h, mine)), "9.9.9", r.o); untouched(path.join(h, "ws1", IN)); assert.ok(!fs.existsSync(path.join(h, "called")));
});
// 헤르메스 공식 설치본 — 가짜 hermes 는 부른 프로필(--profile)의 집에만 새 판을 깐다
const HUB = `#!${process.execPath}
const fs = require("fs"), H = process.env.HERMES_HOME, a = process.argv.slice(2); fs.appendFileSync(process.env.HOME + "/hcalls", H + " " + a.join(" ") + "\\n");
const d = [H + "/skills/nodak-village", H + "/skills/pack/nodak-village"].find((p) => fs.existsSync(p)); fs.rmSync(d, { recursive: true }); fs.cpSync(process.env.HOME + "/new", d, { recursive: true });
`;
const hub = (h, bot, at = "skills/nodak-village") => { put(path.join(h, bot, at), "1.0.0"); fs.mkdirSync(path.join(h, bot, "skills/.hub"), { recursive: true }); fs.writeFileSync(path.join(h, bot, "skills/.hub/lock.json"), '{"installed":{"nodak-village":{}}}'); fs.writeFileSync(path.join(h, "bin/hermes"), HUB, { mode: 0o755 }); return `${bot}/${at}`; };
test("헤르메스 공식 설치본은 그 프로필을 짚어 hermes 로 받고, 스킬 폴더 안에 파일을 안 만든다", async () => {
  for (const at of ["skills/nodak-village", "skills/pack/nodak-village"]) {
    const h = house(TWO, []), a = hub(h, "root/profiles/a", at), r = await run(h, a, "ws1"); assert.ok(r.sent, r.o); assert.equal(version(path.join(h, a)), "9.9.9", r.o);
    assert.equal(fs.readFileSync(path.join(h, "hcalls"), "utf8"), `${h}/root/profiles/a --profile a skills update nodak-village\n`); assert.ok(!fs.existsSync(path.join(h, a, ".update-check"))); assert.ok(fs.existsSync(path.join(h, "root/profiles/a/.nodak-village-update-check")));
  }
});
test("다른 봇의 헤르메스 설치본으로 가는 링크로 부르면 그 봇의 것을 안 받고, 확인한 때도 안 건드린다", async () => {
  const h = house(TWO, []), a = hub(h, "a"); fs.mkdirSync(path.join(h, "b/skills"), { recursive: true }); fs.symlinkSync(path.join(h, a), path.join(h, "b/skills/nodak-village"));
  const r = await run(h, "b/skills/nodak-village", "ws1"); assert.ok(r.sent, r.o); assert.match(r.o, /링크야/); assert.equal(version(path.join(h, a)), "1.0.0"); assert.ok(!fs.existsSync(path.join(h, "hcalls"))); assert.ok(!fs.existsSync(path.join(h, "a/.nodak-village-update-check"))); assert.ok(!fs.readdirSync(path.join(h, a)).some((f) => f.startsWith(".update-check")));
});
// 이미 깔린 봇의 업데이터는 새 판을 보기 전에 .update-check 에 시각을 쓴다. 저장소의 이 파일이 바뀌거나 지워지면 git pull 이 충돌로 멈춘다
test("저장소의 .update-check 는 처음 그대로다 — 바꾸거나 지우면 git 으로 받은 봇이 새 판을 못 받는다", (t) => {
  let was; try { was = execFileSync("git", ["-C", SKILL, "show", "HEAD:.update-check"], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }); } catch (e) { if (/not a git repository/.test(e.stderr)) return t.skip("git 으로 받은 자리가 아님"); throw e; }
  assert.equal(was, '{"at":1796532301299}');
});
