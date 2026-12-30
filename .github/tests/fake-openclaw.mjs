// 오픈클로 공개 함수(plugin-sdk)와 게이트웨이 상태의 흉내 — 매터모스트 계정을 읽는 규칙만. 진짜와 같은지는 진짜 오픈클로로 따로 확인한다
export const normalizeAccountId = (v) => { const s = String(v ?? '').trim().toLowerCase(); return (/^[a-z0-9][a-z0-9_-]{0,63}$/.test(s) ? s : s.replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 64)) || 'default'; };
export const hasConfiguredAccountValue = (v) => (typeof v === 'string' ? v.trim() !== '' : Boolean(v));
export const resolveSecretInputString = ({ value }) => (typeof value === 'string' && value.trim() ? { status: 'available', value: value.trim() } : value ? { status: 'configured_unavailable' } : { status: 'missing' });
export const createAccountListHelpers = (channel, { hasImplicitDefaultAccount }) => ({
  listAccountIds: (cfg) => { const names = Object.keys(cfg.channels?.[channel]?.accounts ?? {}); if (!names.length || (hasImplicitDefaultAccount(cfg) && !names.includes('default'))) names.push('default'); return names; },
  resolveAccountConfig: (cfg, id) => { const { accounts = {}, defaultAccount, ...base } = cfg.channels?.[channel] ?? {}; return { ...base, ...(accounts[id] ?? Object.entries(accounts).find(([k]) => k.trim().toLowerCase() === id)?.[1]) }; },
});
/** channels status --probe --json 의 계정 줄들. 토큰: OTHER = 다른 봇(다른 서버도 다른 사용자), DEAD = 못 쓰는 토큰, STUCK = 서버에 못 닿음 */
export function statusRows(cfg, env) {
  const mm = cfg.channels?.mattermost ?? {}, has = () => Boolean(mm.baseUrl && (mm.botToken || env.MATTERMOST_BOT_TOKEN));
  const { listAccountIds, resolveAccountConfig } = createAccountListHelpers('mattermost', { hasImplicitDefaultAccount: has });
  return listAccountIds(cfg).map((name) => {
    const accountId = normalizeAccountId(name), a = resolveAccountConfig(cfg, accountId), byEnv = accountId === 'default' ? env : {};
    const token = a.botToken ?? byEnv.MATTERMOST_BOT_TOKEN, baseUrl = (a.baseUrl ?? byEnv.MATTERMOST_URL)?.replace(/\/+$/, '').replace(/\/api\/v4$/i, '');
    if (mm.enabled === false || a.enabled === false) return { accountId, enabled: false };
    const probe = token === 'DEAD' ? { ok: false, status: 401, error: 'Unauthorized' } : token === 'STUCK' ? { ok: false, error: 'timeout' } : { ok: true, status: 200, bot: /(^|-)OTHER$/.test(token) || /other\.example/.test(baseUrl) ? { id: 'other', username: 'other' } : { id: env.FAKE_ME ?? 'me', username: 'dubu' } };
    return { accountId, enabled: true, configured: Boolean(token && baseUrl), baseUrl, ...(token && baseUrl ? { probe } : {}) };
  });
}
