// 헤르메스의 매터모스트 설정 읽기 — switch.mjs·connect.mjs 가 같이 쓴다
import fs from 'node:fs';
import path from 'node:path';

/** run(...) = hermes 명령. 안 정한 칸은 빈 글자, 헤르메스가 설정을 못 읽으면 던진다 */
export const makeGet = (run) => (k, ...how) => { try { return run('config', 'get', k, ...how).trim(); } catch (e) { if (/not set/i.test(String(e.stderr))) return ''; throw e; } };

/** 매터모스트 칸이 놓일 수 있는 자리 모두에서 그 이름으로 적힌 값들 (빈 값은 뺀다). group_allowed_chats 에 적힌 채널은 헤르메스가 명단을 안 보고 모두 들이고, token·url 은 .env 보다 먼저 쓴다 */
export function mattermostSettings(get, home) {
  const blocks = ['mattermost', 'platforms.mattermost', 'gateway.mattermost', 'gateway.platforms.mattermost'].map((k) => JSON.parse(get(k, '--json') || '{}'));
  let old = '{}'; try { old = fs.readFileSync(path.join(home, 'gateway.json'), 'utf8'); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  blocks.push(JSON.parse(old || '{}').platforms?.mattermost);
  return (k) => blocks.flatMap((b) => [b?.[k], b?.extra?.[k]]).flat().filter((v) => v !== undefined && v !== null && String(v).trim() && String(v).trim() !== '[]');
}
