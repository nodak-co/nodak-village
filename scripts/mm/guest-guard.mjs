// 오픈클로 봇의 이웃 보호 — 마을 계정 문을 양육자에게만 열고, 이웃 대화는 도구 없는 플러그인(openclaw-guest)에 맡긴다.
// connect.mjs(새로 붙일 때)와 guard.mjs(이미 붙은 봇)가 같이 쓴다.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { accountKey, agentsOf, otherAccounts, readDoor } from './openclaw-guest/index.mjs';

export const PLUGIN = 'nodak-mm-guest';
const SRC = path.join(path.dirname(fileURLToPath(import.meta.url)), 'openclaw-guest');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const bare = (entry) => String(entry).trim().toLowerCase().replace(/^(mattermost|user):/, '').replace(/^@/, '');

/** 문에 관한 칸만. 양육자를 모르면 아무도 못 들어오게 닫는다(대화는 플러그인이 한다). contextVisibility: 이웃이 스레드에 쓴 글이 양육자 턴에 섞이지 않게 */
export const lockFor = (ownerId) => ({
  dmPolicy: ownerId ? 'allowlist' : 'disabled', groupPolicy: ownerId ? 'allowlist' : 'disabled',
  allowFrom: ownerId ? [ownerId] : [], groupAllowFrom: ownerId ? [ownerId] : [],
  dangerouslyAllowNameMatching: false, contextVisibility: 'allowlist',
});

/** 허용 명단에 양육자 말고 있는 사람들 — 있으면 우리가 지우지 않고 양육자에게 묻게 한다 */
export const othersIn = (account, ownerId) => [...new Set([...(account?.allowFrom ?? []), ...(account?.groupAllowFrom ?? [])].map(bare))].filter((x) => x && x !== ownerId);

/** 되돌릴 때 쓸 원래 값 (없던 칸은 빠진다). 계정 칸 자체가 없었으면 none */
export const doorOf = (account) => !account ? { none: true } : Object.fromEntries(Object.keys(lockFor('')).filter((k) => account?.[k] !== undefined).map((k) => [k, account[k]]));

/** 우리가 잠근 그대로인 칸인가(우리는 여섯 값을 모두 적는다). 이 값은 켜기 전 값이 될 수 없다 */
export const isLock = (cell) => Object.keys(lockFor('')).every((k) => cell?.[k] !== undefined) && cell.contextVisibility === 'allowlist' && readDoor({ on: true, door: cell }).closed;

// 켜기 전 값은 문을 닫기 전에 오픈클로 설정 옆 파일에 남긴다 — 문만 닫힌 채 끊겨도 처음 값을 안 잃는다.
// 플러그인 칸에 먼저 적지 않는 까닭: 플러그인이 못 뜨는 오픈클로에서는 그 설정과 함께 문까지 적용이 취소된다
const doorFile = (cfgPath, account) => `${cfgPath}.nodak-mm-door-${accountKey(account)}.json`;
export function saveDoor(cfgPath, account, before) {
  const file = doorFile(cfgPath, account), tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(before), { mode: 0o600 });
  fs.renameSync(tmp, file); // 쓰다가 끊겨도 반쪽 파일이 안 남는다
}
export const dropDoor = (cfgPath, account) => fs.rmSync(doorFile(cfgPath, account), { force: true });
/** 켜기 전 문. 지금 칸이 우리가 잠근 것이면 남겨 둔 파일에서 찾고, 거기도 없으면 undefined (지어내지 않는다). names = 계정 이름과 옮기기 전 옛 이름들 */
export function firstDoor(cfgPath, names, cell) {
  if (!isLock(cell)) return doorOf(cell);
  for (const name of names) try { const before = JSON.parse(fs.readFileSync(doorFile(cfgPath, name), 'utf8')); if (before && !isLock(before)) return before; } catch {}
}

/** 설정 한 칸. 안 적힌 칸은 undefined, 못 읽으면 멈춘다 — 못 읽은 걸 「없음」으로 보면 열린 계정을 놓친다 */
export function readConfig(oc, key) {
  try { return JSON.parse(oc(['config', 'get', key, '--json'])); }
  catch (e) { if (/Config path (is valid but unset|not found)/i.test(`${e.stdout ?? ''}${e.stderr ?? ''}`)) return undefined; throw e; }
}

const stop = (message) => { throw Object.assign(new Error(message), { told: true }); };

/** 매터모스트 계정들을 오픈클로가 읽은 그대로. 설정 파일을 우리가 해석하지 않고 켜져 있는 게이트웨이에게 묻는다 — 물려받은 값, 게이트웨이에만 있는 환경변수, 가려 둔 토큰까지 풀린 결과다.
 *  [{ name: 설정에 적힌 이름, on, url, probe: 그 토큰으로 서버에 들어가 본 결과, bot: 그때 확인한 사용자 ID }]. 설정과 안 맞거나 못 물으면 이유를 던진다 */
function liveAccounts(oc, { accounts = {}, ...base }, wanted) {
  const names = Object.keys(accounts), ids = names.map(accountKey);
  const same = names.filter((_, i) => ids.indexOf(ids[i]) !== ids.lastIndexOf(ids[i]));
  if (same.length) stop(`오픈클로가 같은 이름으로 읽는 계정이 둘 이상이야: ${same.join(', ')}. 양육자에게 보여 주고 하나만 남겨 줘.`);
  if (base.enabled === false) return names.map((name) => ({ name, on: false }));
  let got; try { got = JSON.parse(oc(['channels', 'status', '--probe', '--json'])).channelAccounts; } catch {}
  const live = got?.mattermost;
  if (!live) {
    if (!names.length && !base.baseUrl && (got || wanted !== 'default')) return []; // 아직 아무것도 안 붙었다
    stop('켜져 있는 오픈클로 게이트웨이에서 매터모스트 계정을 못 읽었어. openclaw channels status --probe 로 게이트웨이와 매터모스트 플러그인이 켜져 있는지 확인해 줘.');
  }
  const seen = (id) => live.filter((a) => a.accountId === id), twice = names.filter((_, i) => seen(ids[i]).length > 1);
  if (twice.length) stop(`오픈클로가 channels.mattermost 에 바로 적은 계정(default)과 같은 이름으로 읽는 계정이 있어: ${twice.join(', ')}. 양육자에게 보여 주고 하나만 남겨 줘.`);
  // 방금 고친 설정을 게이트웨이가 아직 안 읽었으면 옛 상태를 믿게 된다. ${...} 로 적은 주소는 게이트웨이만 풀 수 있어서 비교하지 않는다
  const plain = (url) => url.trim().replace(/\/+$/, '').replace(/\/api\/v4$/i, '');
  const stale = names.filter((name, i) => {
    const [a] = seen(ids[i]), want = { ...base, ...(readable(name) ? accounts[name] : {}) };
    if (!a || Boolean(a.enabled) !== (want.enabled !== false)) return true;
    if (!a.enabled) return false;
    const url = plain(want.baseUrl ?? ''), byEnv = ids[i] === 'default'; // default 만 안 적힌 값을 환경변수에서 가져온다
    return (url ? !url.includes('${') && url !== a.baseUrl : !byEnv && Boolean(a.baseUrl)) || (!want.botToken && !byEnv && Boolean(a.configured));
  });
  if (stale.length) stop(`설정에 적힌 것과 게이트웨이가 읽은 것이 다른 계정이 있어: ${stale.join(', ')}. openclaw gateway restart 뒤에 다시 해 줘.`);
  // 아무 계정도 없으면 오픈클로가 주소·토큰 없는 default 를 하나 보여 준다 — 붙어 있는 게 아니다
  return live.filter((a) => a.configured || ids.includes(a.accountId)).map((a) => ({ name: names[ids.indexOf(a.accountId)] ?? a.accountId, on: Boolean(a.enabled && a.configured && a.baseUrl), url: a.baseUrl, probe: a.probe, bot: a.probe?.ok ? a.probe.bot?.id : undefined }));
}

/** 오픈클로는 이름에 못 쓰는 글자(점·빈칸·한글)가 있는 칸을 다른 이름의 계정으로 만들고, 그 칸에 적힌 값은 안 읽는다 */
const readable = (name) => name.trim().toLowerCase() === accountKey(name);
/** 설정에 적힌 계정 이름. 대소문자만 다르면 적힌 그대로, 없으면 오픈클로가 읽을 수 있는 이름 */
export const nameIn = (accounts, wanted) => Object.keys(accounts ?? {}).find((n) => readable(n) && accountKey(n) === accountKey(wanted)) ?? accountKey(wanted);

/** 바꾸기 전에 한 번 읽는 것 모두. account = 내 계정 이름, own = 그 칸(계정 칸 없이 바로 적은 default 는 없음), door = 물려받은 값까지 합친 것, mine = 오픈클로가 읽은 그 계정 */
export function readVillage(oc, wanted) {
  try {
    const config = { channels: { mattermost: readConfig(oc, 'channels.mattermost') ?? {} }, bindings: readConfig(oc, 'bindings'), agents: readConfig(oc, 'agents') };
    const { accounts = {}, ...base } = config.channels.mattermost, account = nameIn(accounts, wanted), own = accounts[account];
    const odd = Object.keys(accounts).filter((n) => !readable(n) && accountKey(n) === accountKey(account));
    if (odd.length) stop(`${odd.join(', ')} 계정은 이름에 못 쓰는 글자가 있어서 오픈클로가 그 칸을 안 읽어. 양육자에게 보여 주고 이름을 영문 소문자·숫자·-·_ 로 바꿔 줘.`);
    const all = liveAccounts(oc, config.channels.mattermost, accountKey(account));
    return { config, all, account, own, door: { ...base, ...own }, mine: all.find((a) => a.name === account) };
  } catch (e) { return { error: `${e.told ? e.message : '오픈클로 설정을 못 읽었어. openclaw config validate 로 확인하고 다시 해 줘.'} 아무것도 안 바꿨어.` }; }
}

/** 이 봇이 다른 이름으로도 붙어 있거나, 누구인지 모르는 계정이 있으면 그 이름과 양육자가 할 일. 없으면 null. 우리가 끄거나 지우지 않는다.
 *  movable = 이 에이전트만 쓰는 계정 (connect.mjs 가 옛 이름인지 볼 것) */
export function twins({ config, all, account }, opts) {
  const { sameAgent, others, unknown } = otherAccounts(config, all, { account, ...opts });
  return others.length + unknown.length ? { error: twinError({ others, unknown }), accounts: [...others, ...unknown], unknown, movable: sameAgent.filter((a) => agentsOf(config, a).size === 1) } : null;
}
export const twinError = ({ others = [], strangers = [], unknown = [] }) => [
  others.length ? `이 봇이 같은 매터모스트에 다른 계정 이름으로도 붙어 있어: ${others.join(', ')}. 그쪽이 열려 있으면 이웃도 도구를 쓸 수 있어.` : '',
  strangers.length ? `다른 봇의 계정이 이 에이전트로 이어져 있어: ${strangers.join(', ')}. 그쪽이 열려 있으면 이웃도 도구를 쓸 수 있어.` : '',
  unknown.length ? `매터모스트 계정이 누구인지 확인하지 못했어: ${unknown.join(', ')}. 이 봇일 수도 있어.` : '',
  '그래서 이웃 보호가 켜졌다고 할 수 없어. 양육자에게 보여 주고 references/mattermost-guard.md 의 「다른 이름으로도 붙어 있을 때」대로 해 줘.'].filter(Boolean).join(' ');

/** 플러그인을 이 스킬에 든 판으로 깐다 */
export function installGuest(oc, log) {
  try {
    oc(['plugins', 'install', process.platform === 'win32' ? `"${SRC}"` : SRC, '--force', '--accept-capabilities']); // 윈도우는 셸을 거쳐서 빈칸 있는 경로를 묶어 준다
    log('이웃 대화 플러그인 깜', JSON.parse(fs.readFileSync(path.join(SRC, 'package.json'), 'utf8')).version);
    return true;
  } catch (e) { log('이웃 대화 플러그인을 못 깔았어 —', String(e.stderr || e).trim().slice(-300)); return false; }
}

/** 설정을 검사한 뒤 넣는다. 실패해도 백업 파일로 덮지 않는다 — 그사이 다른 데서 바꾼 설정까지 사라진다 */
export function patchConfig(oc, patch) {
  const input = JSON.stringify(patch);
  let step = '설정 검증 실패라 안 바꿨어.', saving = false;
  try {
    oc(['config', 'patch', '--stdin', '--dry-run'], { input });
    step = '설정을 넣다가 오류가 났어. 바뀌었는지 openclaw config get 으로 확인해 줘.'; saving = true;
    oc(['config', 'patch', '--stdin'], { input });
    return null;
  } catch (e) {
    const detail = String(e.stderr || e);
    // 게이트웨이의 다른 일이 끝날 때까지 오픈클로가 저장만 하고 적용을 미루거나, 이 명령을 몇 분씩 붙잡아 둔다(그러다 시간 초과). 적용됐는지는 guestReady 가 따로 묻는다
    const saved = /config\.patch (saved but deferred|persisted)/.test(detail) || (saving && e.code === 'ETIMEDOUT');
    return saved ? null : { error: `${step} ${MAYBE_OPEN}`, detail };
  }
}

/** plugins 칸에 더할 것. before 는 처음 잠글 때 값만 남긴다(플러그인을 못 깔았을 때도). 모르면 비워 둔다. drop = 지울 옛 계정 이름 */
export function guestPlugins(getJson, account, before, drop = []) {
  const saved = getJson(`plugins.entries.${PLUGIN}.config.accounts`) ?? {};
  const kept = [account, ...drop].map((k) => saved[k]).find((s) => s?.before && !isLock(s.before)); // 이름을 바꿔도 이어받는다
  const allow = getJson('plugins.allow'), stale = saved[account]?.before; // 기록에 잠긴 값이 있으면 지우고 적는다 — 설정은 합쳐지기 때문이다
  const first = before ? { before: { ...Object.fromEntries(Object.keys(stale ?? {}).map((k) => [k, null])), ...before } } : stale ? { before: null } : {};
  return {
    entries: { [PLUGIN]: {
      enabled: true, llm: { allowAgentIdOverride: true }, // 이 봇의 에이전트가 쓰는 모델로 답하려고
      config: { accounts: { ...Object.fromEntries(drop.map((k) => [k, null])), [account]: kept ?? first } },
    } },
    ...(Array.isArray(allow) && !allow.includes(PLUGIN) ? { allow: [...allow, PLUGIN] } : {}),
  };
}

export const MAYBE_OPEN = '아직 열려 있을 수 있어: 이웃이 부르면 도구가 돌 수 있어.';
export const RECHECK = '양육자가 openclaw gateway restart 로 게이트웨이를 다시 띄워 줘. 같은 게이트웨이의 다른 봇도 잠깐 끊겨. 급하지 않으면 게이트웨이에서 돌고 있는 일이 모두 끝날 때까지 기다려도 적용될 수 있어. 그 뒤에 「이웃 보호 확인해줘」라고 해 줘.';
const NOT_APPLIED = `설정은 저장돼 있는데, 돌고 있는 게이트웨이에 적용된 걸 확인하지 못했어. ${MAYBE_OPEN} ${RECHECK}`;
const NOT_READ = `돌고 있는 게이트웨이의 상태를 못 읽었어. ${MAYBE_OPEN} ${RECHECK}`;
const NOT_LOCKED = '이웃 보호가 안 켜져 있어. 이웃이 부르면 도구가 돌 수 있어. 켜려면 「이웃 보호 켜줘」라고 해 줘.';
const NOT_OWNER = '허용 명단에 양육자로 확인되지 않은 사람이 있어. 그 사람이 부르면 도구가 돌 수 있어서 이웃 보호가 켜졌다고 할 수 없어. 양육자에게 보여 주고, .env 의 NODAK_MM_OWNER_ID 와 허용 명단을 맞춘 뒤 「이웃 보호 확인해줘」라고 해 줘.';
export const ONLY_SHUT = '문이 닫혀 있는 건 돌고 있는 게이트웨이에서 확인했어. 양육자만 부를 수 있어. 그런데 이웃 대화가 안 켜져서 이웃이 불러도 답이 안 나가. 돌고 있는 일이 끝나면 켜질 수 있으니 조금 뒤에 「이웃 보호 확인해줘」라고 해 줘. 그래도 그대로면 openclaw logs 로 확인하고 다시 돌려 줘.';

/** 이웃 보호가 되는 걸 확인한 가장 옛 오픈클로 */
const NEEDS = [2026, 9, 6];
/** 돌고 있는 오픈클로에서 이웃 보호를 못 켜면 그 이유, 켤 수 있으면 null. 설정을 바꾸기 전에 묻는다 (깔린 명령과 돌고 있는 게이트웨이의 판이 다를 수 있다) */
export function tooOld(oc) {
  let version; try { version = JSON.parse(oc(['gateway', 'call', 'status', '--json'])).runtimeVersion; } catch {}
  const [, y, m, d, beta] = /^(\d+)\.(\d+)\.(\d+)(-beta)?/.exec(version ?? '') ?? [], need = NEEDS.join('.');
  if (!y) return `돌고 있는 오픈클로의 버전을 못 읽어서 아무것도 안 바꿨어. 이웃 보호는 오픈클로 ${need} 이상에서만 켜져. openclaw gateway status 로 게이트웨이가 돌고 있는지 확인하고 다시 해 줘.`;
  const gap = [y, m, d].map((n, i) => n - NEEDS[i]).find(Boolean) ?? (beta ? -1 : 0);
  return gap >= 0 ? null : `돌고 있는 오픈클로가 ${version} 이라서 이웃 보호를 켤 수 없어. 이웃 보호는 ${need} 부터 되는 걸 확인했어. 아무것도 안 바꿨어. 양육자가 오픈클로를 ${need} 이상으로 올리고 게이트웨이를 다시 띄운 뒤에 다시 해 줘. 같은 게이트웨이의 다른 봇도 잠깐 끊겨.`;
}

/** 돌고 있는 게이트웨이가 지금 쓰는 설정으로 본 이웃 보호. 설정 파일에 적힌 것만으로는 아무것도 단정하지 않는다.
 *  { ok: 켜짐, shut: 이웃 부름이 막힌 걸 확인함, late: 저장된 설정이 아직 적용 안 됨, error: 켜짐이 아닐 때 할 말, state: 플러그인의 대답 } */
export function lookGuard(oc, account, ownerId) {
  const ask = (...argv) => { try { return JSON.parse(oc([...argv, '--json'])); } catch { return null; } };
  const not = (error, state) => ({ ok: false, shut: false, error, state });
  // 문은 저장된 설정에서 읽고, 그 설정으로 돌고 있는지는 게이트웨이에게 묻는다 (게이트웨이는 새 판부터 channels 를 빼고 알려 준다)
  let saved; try { saved = readConfig(oc, 'channels.mattermost') ?? {}; } catch { return not(NOT_READ); }
  const got = ask('gateway', 'call', 'config.get');
  if (!got?.appliedConfigHash) return not(NOT_READ);
  const { accounts = {}, ...base } = saved, door = readDoor({ on: true, door: { ...base, ...accounts[account] } });
  if (!door.closed) return not(NOT_LOCKED);
  if (door.owner && door.owner !== ownerId) return not(NOT_OWNER);
  // 두 값이 같아야 저장된 설정으로 돌고 있는 것이다
  if (got.appliedConfigHash !== got.configRevisionHash) return { ...not(NOT_APPLIED), late: true };
  // 같아도 채널은 게이트웨이의 다른 일이 끝날 때까지 옛 문으로 돌 수 있다. 그때 여기에 나온다 (계정 이름은 늘 기본 계정으로 적힌다)
  const issues = ask('channels', 'status')?.statusIssues;
  if (!Array.isArray(issues)) return not(NOT_READ);
  if (issues.some((i) => i.channel === 'mattermost' && i.kind === 'config')) return not(NOT_APPLIED);
  const state = ask('gateway', 'call', `${PLUGIN}.status`)?.[account] ?? null;
  if (state?.others?.length || state?.unknown?.length) return not(twinError(state), state);
  if (state && !state.closed) return not(NOT_APPLIED, state);
  return state?.listening ? { ok: true, shut: true, state } : { ok: false, shut: true, error: ONLY_SHUT, state };
}

/** 켜질 때까지 최대 ms 동안 본다 (설정이 늦게 적용되거나 게이트웨이가 다시 뜰 수 있다). talk 가 아니면 문이 닫힌 것까지만 본다 */
export async function guestReady(oc, account, ownerId, talk, ms = 180e3) {
  for (const until = Date.now() + ms; ; await sleep(3000)) {
    const seen = lookGuard(oc, account, ownerId);
    if (seen.ok || (seen.shut && !talk) || Date.now() >= until) return seen;
  }
}
