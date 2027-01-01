#!/usr/bin/env node
// 이 헤르메스가 양육자에게만 열려 있는지 본다 — 설정은 바꾸지 않는다. hermes 명령을 불러서 로그나 깨진 설정의 백업은 생길 수 있다 (references/move.md 3)
//   node hermes-open.mjs --env "$HERMES_HOME/.env"
// 설정 값은 찍지 않는다. 결과(양육자만 허용 / 다른 허용 있음 / 확인 못 함)와 파일·칸 이름만 낸다. 「양육자만 허용」일 때만 0으로 끝난다
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { oddKeys } from './env-file.mjs';

const at = process.argv.indexOf('--env');
const file = path.resolve(at > 0 && process.argv[at + 1] ? process.argv[at + 1] : path.join(process.env.HERMES_HOME || path.join(os.homedir(), '.hermes'), '.env'));
const home = path.dirname(file), open = [], unknown = [];
const finish = () => {
  const clean = (a) => [...new Set(a.map((x) => x.replace(/\.[a-z0-9]{26}(?=\.|$)/g, '.<채널>')))]; // 칸 이름에 든 채널 ID도 안 찍는다
  const verdict = open.length ? '다른 허용 있음' : unknown.length ? '확인 못 함' : '양육자만 허용';
  console.log('RESULT ' + JSON.stringify({ ok: verdict === '양육자만 허용', verdict, open: clean(open), unknown: clean(unknown) }));
  process.exit(verdict === '양육자만 허용' ? 0 : 1);
};
/** 없으면 빈 글자. 있는데 못 읽으면(권한 등) 「확인 못 함」 */
const read = (p) => { try { return fs.readFileSync(p, 'utf8'); } catch (e) { if (e.code !== 'ENOENT') unknown.push(`${p} 를 못 읽음`); return ''; } };

const text = read(file);
const valueIn = (k) => (text.match(new RegExp(`^${k}=(.*)$`, 'm')) || [])[1]?.trim().replace(/^(["'])(.*)\1$/, '$2') || '';
const rawIn = (k) => (text.match(new RegExp(`^${k}=(.*)$`, 'm')) || [])[1]?.trim() || '';
const owner = rawIn('NODAK_MM_OWNER_ID'); // connect.mjs 는 따옴표를 벗기지 않는다
if (!/^[a-z0-9]{26}$/.test(owner)) { unknown.push(`${file} 의 NODAK_MM_OWNER_ID (따옴표 없이 양육자 ID 하나만 적어 줘)`); finish(); }

const list = (v) => (Array.isArray(v) ? v.flatMap(list) : v && typeof v === 'object' ? Object.keys(v) : String(v ?? '').split(',')).map((x) => String(x).trim()).filter(Boolean);
const on = (v) => /^(1|true|yes|on)$/i.test(String(v).trim());
const bots = (v) => list(v).some((x) => /^(all|mentions|1|true|yes|on)$/i.test(x));

// 1) .env 와 셸 환경변수
const NAMES = '(?:MATTERMOST|GATEWAY)_\\w*ALLOW\\w*';
const SKIP = new Set(['MATTERMOST_ALLOWED_CHANNELS', 'GATEWAY_RELAY_ALLOW_DIRECT_PLATFORMS']); // 채널을 좁히거나 사람 허용과 상관없는 칸
/** 명단 한 칸. 헤르메스는 쉼표로 나눈 글자와 JSON 배열을 둘 다 읽는다. 모르는 모양이면 null */
function people(v) {
  let ids;
  if (/[[\]{}"'\\]/.test(v)) {
    try { ids = JSON.parse(v); } catch { return null; }
    if (!Array.isArray(ids) || ids.some((x) => typeof x !== 'string' && !Number.isSafeInteger(x))) return null;
    ids = ids.map((x) => String(x).trim()).filter(Boolean);
  } else ids = list(v);
  return ids.every((x) => x === '*' || /^[\w.+@:!=-]+$/.test(x)) ? ids : null;
}
function envValue(where, k, v) {
  if (SKIP.has(k) || !v.trim()) return;
  const at = `${where} 의 ${k}`;
  if (/_ALLOW_ALL_USERS$/.test(k)) { if (on(v)) open.push(at); else if (!/^(0|false|no|off)$/i.test(v.trim())) unknown.push(at); }
  else if (/^(MATTERMOST|GATEWAY)_ALLOWED_USERS$/.test(k)) {
    const ids = people(v);
    if (!ids) unknown.push(`${at} (명단 모양을 모름)`);
    // 공용 명단에 있는 다른 메신저 사람의 ID는 매터모스트를 열지 않는다
    else if (ids.some((x) => x !== owner && (k[0] === 'M' || x === '*' || /^[a-z0-9]{26}$/i.test(x)))) open.push(at);
  } else if (k === 'MATTERMOST_ALLOW_BOTS') { if (bots(v)) open.push(at); else if (!/^(none|0|false|no|off)$/i.test(v.trim())) unknown.push(at); }
  else unknown.push(at);
}
for (const k of oddKeys(text, `${NAMES}|NODAK_MM_OWNER_ID`)) unknown.push(`${file} 의 ${k} (이름=값 한 줄이 아님)`);
// connect.mjs(1.83.0부터)는 따옴표·배열도 읽고 값이 달라지면 쉼표 글자로 고쳐 쓰지만, 여기서는 양육자가 한눈에 볼 수 있는 모양만 통과시킨다
if (/[[\]{}"'`\\]/.test(rawIn('MATTERMOST_ALLOWED_USERS'))) unknown.push(`${file} 의 MATTERMOST_ALLOWED_USERS (배열이나 따옴표 말고 양육자 ID 하나만 따옴표 없이 적어 줘)`);
for (const [, k] of text.matchAll(new RegExp(`^(${NAMES})=`, 'gm'))) envValue(file, k, valueIn(k));
for (const [k, v] of Object.entries(process.env)) if (new RegExp(`^${NAMES}$`).test(k)) envValue('셸 환경변수', k, v);

// 2) config.yaml(헤르메스가 읽은 그대로)·gateway.json 의 매터모스트 칸. 안쪽 칸까지 다 본다
const PEOPLE = /^(allow_?from|group_allow_?from|allow_admin_from|group_allow_admin_from|allowed_users|group_allowed_users)$/i;
const NARROW = /^(allowed_channels|user_allowed_commands|group_user_allowed_commands)$/i; // 채널·명령을 좁히기만 한다
function walk(where, o) {
  if (Array.isArray(o)) { for (const x of o) walk(where, x); return; }
  if (!o || typeof o !== 'object') return;
  for (const [k, v] of Object.entries(o)) {
    const spot = `${where}.${k}`;
    if (NARROW.test(k) || v === null || v === '') continue;
    if (PEOPLE.test(k)) { if (list(v).some((x) => x !== owner)) open.push(spot); }
    else if (/^group_allowed_chats$/i.test(k)) { if (list(v).length) open.push(spot); } // 적힌 채널은 명단을 안 보고 모두 들인다
    else if (/^allow_all(_users)?$/i.test(k)) { if (on(v)) open.push(spot); }
    else if (/^allow_bots$/i.test(k)) { if (bots(v)) open.push(spot); }
    else if (/^(dm|group)_policy$/i.test(k)) { if (/^open$/i.test(String(v).trim())) open.push(spot); }
    else if (/allow/i.test(k)) { if (v !== false && list(v).length) unknown.push(spot); } // 모르는 허용 칸은 짐작하지 않는다
    else walk(spot, v);
  }
}
const yaml = path.join(home, 'config.yaml');
const hermes = (...a) => spawnSync('hermes', a, { encoding: 'utf8', timeout: 60000, env: { ...process.env, HERMES_HOME: home } });
const real = (p) => { try { return fs.realpathSync(p); } catch { return ''; } };
/** 경로 한 줄만 나왔고 그 집이 검사하는 집인가 */
const sameHome = (out) => !/[\r\n]/.test(out) && path.isAbsolute(out) && path.basename(out) === 'config.yaml' && Boolean(real(home)) && real(path.dirname(out)) === real(home);
const written = read(yaml);
{
  // 기본 집이면 hermes 가 active_profile 을 따라 다른 프로필을 볼 수 있다. connect.mjs 는 이 집의 프로필을 짚지만 뒤에 부르는 hermes gateway restart 는 그 프로필로 가니, 다르면 멈춘다
  const at = hermes('config', 'path');
  if (at.error || at.status !== 0) unknown.push(at.error?.code === 'ENOENT' ? 'hermes 명령을 못 찾음 (설치나 PATH 확인)' : 'hermes config path 가 안 됨 (헤르메스 버전이나 설정 확인)');
  else if (!sameHome(at.stdout.trim())) unknown.push(`hermes 가 ${home} 이 아닌 다른 프로필을 봄 (hermes profile 확인)`);
  else if (written) for (const k of ['mattermost', 'platforms.mattermost', 'gateway.mattermost', 'gateway.platforms.mattermost', 'allow_all_users', 'gateway.allow_all_users']) {
    const r = hermes('config', 'get', k, '--json'), said = String(r.stderr || '');
    // 설정이 깨져도 헤르메스는 0으로 끝나고 예전 값이나 기본값을 준다. 그 값으로 「괜찮다」고 하지 않는다
    if (/config\.yaml|formatting error/i.test(said)) { unknown.push(`${yaml} (헤르메스가 못 읽음)`); continue; }
    if (r.status !== 0) { if (!/not set/i.test(said)) unknown.push(`${yaml} 의 ${k} (hermes config get --json 이 안 됨. 헤르메스 버전 확인)`); continue; }
    try { const v = JSON.parse(r.stdout.trim() || '{}'); if (/allow_all_users$/.test(k)) { if (on(v)) open.push(`${yaml} 의 ${k}`); } else walk(`${yaml} 의 ${k}`, v); } catch { unknown.push(`${yaml} 의 ${k}`); }
  }
}
const old = path.join(home, 'gateway.json');
try { const j = JSON.parse(read(old) || '{}'); walk(`${old} 의 mattermost`, j.platforms?.mattermost); walk(`${old} 의 mattermost`, j.mattermost); } catch { unknown.push(old); }

// 3) 승인 명단
for (const p of ['platforms/pairing', 'pairing']) {
  const f = path.join(home, p, 'mattermost-approved.json');
  try { if (list(JSON.parse(read(f) || '{}')).some((x) => x !== owner)) open.push(f); } catch { unknown.push(f); }
}
finish();
