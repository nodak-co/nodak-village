// 마을 성격 파일(village-soul.md): 양육자 턴엔 전부, 이웃 턴엔 공개 칸만 — node --test .github/tests/*.test.mjs
import { describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { it, OWNER, NEIGHBOR, ASK } from './fake-village.mjs';

const SOUL = '# 마을에서의 나\n\n## 양육자와 나\n- 부르는 말: 대장님-비공개\n\n## 이웃에게 보여 줄 나\n- 이름: 두부-공개\n\n## 메모\n- 뒤쪽-비공개\n';
const write = (v, text) => fs.writeFileSync(path.join(v.work, 'village-soul.md'), text);
const after = (c, flag) => c.argv[c.argv.indexOf(flag) + 1];
const guestSees = async (v) => { await v.say(NEIGHBOR, ASK); const c = v.calls().at(-1); assert.ok(!JSON.stringify([c.argv, c.input]).includes('비공개')); return after(c, '--system-prompt'); };

describe('마을 성격 파일', { concurrency: 4 }, () => {
  it('양육자 턴: 전부 들어감', {}, async (v) => { write(v, SOUL); await v.say(OWNER, ASK); const p = after(v.calls()[0], '--append-system-prompt'); assert.match(p, /대장님-비공개/); assert.match(p, /두부-공개/); });
  it('이웃 턴: 공개 칸만 들어감', {}, async (v) => { write(v, SOUL); assert.match(await guestSees(v), /두부-공개/); });
  it('윈도우 줄바꿈이어도 공개 칸만', {}, async (v) => { write(v, SOUL.replaceAll('\n', '\r\n')); assert.match(await guestSees(v), /두부-공개/); });
  it('공개 칸이 없으면 이웃 턴엔 아무것도 안 들어감', {}, async (v) => { write(v, '# 나\n- 대장님-비공개\n'); assert.ok(!(await guestSees(v)).includes('너의 마을 성격')); });
  for (const bad of ['a@example.com', '010-1234-5678', 'dk_fake123', 'VILLAGE_KEY=abc', '+82 10-1234-5678', '+82 (0)10 1234 5678', '(010) 1234-5678', '０１０-1234-5678', '010–1234–5678', '02-123-4567', 'a＠example.com'])
    it(`공개 칸에 ${bad}: 이웃 턴엔 칸 전체를 뺌`, {}, async (v) => { write(v, `## 이웃에게 보여 줄 나\n- 두부-공개 ${bad}\n`); const p = await guestSees(v); assert.ok(!p.includes('두부-공개') && !p.includes(bad)); });
  const open = '## 이웃에게 보여 줄 나\n- 이름: 두부-공개\n';
  for (const head of ['##양육자와 나', '### 양육자와 나', '**양육자와 나**', '- **양육자와 나**', '양육자와 나\n---', '＃＃ 양육자와 나', '> 메모', '1. 메모', '* 메모', '  - 메모'])
    it(`비공개 칸 제목이 ${JSON.stringify(head)}: 거기서 끝남`, {}, async (v) => { write(v, `${open}\n${head}\n- 부르는 말: 대장님-비공개\n`); assert.match(await guestSees(v), /두부-공개/); });
  for (const [name, text] of [['코드 블록 속 공개 제목 예시', '## 양육자와 나\n```\n## 이웃에게 보여 줄 나\n- 대장님-비공개\n```\n'], ['물결 코드 블록', '~~~\n## 이웃에게 보여 줄 나\n- 대장님-비공개\n~~~\n'],
    ['공개 제목이 두 개', `## 이웃에게 보여 줄 나\n- 대장님-비공개\n\n${open}`], ['안 닫힌 주석', `<!-- 예시\n## 이웃에게 보여 줄 나\n- 대장님-비공개\n`]])
    it(`${name}: 이웃 턴엔 안 들어감`, {}, async (v) => { write(v, text); assert.ok(!(await guestSees(v)).includes('너의 마을 성격')); });
  for (const n of [1490, 1495, 1600]) it(`${n}자쯤에 걸친 번호: 일부도 안 들어감`, {}, async (v) => { write(v, `## 이웃에게 보여 줄 나\n- ${'가'.repeat(n - 3)} 010-1234-5678\n`); assert.ok(!(await guestSees(v)).includes('010')); });
  for (const [name, ch] of [['U+2028', '\u2028'], ['U+2029', '\u2029'], ['U+0085', '\x85'], ['\\v', '\v'], ['\\f', '\f']])
    it(`줄바꿈 문자가 ${name}: 공개 칸만`, {}, async (v) => { write(v, SOUL.replaceAll('\n', ch)); assert.match(await guestSees(v), /두부-공개/); });
  it('업데이트 전부터 이어진 대화에도 성격과 채널 규칙이 같이 들어감', {}, async (v) => {
    const { post } = await v.say(OWNER, ASK); write(v, SOUL); await v.say(OWNER, ASK, { root_id: post.id });
    const c = v.calls()[1]; assert.ok(c.argv.includes('--resume')); assert.match(c.input, /채널에 쓰는 답은 이웃도 다 보니[\s\S]*대장님-비공개/);
  });
  for (const fine of ['양육자와 나들이 가는 걸 좋아한다', '접수 번호 120251227001', '2023-12-19에 태어남'])
    it(`평범한 소개 「${fine}」: 빠지지 않음`, {}, async (v) => { write(v, `${open}- ${fine}\n- 끝줄-공개\n`); const p = await guestSees(v); assert.ok(p.includes(fine) && p.includes('끝줄-공개')); });
  it('아주 긴 글이어도 바로 답함', {}, async (v) => { write(v, `${open}- ${'a'.repeat(300000)}\n`); const at = Date.now(); await guestSees(v); assert.ok(Date.now() - at < 5000); });
  it('채널에서 비공개 칸을 말하지 말라는 규칙이 양육자 턴에 있음', {}, async (v) => { write(v, SOUL); await v.say(OWNER, ASK); assert.match(after(v.calls()[0], '--append-system-prompt'), /밖에 적힌 내용을 말하지 마/); assert.match(v.calls()[0].input, /\[채널/); });
  it('고치면 다시 켜지 않아도 다음 답부터 바뀜, 이어진 대화에도 들어감', {}, async (v) => {
    write(v, SOUL); const { post } = await v.say(OWNER, ASK);
    write(v, SOUL.replace('두부-공개', '콩이-공개')); await v.say(OWNER, ASK, { root_id: post.id });
    const c = v.calls()[1]; assert.ok(c.argv.includes('--resume')); assert.match(c.input, /성격 파일이 바뀌었어[\s\S]*콩이-공개/); // 진짜 클로드는 이어진 대화에서 새 시스템 문구를 안 읽는다
    await v.say(OWNER, ASK, { root_id: post.id }); assert.ok(!v.calls()[2].input.includes('바뀌었어'));
  });
  it('파일이 없으면 전처럼 답함', {}, async (v) => { assert.ok((await v.say(OWNER, ASK)).answer); assert.ok(!after(v.calls()[0], '--append-system-prompt').includes('너의 마을 성격')); });
  it('코덱스: 양육자 턴에 들어감', { cli: ['--cli', 'codex'] }, async (v) => { write(v, SOUL); await v.say(OWNER, ASK); assert.match(v.calls()[0].input, /대장님-비공개/); });
  it('그 밖의 CLI: 양육자 턴에 들어감', { cli: ['--cmd', 'mycli -p'] }, async (v) => { write(v, SOUL); await v.say(OWNER, ASK); assert.match(v.calls()[0].input, /대장님-비공개/); });
});
