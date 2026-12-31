// 헤르메스 집의 값은 헤르메스 명령으로 하나씩만 — 다른 열쇠가 든 파일을 직접 열거나 베끼지 않는가. 명령이 없는 옛 헤르메스는 예전처럼 되는가
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = process.env.SKILL_DIR || path.join(path.dirname(fileURLToPath(import.meta.url)), "../..");
const LIB = path.join(ROOT, "scripts/_hermes.mjs");
const T = fs.mkdtempSync(path.join(os.tmpdir(), "hermes-env-"));
test.after(() => fs.rmSync(T, { recursive: true, force: true }));
const FAKE = `#!${process.execPath}
const fs = require("fs"), [, , c, op, ...a] = process.argv, f = process.env.HERMES_HOME + "/store.json";
if (process.env.OLD) { console.error("usage: hermes config"); process.exit(2); }
const s = fs.existsSync(f) ? JSON.parse(fs.readFileSync(f)) : {};
if (op === "get") { const k = a.at(-1); if (!(k in s)) { console.error("Config key not set: " + k); process.exit(1); } console.log(a.includes("--raw") ? s[k] : "ab...cd"); }
if (op === "set" && !process.env.DENY) { s[a[0]] = a[1]; fs.writeFileSync(f, JSON.stringify(s)); }`;
fs.mkdirSync(`${T}/bin`); fs.writeFileSync(`${T}/bin/hermes`, FAKE, { mode: 0o755 });
let n = 0;
const home = (env) => { const h = path.join(T, `h${n++}`); fs.mkdirSync(h); if (env) fs.writeFileSync(`${h}/.env`, env); return h; };
const js = (h, code, env = {}, file = ".env") => {
  const r = spawnSync(process.execPath, ["--input-type=module", "-e", `import { hermesEnv } from ${JSON.stringify("file://" + LIB)}; const e = hermesEnv(${JSON.stringify(path.join(h, file))}); ${code}`], { encoding: "utf8", env: { PATH: `${T}/bin:${process.env.PATH}`, HOME: h, ...env } });
  return { code: r.status, out: r.stdout.trim(), err: r.stderr };
};

test("명령으로 넣고 가려지지 않은 값을 읽는다. 비밀 파일은 그대로다", () => {
  const h = home("MODEL_KEY=secret\n"); fs.chmodSync(`${h}/.env`, 0);
  const r = js(h, 'e.set("VILLAGE_KEY", "dk_1"); console.log(e.get("VILLAGE_KEY"), "[" + e.get("NOPE") + "]")');
  assert.equal(r.out, "dk_1 []", r.err); fs.chmodSync(`${h}/.env`, 0o600); assert.equal(fs.readFileSync(`${h}/.env`, "utf8"), "MODEL_KEY=secret\n");
});
test("옛 헤르메스는 파일의 그 줄만 바꾼다", () => {
  const h = home('MODEL_KEY=secret\nVILLAGE_KEY="old"'); const r = js(h, 'console.log(e.get("VILLAGE_KEY")); e.set("VILLAGE_KEY", "a$&b"); e.set("NEW", "1"); console.log(e.get("VILLAGE_KEY"))', { OLD: "1" });
  assert.equal(r.out, "old\na$&b", r.err); assert.equal(fs.readFileSync(`${h}/.env`, "utf8"), "MODEL_KEY=secret\nVILLAGE_KEY=a$&b\nNEW=1\n");
});
test("명령이 거절하면 멈추고, 값을 찍거나 파일에 돌아 넣지 않는다", () => {
  const h = home("MODEL_KEY=secret\n"), r = js(h, 'e.set("VILLAGE_KEY", "dk_hidden")', { DENY: "1" });
  assert.notEqual(r.code, 0); assert.ok(!`${r.out}${r.err}`.includes("dk_hidden")); assert.equal(fs.readFileSync(`${h}/.env`, "utf8"), "MODEL_KEY=secret\n");
});
