// 가짜 launchctl·systemctl — 진짜 등록 대신 시험 폴더($HOME) 안의 등록 파일만 읽고, 적힌 명령을 그대로 띄운다. 켜진 것은 $HOME/running/<이름>, enable 된 것은 $HOME/enabled/<이름>
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
const home = os.homedir(), at = (kind, name) => path.join(home, kind, name);
if (!home.includes('nodak-listen-test-')) throw new Error(`시험 폴더가 아님: ${home}`);
for (const d of ['running', 'enabled']) fs.mkdirSync(path.join(home, d), { recursive: true });
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const pidOf = (name) => { try { return Number(fs.readFileSync(at('running', name), 'utf8')); } catch { return 0; } };
export const on = (name) => Boolean(pidOf(name)) && alive(pidOf(name));
export const enabled = (name) => fs.existsSync(at('enabled', name));
export const enable = (name, yes) => (yes ? fs.writeFileSync(at('enabled', name), '') : fs.rmSync(at('enabled', name), { force: true }));
export function start(name, { argv, cwd, log }) {
  if (on(name)) return;
  const out = fs.openSync(log, 'a'), { NODE_OPTIONS, ...env } = process.env;
  const c = spawn(argv[0], argv.slice(1), { cwd, env, detached: true, stdio: ['ignore', out, out] }); c.unref();
  fs.writeFileSync(at('running', name), String(c.pid));
}
export async function halt(name) { const pid = pidOf(name); if (pid && alive(pid)) process.kill(pid, 'SIGTERM'); while (pid && alive(pid)) await new Promise((r) => setTimeout(r, 20)); fs.rmSync(at('running', name), { force: true }); }
