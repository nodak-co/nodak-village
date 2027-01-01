// 헤르메스가 양육자에게만 열려 있는지 보는 명령(hermes-open.mjs) — 다른 허용을 놓치지 않는가, 설정 값을 찍지 않는가
// node --test .github/tests/hermes-open.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const TOOL = path.join(process.env.SKILL_DIR || path.join(path.dirname(fileURLToPath(import.meta.url)), "../.."), "scripts/mm/hermes-open.mjs");
const ME = "o".repeat(26), OTHER = "x".repeat(26), SECRET = "비밀값zzz";
const homes = [];
test.after(() => { for (const h of homes) fs.rmSync(h, { recursive: true, force: true }); });
// 가짜 hermes: config.json 의 칸을 --json 으로 준다. 없으면 진짜처럼 "not set"
const FAKE = `#!/usr/bin/env node
const fs=require("fs"),p=process.env.HERMES_HOME+"/fake.json";if(process.env.FAKE_BROKEN){console.error("bad yaml");process.exit(1)}
if(process.argv[3]==="path"){console.log(process.env.FAKE_PATH||process.env.HERMES_HOME+"/config.yaml");process.exit(0)}
const v=process.argv[4].split(".").reduce((o,k)=>o?.[k],JSON.parse(fs.readFileSync(p,"utf8")));
if(v===undefined){console.error("Config key not set: "+process.argv[4]);process.exit(1)}if(process.env.FAKE_WARN)console.error("Your settings file (config.yaml) has a formatting error at line 2");console.log(JSON.stringify(v));`;
function run({ env = "", config, gateway, approved, dir = "pairing", shell = {}, owner = ME, noHermes } = {}) {
  const h = fs.mkdtempSync(path.join(os.tmpdir(), "hermes-open-")); homes.push(h);
  fs.writeFileSync(path.join(h, ".env"), `${owner ? `NODAK_MM_OWNER_ID=${owner}\n` : ""}MATTERMOST_TOKEN=${SECRET}\n${env}`);
  if (config) { fs.writeFileSync(path.join(h, "config.yaml"), "x: 1\n"); fs.writeFileSync(path.join(h, "fake.json"), JSON.stringify(config)); }
  if (gateway) fs.writeFileSync(path.join(h, "gateway.json"), typeof gateway === "string" ? gateway : JSON.stringify(gateway));
  if (approved) { fs.mkdirSync(path.join(h, dir), { recursive: true }); fs.writeFileSync(path.join(h, dir, "mattermost-approved.json"), JSON.stringify(approved)); }
  const bin = path.join(h, "bin"); fs.mkdirSync(bin); if (!noHermes) fs.writeFileSync(path.join(bin, "hermes"), FAKE, { mode: 0o755 });
  fs.symlinkSync(process.execPath, path.join(bin, "node"));
  const r = spawnSync(process.execPath, [TOOL, "--env", path.join(h, ".env")], { encoding: "utf8", env: { PATH: `${bin}:/usr/bin:/bin`, HOME: h, ...shell } });
  const out = r.stdout + r.stderr;
  assert.ok(!out.includes(SECRET), "비밀 값이 찍혔다: " + out); assert.ok(!out.includes(OTHER), "다른 사람 ID가 찍혔다: " + out);
  return { ...JSON.parse(out.match(/RESULT (.*)/)[1]), code: r.status };
}
const is = (r, verdict) => { assert.equal(r.verdict, verdict, JSON.stringify(r)); assert.equal(r.code, verdict === "양육자만 허용" ? 0 : 1); };
const mm = (o) => ({ mattermost: o });

for (const [what, o] of [
  ["아무 허용도 없음", {}],
  ["양육자만 적힘", { env: `MATTERMOST_ALLOWED_USERS=${ME}\nMATTERMOST_ALLOW_ALL_USERS=false\nMATTERMOST_ALLOWED_CHANNELS=abc\n`, config: mm({ allow_admin_from: [ME], group_allow_admin_from: ME, allow_bots: "none", group_allowed_chats: [], token: SECRET }), approved: { [ME]: {} } }],
  ["다른 메신저 사람의 ID", { env: "GATEWAY_ALLOWED_USERS=U0ABC,12345\n" }],
  ["JSON 배열에 양육자만", { env: `MATTERMOST_ALLOWED_USERS=${ME}\nGATEWAY_ALLOWED_USERS=["${ME}", "U0ABC", 12345]\n` }],
  ["토큰 줄 끝에 메모", { env: `OTHER_TOKEN=${SECRET} # MATTERMOST_ALLOW_ALL_USERS off\n` }],
]) test(`괜찮음: ${what}`, () => is(run(o), "양육자만 허용"));

for (const [what, o] of [
  [".env 전체 허용", { env: "MATTERMOST_ALLOW_ALL_USERS=true\n" }],
  [".env 게이트웨이 전체 허용", { env: "GATEWAY_ALLOW_ALL_USERS=1\n" }],
  [".env 다른 사람", { env: `MATTERMOST_ALLOWED_USERS=${ME},${OTHER}\n` }],
  [".env 게이트웨이 다른 사람", { env: `GATEWAY_ALLOWED_USERS=${OTHER}\n` }],
  [".env 게이트웨이 *", { env: "GATEWAY_ALLOWED_USERS=*\n" }],
  [".env 공용 명단이 JSON 배열", { env: `GATEWAY_ALLOWED_USERS=["${OTHER}"]\n` }],
  [".env 공용 명단이 JSON 배열 *", { env: 'GATEWAY_ALLOWED_USERS=["*"]\n' }],
  [".env 매터모스트 명단이 JSON 배열", { env: `MATTERMOST_ALLOWED_USERS=["${ME}","${OTHER}"]\n` }],
  ["셸의 JSON 배열", { shell: { GATEWAY_ALLOWED_USERS: `["${OTHER}"]` } }],
  ["YAML 맨 위 전체 허용", { config: { allow_all_users: true } }],
  ["YAML gateway 전체 허용", { config: { gateway: { allow_all_users: true } } }],
  ["칸 이름에 든 채널 ID는 안 찍음", { config: mm({ groups: { [OTHER]: { allow_from: ["*"] } } }) }],
  [".env 봇 허용", { env: "MATTERMOST_ALLOW_BOTS=mentions\n" }],
  ["셸 환경변수", { shell: { GATEWAY_ALLOW_ALL_USERS: "yes" } }],
  ["관리자 명단의 네 번째 줄", { config: mm({ allow_admin_from: [ME, ME, ME, OTHER] }) }],
  ["key 가 들어간 채널 허용", { config: mm({ group_allowed_chats: ["key-room"] }) }],
  ["platforms 아래 extra", { config: { platforms: { mattermost: { extra: { group_allow_from: [OTHER] } } } } }],
  ["gateway.platforms 아래 봇 허용", { config: { gateway: { platforms: { mattermost: { allow_bots: "all" } } } } }],
  ["채널별 칸 안쪽", { config: mm({ groups: { room: { allow_from: [OTHER] } } }) }],
  ["정책이 open", { config: mm({ dm_policy: "open" }) }],
  ["gateway.json 채널 허용", { gateway: { platforms: { mattermost: { group_allowed_chats: ["room"] } } } }],
  ["승인 명단", { approved: { [OTHER]: {} } }],
  ["승인 명단 (platforms)", { approved: { [OTHER]: {} }, dir: "platforms/pairing" }],
]) test(`열림: ${what}`, () => { const r = run(o); is(r, "다른 허용 있음"); assert.ok(r.open.length); });

for (const [what, o] of [
  ["연결하면 깨지는 명단: 배열", { env: `MATTERMOST_ALLOWED_USERS=["${ME}"]\n` }],
  ["연결하면 깨지는 명단: 따옴표로 감싼 배열", { env: `MATTERMOST_ALLOWED_USERS='["${ME}"]'\n` }],
  ["연결하면 깨지는 명단: 빈 배열", { env: "MATTERMOST_ALLOWED_USERS='[]'\n" }],
  ["너무 큰 정수 ID", { env: "GATEWAY_ALLOWED_USERS=[12345678901234567890123456]\n" }],
  ["hermes config path 에 안내 줄이 섞임", { shell: { FAKE_PATH: "안내\n/tmp/other/config.yaml" } }],
  ["연결하면 깨지는 명단: 큰따옴표", { env: `MATTERMOST_ALLOWED_USERS="${ME}"\n` }],
  ["연결하면 깨지는 명단: 작은따옴표", { env: `MATTERMOST_ALLOWED_USERS='${ME}'\n` }],
  ["양육자 ID에 따옴표", { owner: `"${ME}"` }],
  ["닫히지 않은 배열", { env: `GATEWAY_ALLOWED_USERS=["${OTHER}"\n` }],
  ["배열 안의 배열", { env: `GATEWAY_ALLOWED_USERS=[["${OTHER}"]]\n` }],
  ["모르는 구분 글자", { env: `GATEWAY_ALLOWED_USERS=U0ABC;${OTHER}\n` }],
  ["켜짐인지 모르는 값", { env: "MATTERMOST_ALLOW_ALL_USERS=maybe\n" }],
  ["다른 프로필의 설정을 봄", { config: mm({ allow_bots: "none" }), shell: { FAKE_PATH: "/tmp/other/config.yaml" } }],
  ["다른 프로필을 봄 (config.yaml 없음)", { shell: { FAKE_PATH: "/tmp/other/config.yaml" } }],
  ["export 가 붙은 줄", { env: "export MATTERMOST_ALLOW_ALL_USERS=true\n" }],
  ["띄어쓰기", { env: "MATTERMOST_ALLOW_ALL_USERS = true\n" }],
  ["두 번 적힘", { env: "MATTERMOST_ALLOW_ALL_USERS=true\nMATTERMOST_ALLOW_ALL_USERS=false\n" }],
  ["양육자 ID 없음", { owner: "" }],
  ["모르는 허용 칸", { config: mm({ allow_guests: true }) }],
  ["헤르메스가 설정을 못 읽음", { config: mm({}), shell: { FAKE_BROKEN: "1" } }],
  ["설정이 깨져서 예전 값을 줌", { config: mm({ allow_bots: "none" }), shell: { FAKE_WARN: "1" } }],
  ["hermes 명령 없음", { config: mm({}), noHermes: true }],
  ["깨진 gateway.json", { gateway: "{" }],
]) test(`모름: ${what}`, () => { const r = run(o); assert.notEqual(r.verdict, "양육자만 허용", JSON.stringify(r)); assert.equal(r.code, 1); assert.ok(r.unknown.length); });

test("모름: config.yaml 이 있는데 권한이 없어 못 읽음", { skip: process.getuid?.() === 0 }, () => {
  const h = fs.mkdtempSync(path.join(os.tmpdir(), "hermes-open-")); homes.push(h);
  fs.writeFileSync(path.join(h, ".env"), `NODAK_MM_OWNER_ID=${ME}\n`); fs.writeFileSync(path.join(h, "config.yaml"), "x: 1\n", { mode: 0o000 });
  const r = spawnSync(process.execPath, [TOOL, "--env", path.join(h, ".env")], { encoding: "utf8", env: { PATH: "/usr/bin:/bin", HOME: h } });
  assert.match(r.stdout, /확인 못 함/); assert.match(r.stdout, /config\.yaml 를 못 읽음/); assert.equal(r.status, 1);
});
