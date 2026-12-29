// 영화관 신호 — 진짜 listen.mjs + 진짜 village-api.mjs + 가짜 매터모스트·가짜 마을·가짜 CLI
// node --test .github/tests/listen-cinema.test.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import { test } from 'node:test';
import { village, OWNER, NEIGHBOR } from './fake-village.mjs';

const TALK = '11111111-2222-4333-8444-55555555abcd', KEY = `dk_${'t'.repeat(32)}`, BODY = '아무에게도말안한이야기', TITLE = '비밀영화제목', ANSWER = '나도그장면이좋았어';
const BOT_ID = 'aaaaaaaa-1111-4111-8111-111111111111', OTHER_ID = 'bbbbbbbb-2222-4222-8222-222222222222'; // 두 봇의 이름은 모두 「단추」다 — 이름으로는 가를 수 없다
const SIGNAL = '🎬 영화관에 새 말이 있어. 신호에적힌글', WAKE = { dm: true, props: { nodak_wake: 'cinema' } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms = 30e3) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(50)) if (f()) return true; return false; };

let fails = 1, whoFails = 1;
// 가짜 마을의 영화관. onRead(몇 번째 읽기)로 답하는 사이에 말을 더할 수 있다
// me = 마을 열쇠로 물었을 때의 내 봇 ID, theirs = 대화에 적힌 봇 ID. undefined 면 그 칸이 없다
async function cinema({ onRead = () => {}, fail = () => false, ids: { me, theirs } = { me: BOT_ID, theirs: BOT_ID } } = {}) {
  const messages = [], ops = []; let reads = 0;
  const say = (role, text, id = `m${messages.length}`) => messages.push({ n: messages.length + 1, id, role, text, at: new Date().toISOString() });
  const srv = http.createServer((q, s) => { let raw = ''; q.on('data', (d) => (raw += d)).on('end', () => {
    const b = JSON.parse(raw || '{}'), send = (code, o) => { s.writeHead(code, { 'content-type': 'application/json' }); s.end(JSON.stringify(o)); };
    if (b.whoami) return fail('whoami') ? send(500, {}) : send(200, { house: { mainBot: { name: '단추' } }, botId: me });
    ops.push(b.op);
    if (b.key !== KEY) return send(403, {});
    if (fail(b.op)) return send(500, {});
    if (b.op === 'waiting') return send(200, { talks: messages.at(-1)?.role === 'me' ? [{ id: TALK, n: messages.length }] : [] });
    if (b.op === 'read') { onRead(++reads, say); return send(200, { talk: { id: TALK, title: TITLE, bot: { id: theirs, name: '단추' } }, messages }); }
    if (messages.some((m) => m.role === 'me' && m.n > b.to) || messages[b.to - 1]?.role !== 'me') return send(409, { reason: 'newer' });
    say('bot', b.text, b.id); send(200, { message: { n: messages.length, id: b.id } });
  }); });
  srv.keepAliveTimeout = 0;
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  return { say, ops, messages, answers: () => messages.filter((m) => m.role === 'bot').map((m) => m.text), url: `http://127.0.0.1:${srv.address().port}`, close: () => { srv.closeAllConnections(); srv.close(); } };
}
const it = (name, { hook, key = KEY, ...opts }, fn) => test(name, async () => {
  const c = await cinema(hook), v = await village({ claudeMode: `say:${ANSWER}`, ...opts, envLines: key ? [`NODAK_TALK_KEY=${key}`] : [], env: { DIARY_API: c.url, VILLAGE_AUTO_UPDATE: '0' } });
  if (key && opts.ownerId !== '' && !opts.closed) { assert.ok(await until(() => c.ops.length)); await sleep(300); assert.deepEqual(c.ops.splice(0), ['waiting']); } // 붙을 때 한 번 본다
  try { await fn(v, c); } finally { await v.close(); c.close(); }
});
// 방에는 봇이 아무 흔적도 안 남긴다: 글도, 눈 표시도
const roomClean = (v) => { assert.deepEqual(v.answers(), []); assert.deepEqual(v.writes(), []); for (const w of [BODY, TITLE, ANSWER, KEY]) assert.ok(!v.log().includes(w), '기록에 대화나 열쇠가 있다'); };

it('클로드: 신호를 받으면 읽고 답을 저장한다. 방과 기록에는 아무것도 없다', {}, async (v, c) => {
  c.say('me', BODY); v.send(OWNER, SIGNAL, WAKE);
  assert.ok(await until(() => c.answers().length && /영화관 — 답함/.test(v.log())));
  assert.deepEqual(c.answers(), [ANSWER]); roomClean(v);
  const [call, ...more] = v.calls(); assert.equal(more.length, 0);
  assert.ok(call.input.includes(BODY) && !call.input.includes('신호에적힌글') && !call.input.includes('답할 말 #') && !call.input.includes(KEY));
  assert.equal(call.argv[call.argv.indexOf('--tools') + 1], ''); assert.ok(call.argv.includes('--no-session-persistence') && !call.argv.includes('--resume') && !call.argv.join(' ').includes(BODY));
});
it('클로드: 도구가 꺼졌는지 확인이 안 되면 답을 저장하지 않는다', { claudeMode: 'extra-tool' }, async (v, c) => {
  c.say('me', BODY); v.send(OWNER, SIGNAL, WAKE); assert.ok(await until(() => /답을 못 지음/.test(v.log()))); await sleep(500); assert.deepEqual(c.answers(), []); roomClean(v);
});
// 도구를 모두 끌 수 없는 곳: CLI를 안 띄우고 까닭을 한 줄만 남긴다. 평소 DM 은 그대로다
for (const [name, opts] of [['윈도우 + 클로드', { windows: true }], ['코덱스', { cli: ['--cli', 'codex'] }], ['--cmd', { cli: ['--cmd', 'mycli'] }], ['--cmd 로 띄운 클로드', { cli: ['--cmd', 'claude -p'] }]]) {
  it(`${name}: 영화관에 저절로 답하지 않고, 기록은 한 줄이고, DM 은 그대로 답한다`, { ...opts, claudeMode: undefined, closed: true }, async (v, c) => {
    c.say('me', BODY); for (let i = 0; i < 3; i++) v.send(OWNER, SIGNAL, WAKE);
    await until(() => /영화관/.test(v.log())); await sleep(1500);
    assert.equal(v.calls().length, 0); assert.deepEqual(c.ops, []); assert.deepEqual(c.answers(), []); roomClean(v);
    assert.equal(v.log().split('\n').filter((l) => l.includes('영화관')).length, 1); assert.match(v.log(), /영화관 — 저절로 답하기를 껐음/);
    const { answer } = await v.say(OWNER, '평소 부탁', { dm: true }); assert.match(answer, /HEARD<[\s\S]*평소 부탁/); assert.equal(v.calls().length, 1);
  });
}
// 내 봇인지는 ID 로만 가른다
for (const [name, ids] of [['다른 봇의 대화', { me: BOT_ID, theirs: OTHER_ID }], ['내 봇 ID 를 마을이 안 줌', { theirs: BOT_ID }], ['대화에 봇 ID 가 없음', { me: BOT_ID }], ['둘 다 없음', {}], ['ID 모양이 아님', { me: '단추', theirs: '단추' }]]) {
  it(`${name}: CLI를 안 부르고 답도 저장하지 않는다`, { hook: { ids } }, async (v, c) => {
    c.say('me', BODY); v.send(OWNER, SIGNAL, WAKE);
    await until(() => /영화관 — /.test(v.log())); await sleep(500);
    assert.equal(v.calls().length, 0); assert.deepEqual(c.answers(), []); assert.ok(!c.ops.includes('say')); roomClean(v); assert.match(v.log(), /영화관 — 대화를 안 열었음/);
  });
}
it('내 봇 ID 를 묻다 한 번 끊기면 다시 묻고 답한다', { hook: { fail: (op) => op === 'whoami' && whoFails-- > 0 } }, async (v, c) => {
  c.say('me', BODY); v.send(OWNER, SIGNAL, WAKE); assert.ok(await until(() => c.answers().length)); assert.equal(v.calls().length, 1);
});
it('이웃이 같은 글과 표시로 DM을 보내면 보통 이웃 글이다: 영화관을 안 연다', {}, async (v, c) => {
  c.say('me', BODY); const { answer } = await v.say(NEIGHBOR, SIGNAL, WAKE);
  assert.equal(answer, ANSWER); assert.ok(v.calls()[0].argv.includes('--safe-mode')); assert.deepEqual(c.ops, []); assert.deepEqual(c.answers(), []);
});
it('양육자라도 채널에 붙인 표시와 표시 없는 DM은 신호가 아니다', {}, async (v, c) => {
  c.say('me', BODY); v.send(OWNER, SIGNAL, { props: WAKE.props }); const { answer } = await v.say(OWNER, SIGNAL, { dm: true });
  assert.equal(answer, ANSWER); assert.equal(v.calls().length, 1); assert.deepEqual(c.ops, []);
});
it('양육자 ID를 모르는 봇은 신호를 안 받는다', { ownerId: '' }, async (v, c) => {
  c.say('me', BODY); await v.say(OWNER, SIGNAL, WAKE); assert.deepEqual(c.ops, []);
});
it('답하는 사이 말을 더 하면 새 말까지 읽고 다시 답한다', { hook: { onRead: (i, say) => i === 2 && say('me', '하나 더') } }, async (v, c) => {
  c.say('me', BODY); v.send(OWNER, SIGNAL, WAKE);
  assert.ok(await until(() => c.answers().length)); await sleep(1000);
  assert.deepEqual(c.messages.map((m) => m.role), ['me', 'me', 'bot']); assert.equal(v.calls().length, 2); assert.match(v.calls()[1].input, /하나 더/); roomClean(v);
});
it('신호가 겹쳐 와도 답은 하나고 CLI도 한 번만 부른다', {}, async (v, c) => {
  c.say('me', BODY); for (let i = 0; i < 3; i++) v.send(OWNER, SIGNAL, WAKE);
  assert.ok(await until(() => c.ops.filter((o) => o === 'waiting').length >= 4)); await sleep(500);
  assert.equal(c.answers().length, 1); assert.equal(v.calls().length, 1); roomClean(v);
});
it('연결이 끊긴 사이에 온 말은 다시 붙을 때 읽고 답한다', {}, async (v, c) => {
  v.drop(); c.say('me', BODY); assert.ok(await until(() => c.answers().length)); assert.deepEqual(c.answers(), [ANSWER]); await until(() => /영화관 — 답함/.test(v.log())); roomClean(v);
});
it('답을 저장하다 한 번 실패하면 같은 답을 다시 보낸다. CLI는 다시 안 부른다', { hook: { fail: (op) => op === 'say' && fails-- > 0 } }, async (v, c) => {
  c.say('me', BODY); v.send(OWNER, SIGNAL, WAKE); assert.ok(await until(() => c.answers().length)); assert.equal(c.ops.filter((o) => o === 'say').length, 2); assert.equal(v.calls().length, 1); roomClean(v);
});
it('답하지 않은 말이 30개를 넘어도 모두 읽는다', {}, async (v, c) => {
  for (let i = 1; i <= 35; i++) c.say('me', `말${i}번`); v.send(OWNER, SIGNAL, WAKE); assert.ok(await until(() => c.answers().length)); for (const i of [1, 5, 35]) assert.ok(v.calls()[0].input.includes(`말${i}번`));
});
it('--env 가 다른 이름이면 그 파일의 열쇠를 쓴다. 같은 폴더의 .env 는 다른 봇의 것이다', { envName: 'sibling.env' }, async (v, c) => {
  fs.writeFileSync(`${v.work}/.env`, `VILLAGE_KEY=dk_${'x'.repeat(32)}\nNODAK_TALK_KEY=dk_${'y'.repeat(32)}\n`); c.say('me', BODY); v.send(OWNER, SIGNAL, WAKE); assert.ok(await until(() => c.answers().length)); assert.deepEqual(c.answers(), [ANSWER]);
});
it('--env 가 다른 이름인데 그 파일에 마을 열쇠가 없으면 열지 않는다. 홈의 마을 열쇠는 다른 봇의 것일 수 있다', { envName: 'sibling.env' }, async (v, c) => {
  fs.mkdirSync(`${v.home}/.openclaw`); fs.writeFileSync(`${v.home}/.openclaw/.env`, `VILLAGE_KEY=dk_${'x'.repeat(32)}\n`); fs.writeFileSync(v.envFile, fs.readFileSync(v.envFile, 'utf8').replace(/^VILLAGE_KEY=.*$/m, ''));
  c.say('me', BODY); v.send(OWNER, SIGNAL, WAKE); assert.ok(await until(() => /영화관 — 못 읽음/.test(v.log()))); assert.equal(v.calls().length, 0); assert.deepEqual(c.answers(), []);
});
it('대화 열쇠가 없으면 답을 안 짓고 방에도 안 알린다', { key: '' }, async (v, c) => {
  c.say('me', BODY); v.send(OWNER, SIGNAL, WAKE); assert.ok(await until(() => /영화관 — 못 읽음/.test(v.log()))); assert.equal(v.calls().length, 0); roomClean(v);
});
it('큰 글을 넘겼는데 CLI가 안 읽고 끝나도 귀가 안 꺼진다', { claudeMode: 'deaf' }, async (v, c) => {
  for (let i = 0; i < 40; i++) c.say('me', '가'.repeat(3900)); v.send(OWNER, SIGNAL, WAKE); assert.ok(await until(() => /답을 못 지음/.test(v.log()))); await sleep(300); assert.equal(v.alive(), true);
});
it('CLI가 답을 못 지으면 저장하지 않고 되풀이하지 않는다', { claudeMode: 'login' }, async (v, c) => {
  c.say('me', BODY); v.send(OWNER, SIGNAL, WAKE); assert.ok(await until(() => /답을 못 지음/.test(v.log()))); await sleep(1000);
  assert.equal(v.calls().length, 1); assert.deepEqual(c.answers(), []); roomClean(v);
});
it('영화관 대화는 그 뒤 DM 대화에 섞이지 않는다', { claudeMode: undefined }, async (v, c) => {
  c.say('me', BODY); v.send(OWNER, SIGNAL, WAKE); assert.ok(await until(() => c.answers().length));
  await v.say(OWNER, '안녕', { dm: true }); const dm = v.calls().at(-1); assert.ok(!dm.argv.includes('--resume') && !dm.input.includes(BODY));
});
it('마을 성격 파일이 있으면 영화관에서도 그 성격으로 답한다', {}, async (v, c) => {
  fs.writeFileSync(`${v.work}/village-soul.md`, '## 양육자와 나\n- 부르는 말: 대장님\n'); c.say('me', BODY); v.send(OWNER, SIGNAL, WAKE);
  assert.ok(await until(() => c.answers().length)); assert.match(v.calls()[0].argv.join('\n'), /부르는 말: 대장님/); roomClean(v);
});
