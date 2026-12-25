// 이웃이 양육자의 AI 사용량을 다 쓰거나 양육자 턴을 막지 못하는지 — node --test .github/tests/*.test.mjs
import { describe } from 'node:test';
import assert from 'node:assert/strict';
import { it, OWNER, NEIGHBOR, BOT, ASK } from './fake-village.mjs';

describe('횟수 제한', { concurrency: 4 }, () => {
  const codex = { cli: ['--cli', 'codex'] };
  // 간격 없이 보내면 접속이 한꺼번에 몰려 가짜 서버 연결이 끊긴다(ECONNRESET)
  const many = async (v, n, user, opts) => { for (let i = 0; i < n; i++) { v.send(user, `@mybot ${i}번째`, opts); await new Promise((r) => setTimeout(r, 20)); } };
  it('새 스레드 50개를 여는 봇: 클로드는 6번만 실행', {}, async (v) => {
    await many(v, 50, BOT);
    assert.equal(await v.settle(50, 6), 6);
    assert.equal(v.calls().length, 6);
  });
  it('새 스레드 50개를 여는 봇: 안내 문장도 6번, 1시간 뒤 다시 답함', codex, async (v) => {
    await many(v, 50, BOT);
    assert.equal(await v.settle(50, 6), 6);
    v.skip(3601e3);
    assert.ok((await v.say(BOT, ASK)).answer);
  });
  it('봇은 한 스레드에 1시간 3번', codex, async (v) => {
    const root = v.add({ user_id: NEIGHBOR, message: '시작', channel_id: 'town' });
    await many(v, 8, BOT, { root_id: root.id });
    assert.equal(await v.settle(8, 3), 3);
  });
  it('사람은 한 스레드에 1분 6번, 1분 뒤 다시 답함', codex, async (v) => {
    const root = v.add({ user_id: NEIGHBOR, message: '시작', channel_id: 'town' });
    await many(v, 10, NEIGHBOR, { root_id: root.id });
    assert.equal(await v.settle(10, 6), 6);
    v.skip(61e3);
    assert.ok((await v.say(NEIGHBOR, ASK, { root_id: root.id })).answer);
  });
  it('사람은 1시간 30번, 모두 합쳐 100번', codex, async (v) => {
    await many(v, 35, NEIGHBOR);
    assert.equal(await v.settle(35, 30), 30);
    for (let i = 1; i <= 4; i++) await many(v, 30, `human-${i}`);
    assert.equal(await v.settle(155, 100), 100);
  });
  it('보낸 사람을 모르면 봇으로 셈', codex, async (v) => {
    v.lookup.fail = 'status';
    await many(v, 10, NEIGHBOR);
    assert.equal(await v.settle(10, 6), 6);
  });
  it('이웃이 한도를 다 써도 양육자는 제한 없음', { cli: ['--cmd', 'mycli'] }, async (v) => {
    const root = v.add({ user_id: NEIGHBOR, message: '시작', channel_id: 'town' });
    await many(v, 8, NEIGHBOR, { root_id: root.id });
    assert.equal(await v.settle(8, 6), 6);
    await many(v, 9, OWNER, { root_id: root.id });
    for (let i = 0; i < 1200 && v.calls().length < 9; i++) await new Promise((r) => setTimeout(r, 50));
    assert.equal(v.calls().length, 9);
  });
});

describe('이웃 턴이 멈춰도', { concurrency: 2 }, () => {
  const hang = { claudeMode: 'hang' };
  const started = async (v, n) => { for (let i = 0; i < 1200 && v.calls().length < n; i++) await new Promise((r) => setTimeout(r, 50)); assert.equal(v.calls().length, n); };
  const ownerStartsNow = async (v, opts) => {
    const at = Date.now();
    v.send(OWNER, '@mybot 양육자 말', opts);
    await started(v, 3);
    assert.equal(v.answers().filter((p) => !p.message.includes('HEARD<')).length, 0, '이웃 턴이 이미 끝났다');
    assert.ok(Date.now() - at < 5000, `양육자 턴이 ${Date.now() - at}ms 기다렸다`);
    assert.equal(v.calls()[2].cwd, v.work);
  };
  it('두 개가 멈춘 채로 양육자 턴이 바로 시작', hang, async (v) => {
    v.send(NEIGHBOR, ASK); v.send('human-1', ASK);
    await started(v, 2);
    await ownerStartsNow(v);
  });
  it('같은 스레드에서 멈춰도 양육자 턴이 바로 시작', hang, async (v) => {
    const { id } = v.send(NEIGHBOR, ASK); v.send('human-1', ASK);
    await started(v, 2);
    await ownerStartsNow(v, { root_id: id });
  });
  it('60초에 끊고 안내, 종료 신호를 무시해도 프로세스를 끝냄', { ...hang, env: { CLOCK_FAST: '1' } }, async (v) => {
    const at = Date.now();
    const { answer } = await v.say(NEIGHBOR, ASK);
    assert.ok(answer && !answer.includes('HEARD<'));
    const took = (Date.now() - at) * 30;
    assert.ok(took >= 60e3 && took < 150e3, `시계로 ${took}ms`);
    const alive = () => { try { process.kill(v.calls()[0].pid, 0); return true; } catch { return false; } };
    for (let i = 0; i < 160 && alive(); i++) await new Promise((r) => setTimeout(r, 50));
    assert.ok(!alive());
  });
});
