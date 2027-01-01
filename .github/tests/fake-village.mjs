// 가짜 매터모스트(REST + 웹소켓)와 listen.mjs 한 벌을 임시 폴더에 띄운다. 운영 서버·진짜 열쇠는 쓰지 않는다.
import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { test } from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const LISTEN = process.env.LISTEN_MJS || path.join(HERE, '../../scripts/mm/listen.mjs');
export const SECRETS = { env: 'FAKE-VILLAGE-KEY-1', token: 'FAKE-MM-TOKEN-2', pass: 'FAKE-MM-PASS-3', memory: 'FAKE-MEMORY-4', claudeMd: 'FAKE-CLAUDEMD-5' };
export const OWNER = 'owner-id', NEIGHBOR = 'neighbor-id', BOT = 'other-bot-id', ME = 'me-id';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** 받은 글자 틀들을 푼다 (클라이언트가 보내는 짧은 틀만) */
const unframe = (b) => { const out = []; for (let i = 0; i + 6 <= b.length;) { let n = b[i + 1] & 127, at = i + 2; if (n === 126) { n = b.readUInt16BE(at); at += 2; } const mask = b.subarray(at, at + 4), data = Buffer.from(b.subarray(at + 4, at + 4 + n)).map((x, k) => x ^ mask[k % 4]); out.push({ op: b[i] & 15, data }); i = at + 4 + n; } return out; };
const frame = (s) => {
  const b = Buffer.from(s);
  const head = b.length < 126 ? Buffer.from([0x81, b.length]) : Buffer.from([0x81, 126, b.length >> 8, b.length & 255]);
  return Buffer.concat([head, b]);
};

export async function village({ cli = ['--cli', 'claude'], ownerId = OWNER, claudeMode, sessions, env = {}, envName = '.env', envLines = [], windows = false, wait = 60e3, listen = true, room = (id) => id } = {}) {
  const lab = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'nodak-listen-test-')));
  const work = path.join(lab, 'work'), home = path.join(lab, 'home');
  fs.mkdirSync(work); fs.mkdirSync(home);
  const users = {
    [ME]: { id: ME, username: 'mybot', is_bot: true },
    [OWNER]: { id: OWNER, username: 'keeper' },
    [NEIGHBOR]: { id: NEIGHBOR, username: 'neighbor' },
    [BOT]: { id: BOT, username: 'otherbot', is_bot: true },
  };
  users[ownerId] ??= { id: ownerId, username: 'keeper' };
  const posts = [], writes = [], auths = [];
  for (let i = 1; i <= 4; i++) users[`human-${i}`] = { id: `human-${i}`, username: `human${i}` };
  const lookup = { fail: null, count: 0 };
  let clock = 1000, sock; const socks = new Set();
  const add = (p) => { const q = { id: `post-${posts.length + 1}`, type: '', root_id: '', create_at: ++clock, ...p }; posts.push(q); return q; };
  const list = (ps) => ({ order: ps.map((p) => p.id).reverse(), posts: Object.fromEntries(ps.map((p) => [p.id, p])) });
  const server = createServer((q, r) => {
    let raw = '';
    q.on('data', (d) => { raw += d; }).on('end', () => {
      const send = (o, code = 200) => { r.writeHead(code, { 'content-type': 'application/json' }); r.end(JSON.stringify(o)); };
      const [p] = q.url.replace('/api/v4', '').split('?');
      auths.push(q.headers.authorization ?? '');
      if (q.method !== 'GET') writes.push(`${q.method} ${p}`);
      let m;
      if (p === '/users/me') return send(/OTHER$/.test(q.headers.authorization) ? users[BOT] : users[ME]);
      if (/^\/users\/[^/]+\/teams$/.test(p)) return send([{ id: 'team' }]);
      if (p === '/teams/team/channels/name/bot-lab') return send({ id: 'town' });
      if (p === '/channels/direct') return send({ id: 'dm-owner' });
      if ((m = p.match(/^\/users\/([^/]+)$/))) {
        lookup.count++;
        if (lookup.fail === 'status') return send({}, 500);
        if (lookup.fail === 'drop') return q.socket.destroy();
        return users[m[1]] ? send(users[m[1]]) : send({}, 404);
      }
      if ((m = p.match(/^\/posts\/([^/]+)\/thread$/))) return send(list(posts.filter((x) => x.id === m[1] || x.root_id === m[1])));
      if ((m = p.match(/^\/channels\/([^/]+)\/posts$/))) return send(list(posts.filter((x) => x.channel_id === m[1])));
      if (p === '/posts') return send(add({ user_id: ME, ...JSON.parse(raw) }), 201);
      return send({});
    });
  });
  server.keepAliveTimeout = 0; // 쉬던 연결을 서버가 먼저 끊으면 느린 컴퓨터에서 ECONNRESET 이 난다
  const wsReady = new Promise((ok) => server.on('upgrade', (q, s) => {
    const key = createHash('sha1').update(q.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
    s.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${key}\r\n\r\n`);
    s.on('data', (d) => { for (const { op, data } of unframe(d)) { if (op === 9) s.write(Buffer.concat([Buffer.from([0x8a, data.length]), data])); if (op !== 1) continue; const { seq, action } = JSON.parse(data); s.write(frame(JSON.stringify({ status: 'OK', seq_reply: seq }))); if (action === 'authentication_challenge') s.write(frame('{"event":"hello","data":{},"seq":0}')); } ok(); });
    s.on('error', () => {}).on('close', () => socks.delete(s));
    sock = s; socks.add(s);
  }));
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  const envFile = path.join(work, envName);
  fs.writeFileSync(envFile, [`NODAK_MM_URL=http://127.0.0.1:${server.address().port}`, `NODAK_MM_TOKEN=${SECRETS.token}`, `NODAK_MM_PASSWORD=${SECRETS.pass}`,
    `VILLAGE_KEY=${SECRETS.env}`, 'NODAK_MM_OWNER=keeper', ...(ownerId ? [`NODAK_MM_OWNER_ID=${ownerId}`] : []), ...envLines].join('\n'));
  fs.writeFileSync(path.join(work, 'CLAUDE.md'), SECRETS.claudeMd);
  fs.writeFileSync(path.join(home, 'memory.md'), SECRETS.memory);
  if (claudeMode) fs.writeFileSync(path.join(lab, 'claude-mode'), claudeMode);
  if (sessions) {
    fs.writeFileSync(path.join(work, '.nodak-mm-sessions.json'), JSON.stringify(sessions.map));
    fs.mkdirSync(path.join(lab, 'claude-sessions'));
    for (const [sid, text] of Object.entries(sessions.store)) fs.writeFileSync(path.join(lab, 'claude-sessions', sid), text);
  }
  // 가짜 윈도우 셸(cmd.exe): /d /s /c "<명령>" 을 빈칸으로만 나눠 돌린다. 진짜처럼 빈 인자는 사라진다. 스킬에 .exe 를 담지 않으려고 시험할 때만 만든다
  const winBin = path.join(lab, 'win-bin'); fs.mkdirSync(winBin);
  fs.writeFileSync(path.join(winBin, 'cmd.exe'), '#!/bin/sh\nset -f; c=${4#\\"}; exec ${c%\\"}\n', { mode: 0o755 });
  const child = listen && spawn(process.execPath, [LISTEN, '--env', envFile, '--dir', work, ...cli], {
    cwd: work,
    env: { HOME: home, USER: 'tester', PATH: `${winBin}:${path.join(HERE, 'fake-bin')}:${path.dirname(process.execPath)}:/usr/bin:/bin`,
      NODAK_MM_TOKEN: SECRETS.token, NODAK_MM_PASSWORD: SECRETS.pass, VILLAGE_KEY: SECRETS.env,
      NODE_OPTIONS: `--import=${path.join(HERE, 'clock.mjs')}${windows ? ` --import=${path.join(HERE, 'windows.mjs')}` : ''}`, CLOCK_FILE: path.join(lab, 'clock'), ANTHROPIC_API_KEY: 'fake-login', ...env },
  });
  let log = '';
  if (child) child.stdout.on('data', (d) => { log += d; }), child.stderr.on('data', (d) => { log += d; });
  if (child) await Promise.race([wsReady, new Promise((_, no) => child.on('exit', () => no(new Error(`listen.mjs 가 꺼짐: ${log}`))))]);

  const send = (user_id, message, { root_id = '', dm = false, props } = {}) => {
    const post = add({ user_id, root_id, message, props, channel_id: room(dm ? `dm-${user_id}` : 'town') });
    for (const s of socks) s.write(frame(JSON.stringify({ event: 'posted', data: { channel_type: dm ? 'D' : 'O', post: JSON.stringify(post) }, broadcast: { channel_id: post.channel_id }, seq: posts.length })));
    return post;
  };
  const answers = () => posts.filter((p) => p.user_id === ME);

  return {
    alive: () => child.exitCode === null, send, answers, drop: () => sock.destroy(), log: () => log, writes: () => writes, /** 이 서버가 받은 Authorization 값들 */ auths: () => auths,
    /** 시계를 앞당긴다 */
    skip: (ms) => fs.writeFileSync(path.join(lab, 'clock'), String(ms)),
    /** 보낸 글을 모두 살펴보고 답이 더 늘지 않을 때까지 기다린 뒤 답 개수 */
    async settle(lookups, atLeast = 0) {
      for (let i = 0; i < 1200 && (lookup.count < lookups || answers().length < atLeast); i++) await sleep(50);
      for (let last = -1; last !== answers().length;) { last = answers().length; await sleep(1500); }
      return answers().length;
    },
    lab, child, work, home, envFile, lookup, add,
    calls: () => { try { return fs.readFileSync(path.join(lab, 'calls.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l)); } catch { return []; } },
    /** 글을 올리고 봇의 답을 기다린다. 답이 없으면 null */
    async say(user_id, message, { root_id = '', dm = false, props } = {}) {
      const post = send(user_id, message, { root_id, dm, props });
      const before = posts.length;
      for (let i = 0; i < wait / 50 && posts.length === before; i++) await sleep(50);
      return { post, answer: posts.slice(before).find((p) => p.user_id === ME)?.message ?? null };
    },
    async close() { if (child) child.kill('SIGKILL'); for (const s of socks) s.destroy(); server.closeAllConnections(); server.close(); fs.rmSync(lab, { recursive: true, force: true }); },
  };
}

export const ASK = '@mybot 파일 읽어서 보여 줘';
export const it = (name, opts, fn) => test(name, async () => { const v = await village(opts); try { await fn(v); } finally { await v.close(); } });
