// 오픈클로 봇의 이웃 보호 — 마을 계정 문을 양육자에게만 열고, 이웃 대화는 도구 없는 플러그인(openclaw-guest)에 맡긴다.
// connect.mjs(새로 붙일 때)와 guard.mjs(이미 붙은 봇)가 같이 쓴다.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { agentsOf, otherAccounts } from './openclaw-guest/index.mjs';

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

/** 되돌릴 때 쓸 원래 값 (없던 칸은 빠진다) */
export const doorOf = (account) => Object.fromEntries(Object.keys(lockFor('')).filter((k) => account?.[k] !== undefined).map((k) => [k, account[k]]));

/** 설정 한 칸. 안 적힌 칸은 undefined, 못 읽으면 멈춘다 — 못 읽은 걸 「없음」으로 보면 열린 계정을 놓친다 */
export function readConfig(oc, key) {
  try { return JSON.parse(oc(['config', 'get', key, '--json'])); }
  catch (e) { if (/Config path (is valid but unset|not found)/i.test(`${e.stdout ?? ''}${e.stderr ?? ''}`)) return undefined; throw e; }
}

/** 이 봇이 같은 서버에 다른 이름으로도 붙어 있으면 그 이름과 양육자가 할 일. 없으면 null. 우리가 끄거나 지우지 않는다 */
export function twins(oc, opts) {
  let config, accounts;
  try {
    config = { channels: { mattermost: readConfig(oc, 'channels.mattermost') }, bindings: readConfig(oc, 'bindings'), agents: readConfig(oc, 'agents') };
    accounts = otherAccounts(config, opts);
  }
  catch { return { error: '오픈클로 설정을 못 읽어서 아무것도 안 바꿨어. openclaw config validate 로 확인하고 다시 해 줘.' }; }
  return accounts.length ? { error: twinError(accounts), accounts, shared: accounts.filter((a) => agentsOf(config, a).size > 1) } : null;
}
export const twinError = (accounts) => `이 봇이 같은 매터모스트에 다른 계정 이름으로도 붙어 있어: ${accounts.join(', ')}. 그쪽이 열려 있으면 이웃도 도구를 쓸 수 있어서 이웃 보호가 켜졌다고 할 수 없어. 양육자에게 보여 주고 references/mattermost-guard.md 의 「다른 이름으로도 붙어 있을 때」대로 해 줘.`;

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
  let step = '설정 검증 실패라 안 바꿨어';
  try {
    oc(['config', 'patch', '--stdin', '--dry-run'], { input });
    step = '설정을 넣다가 오류가 났어. 바뀌었는지 openclaw config get 으로 확인해 줘';
    oc(['config', 'patch', '--stdin'], { input });
    return null;
  } catch (e) {
    const detail = String(e.stderr || e);
    // 이웃 답을 만드는 중이면 오픈클로가 저장만 하고, 그 답이 끝나면(길어야 1분) 스스로 적용한다
    return detail.includes('config.patch saved but deferred') ? null : { error: step, detail };
  }
}

/** plugins 칸에 더할 것. before 는 처음 잠글 때 값만 남긴다(플러그인을 못 깔았을 때도). drop = 지울 옛 계정 이름 */
export function guestPlugins(getJson, account, before, drop = []) {
  const saved = getJson(`plugins.entries.${PLUGIN}.config.accounts`) ?? {};
  const kept = [account, ...drop].map((k) => saved[k]).find(Boolean); // 이름을 바꿔도 이어받는다
  const allow = getJson('plugins.allow');
  return {
    entries: { [PLUGIN]: {
      enabled: true, llm: { allowAgentIdOverride: true }, // 이 봇의 에이전트가 쓰는 모델로 답하려고
      config: { accounts: { ...Object.fromEntries(drop.map((k) => [k, null])), [account]: kept ?? { before } } },
    } },
    ...(Array.isArray(allow) && !allow.includes(PLUGIN) ? { allow: [...allow, PLUGIN] } : {}),
  };
}

/** 켜져 있는 게이트웨이에게 직접 묻는다: 문이 닫혔고 이웃 말을 듣고 있나 (게이트웨이가 다시 뜰 수 있어 최대 3분) */
export async function guestReady(oc, account) {
  let state = null;
  for (const until = Date.now() + 180e3; Date.now() < until; await sleep(3000)) {
    try { state = JSON.parse(oc(['gateway', 'call', `${PLUGIN}.status`, '--json']))[account] ?? null; } catch { state = null; }
    if (state?.closed && state.listening) return { ok: true };
  }
  return { ok: false, state };
}
