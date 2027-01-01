// 헤르메스의 매터모스트 설정 읽기 — switch.mjs·connect.mjs 가 같이 쓴다
import fs from 'node:fs';
import path from 'node:path';

/** run(...) = hermes 명령. 안 정한 칸은 빈 글자, 헤르메스가 설정을 못 읽으면 던진다 */
export const makeGet = (run) => (k, ...how) => { try { return run('config', 'get', k, ...how).trim(); } catch (e) { if (/not set/i.test(String(e.stderr))) return ''; throw e; } };

/** 허용 명단 한 칸을 헤르메스와 똑같이 읽는다: 쉼표로 나눈 글자나 JSON 배열(["ID1","ID2"]). 어느 쪽도 아닌 모양이면 null — 부르는 쪽이 멈춘다 */
export function people(value) {
  const v = String(value ?? '').trim();
  let ids = v.split(',');
  if (/[[\]{}"'`\\]/.test(v)) {
    try { ids = JSON.parse(v); } catch { return null; }
    if (!Array.isArray(ids) || ids.some((x) => typeof x !== 'string' && !Number.isSafeInteger(x))) return null;
  }
  return ids.map((x) => String(x).trim()).filter(Boolean);
}

/** 매터모스트 칸이 놓일 수 있는 자리 모두에서 그 이름으로 적힌 값들 (빈 값은 뺀다). group_allowed_chats 에 적힌 채널은 헤르메스가 명단을 안 보고 모두 들이고, token·url 은 .env 보다 먼저 쓴다 */
export function mattermostSettings(get, home) {
  const blocks = ['mattermost', 'platforms.mattermost', 'gateway.mattermost', 'gateway.platforms.mattermost'].map((k) => JSON.parse(get(k, '--json', '--raw') || '{}')); // --raw 가 없으면 헤르메스가 토큰을 가려서 줘 같은 토큰도 달라 보인다. 원문은 비교에만 쓰고 화면에 내지 않는다
  let old = '{}'; try { old = fs.readFileSync(path.join(home, 'gateway.json'), 'utf8'); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  blocks.push(JSON.parse(old || '{}').platforms?.mattermost);
  return (k) => blocks.flatMap((b) => [b?.[k], b?.extra?.[k]]).flat().filter((v) => v !== undefined && v !== null && String(v).trim() && String(v).trim() !== '[]');
}
