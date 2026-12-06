#!/usr/bin/env python3
"""sprite.py — 캐릭터 움직임 스프라이트 파이프라인(nodak-sprite). 단계마다 한 명령, 이미 된 것은 건너뛴다.

  sprite.py init   <key> --name 한글이름 --sheet 시트.png [--sheet 둘째.png] [--stance quadruped]
  sprite.py turn   <key> [--redo turn] [--dry-run]          서 있는 턴어라운드 → 기본 스프라이트 4장
  sprite.py gen    <key> --pack walk|basic|full [--redo walk-left[,sit-front]] [--dry-run]   동작 띠 그리기(codex)
  sprite.py cut    <key>                                    자르기 + 크기·발끝 정렬 + index.json
  sprite.py verify <key>                                    숫자 검사 + 검토판 + 방향 확인판
  sprite.py flip   <key> turn | <동작-방향>                  방향이 반대로 그려진 그림을 제자리에서 뒤집기

<key> 자리에 char.json 경로를 줘도 된다. 공통: --out <폴더>(기본 ~/nodak-walk/sprite). 작업 폴더는 SPRITE_WORK(기본 ~/nodak-walk/work)/<key>/"""
import sys, os, json, time, shutil, argparse, subprocess
from concurrent.futures import ThreadPoolExecutor

HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import numpy as np
from PIL import Image
import spritelib as L
import prompts as PR
import base as B


def _load(c):
    cfg = L.load_cfg(c); PR.configure(cfg); return cfg


def _codex(P, name, prompt, refs, dry):
    """그림 한 장: 프롬프트 파일을 쓰고 codex-gen.sh 를 부른다. 성공하면 새 그림 경로, 실패하면 None"""
    pf = f'{P.gen}/{name}.prompt.txt'; log = f'{P.gen}/{name}.log'; new = f'{P.gen}/{name}.new.png'
    open(pf, 'w').write(prompt)
    cmd = ['bash', f'{HERE}/codex-gen.sh', new, log, pf] + refs
    if dry:
        print(f'[dry-run] {name}: 프롬프트 {pf} ({len(prompt)}자) · 기준 그림 {refs}'); return None
    tries = 1 + int(os.environ.get('SPRITE_RETRY', '1'))
    for t in range(tries):
        t0 = time.time(); r = subprocess.run(cmd, stdin=subprocess.DEVNULL, capture_output=True, text=True)
        msg = (r.stdout.strip().splitlines() or [''])[0]
        print(f'  {name}: {msg} · {time.time() - t0:.0f}초', flush=True)
        if r.returncode == 0 and os.path.exists(new): return new
        if t + 1 < tries: print(f'  {name}: 60초 쉬고 다시 시도(429·세션 멈춤 대비)', flush=True); time.sleep(60)
    print('    ' + '\n    '.join(r.stdout.strip().splitlines()[-5:]))
    return None


def _accept(P, name, new, dest, want_bg):
    """새 그림을 검사하고 제자리에 넣는다. 흰·종이색 바탕이면 넣지 않는다."""
    a = np.asarray(Image.open(new).convert('RGBA')); h, w = a.shape[:2]
    if (a[..., 3] > 250).mean() < 0.9: got = '투명(codex 가 처음부터 투명으로 줌 — 그대로 씀)'
    else:
        try: got = L.bg_mode(a[..., :3].astype(float))
        except L.SpriteError as e:
            rej = f'{P.gen}/{name}.rejected.png'; shutil.move(new, rej); print(f'  {name}: 버림 — {e} (그림은 {rej})'); return False
        if got != want_bg: got += f' (시킨 색은 {want_bg} — 뺄 수는 있으나 캐릭터에 그 색이 있으면 뚫린다. 검토판에서 확인)'
    if os.path.exists(dest): shutil.move(dest, f'{P.prev}/{os.path.basename(dest)[:-4]}-prev{time.strftime("%H%M%S")}.png')
    shutil.move(new, dest); print(f'  {name}: 저장 {dest} {w}x{h} 바탕 {got}'); return True


def cmd_init(a):
    p = L.cfg_path(a.char)
    if os.path.exists(p): sys.exit(f'이미 있음: {p} (고쳐 쓰면 된다)')
    sheets = [os.path.abspath(os.path.expanduser(s)) for s in a.sheet]
    for s in sheets:
        if not os.path.exists(s): sys.exit(f'시트 없음: {s}')
    if not sheets: print('시트 없이 만듦 — has_base(이미 있는 앞·옆·뒤 3장)를 꼭 채울 것')
    os.makedirs(os.path.dirname(p), exist_ok=True)
    cfg = dict(key=os.path.basename(os.path.dirname(p)) if os.path.basename(p) == 'char.json' else a.char, name=a.name, stance=a.stance, sheet=sheets,
               look='TODO: 시트를 직접 보고 영어 한 문단. SKILL.md 「look 에 꼭 적을 것」 순서대로',
               style='TODO: 그림체 한 줄(영어). SKILL.md 예시에서 골라 고칠 것', outline=False, has_base=None, bg='auto')
    json.dump(cfg, open(p, 'w'), ensure_ascii=False, indent=2)
    print(f'만듦: {p}')
    if sheets:
        g, m = L.sheet_colors(sheets)
        print(f'시트 색: 진한 초록 {g:.2f}% · 진한 마젠타 {m:.2f}% → 배경색 자동은 {"마젠타" if g > 0.4 else "초록"} (시트를 직접 보고 초록 옷·소품이 있는데 초록으로 나왔으면 "bg": "magenta")')
    print('다음: 시트를 열어 보고 look·style·outline 을 채운 뒤  sprite.py turn ' + a.char)


def cmd_turn(a):
    cfg = _load(a.char); P = L.paths(cfg, a.out); redo = 'turn' in a.redo; bg = L.pick_bg(cfg)
    if cfg['has_base']:
        print('has_base: 턴어라운드를 그리지 않고 있는 3장을 씀'); B.from_images(cfg, P, force=redo)
    else:
        if redo and os.path.exists(P.turn) and not a.dry_run: shutil.move(P.turn, f'{P.prev}/{cfg["key"]}-turn-prev{time.strftime("%H%M%S")}.png')
        fresh = not os.path.exists(P.turn)
        if fresh:
            new = _codex(P, f'{cfg["key"]}-turn', PR.turn_prompt(cfg, bg), cfg['sheet'], a.dry_run)
            if a.dry_run: return
            if not new or not _accept(P, f'{cfg["key"]}-turn', new, P.turn, bg): sys.exit('턴어라운드 실패 — 로그를 보고 다시 turn')
        else: print(f'턴어라운드 있음(건너뜀): {P.turn}')
        have = all(os.path.exists(P.base(d)) and os.path.getmtime(P.base(d)) >= os.path.getmtime(P.turn) for d in L.DIRS + ['right'])
        if fresh or redo or not have or os.path.getmtime(cfg['_path']) > os.path.getmtime(P.base('front')): B.cut_turn(cfg, P)
        else: print('기본 스프라이트 있음(건너뜀)')
    import verify as V
    dv = f'{P.work}/direction-{cfg["key"]}.jpg'; V.direction_sheet(cfg, P, dv)
    print(f'방향 확인판 {dv}\n!! 지금 열어 볼 것: ① LEFT 칸이 왼쪽(←)을 보는가 ② 얼굴·옷·그림체가 시트와 같은가 ③ 서 있는 자세가 맞는가(두 발/네 발).'
          f'\n   옆모습만 반대면  sprite.py flip {a.char} turn ,  얼굴·자세가 다르면  sprite.py turn {a.char} --redo turn')


def cmd_gen(a):
    cfg = _load(a.char); P = L.paths(cfg, a.out)
    if not os.path.exists(P.turn): sys.exit(f'턴어라운드 없음: {P.turn} (먼저 turn)')
    pack = a.pack or (None if a.redo else cfg.get('pack', 'walk'))
    items, skipped = PR.pack_items(pack, cfg['stance']) if pack else ([], [])
    allitems = {f'{x}-{d}': (x, d, n) for x, d, n in PR.FULL}
    for r in a.redo:
        if r not in allitems: sys.exit(f'--redo {r}: 모르는 이름. 쓸 수 있는 것: {", ".join(allitems)}')
        if allitems[r] not in items: items.append(allitems[r])
    for x, d, n in skipped: print(f'{x}-{d}: 네 발 캐릭터라 건너뜀(물 주기·수확은 두 발 동작)')
    todo = []
    for x, d, n in items:
        name = f'{x}-{d}'
        if os.path.exists(P.strip(x, d)) and name not in a.redo: print(f'{name}: 있음(건너뜀)'); continue
        todo.append((x, d, n))
    if not todo: print('그릴 것 없음. 다음: sprite.py cut ' + a.char); return
    print(f'그릴 띠 {len(todo)}장(두 장씩 동시에, 한 장 1~3분): {[f"{x}-{d}" for x, d, n in todo]}', flush=True)
    refs = [P.turn] + cfg['sheet']
    # 방향 연쇄(sprite-gen directional chain): 걷기는 옆(walk-left)을 기준 줄로 먼저 그리고, 나머지 방향은 그 줄을 걸음 리듬 참고로 붙여 그린다
    chain = cfg.get('walk_chain', PR.NFRAMES.get('walk-left') == 8)
    basis = P.strip('walk', 'left')

    def one(it):
        x, d, n = it; name = f'{cfg["key"]}-{x}-{d}'; bg = L.strip_bg(cfg, x)
        g = chain and x == 'walk' and d != 'left' and os.path.exists(basis)
        new = _codex(P, name, PR.strip_prompt(cfg, x, d, n, bg, gait_ref=g), refs + ([basis] if g else []), a.dry_run)
        return bool(new) and _accept(P, name, new, P.strip(x, d), bg)
    first = [t for t in todo if chain and t[:2] == ('walk', 'left')]
    rest = [t for t in todo if t not in first]
    res_first = [one(t) for t in first]
    if first: print('  기준 줄 walk-left 를 먼저 그렸다 — 나머지 걷기는 이 줄을 리듬 참고로 붙인다', flush=True)
    with ThreadPoolExecutor(max_workers=1 if a.dry_run else 2) as ex: res = res_first + list(ex.map(one, rest))
    todo = first + rest
    if a.dry_run: return
    fail = [f'{x}-{d}' for (x, d, n), ok in zip(todo, res) if not ok]
    print(f'그림 {sum(res)}장 성공' + (f', 실패 {fail} — 같은 명령을 다시 돌리면 실패한 것만 다시 그린다' if fail else '') + f'\n다음: sprite.py cut {a.char}')
    if fail: sys.exit(1)


def cmd_cut(a):
    import cut as C, place as PL
    cfg = _load(a.char); P = L.paths(cfg, a.out)
    done, bad = C.cut_all(cfg, P); entry, warn = PL.place(cfg, P)
    print(f'자른 띠 {len(done)}장' + (f' · 못 자른 띠 {bad} → gen --redo' if bad else '') + f'\n다음: sprite.py verify {a.char}')
    if bad: sys.exit(1)


def cmd_verify(a):
    import verify as V
    cfg = _load(a.char); P = L.paths(cfg, a.out)
    if V.verify(cfg, P): sys.exit(1)


def cmd_flip(a):
    cfg = _load(a.char); P = L.paths(cfg, a.out)
    if a.what == 'turn':
        if cfg['has_base']: sys.exit('has_base 캐릭터는 원본 left 그림을 직접 뒤집어 넣을 것')
        B.flip_figures(P.turn, 3, [1], P.prev); B.cut_turn(cfg, P)
        import verify as V
        dv = f'{P.work}/direction-{cfg["key"]}.jpg'; V.direction_sheet(cfg, P, dv)
        print(f'방향 확인판 다시 만듦: {dv} — 열어서 LEFT 칸이 왼쪽을 보는지 확인. 이미 그린 동작 띠가 있으면 그것들은 옛 방향 기준이니 확인판에서 같이 볼 것')
    else:
        if a.what not in PR.NFRAMES: sys.exit(f'모르는 이름: {a.what}')
        x, d = a.what.split('-')
        if not os.path.exists(P.strip(x, d)): sys.exit(f'띠 없음: {P.strip(x, d)}')
        B.flip_figures(P.strip(x, d), PR.NFRAMES[a.what], list(range(PR.NFRAMES[a.what])), P.prev)
        print(f'다음: sprite.py cut {a.char}')


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest='cmd', required=True)
    def add(name, fn, **kw):
        s = sub.add_parser(name, **kw); s.add_argument('char', help='<key> 또는 char.json 경로'); s.set_defaults(fn=fn)
        s.add_argument('--out', default=None, help='출력 폴더(기본 ~/nodak-walk/sprite)'); return s
    s = add('init', cmd_init); s.add_argument('--name', required=True); s.add_argument('--sheet', action='append', default=[]); s.add_argument('--stance', default='biped', choices=['biped', 'quadruped'])
    for name, fn in (('turn', cmd_turn), ('gen', cmd_gen)):
        s = add(name, fn); s.add_argument('--redo', action='append', default=[]); s.add_argument('--dry-run', action='store_true')
        if name == 'gen': s.add_argument('--pack', choices=list(PR.PACKS))
    add('cut', cmd_cut); add('verify', cmd_verify)
    s = add('flip', cmd_flip); s.add_argument('what', help='turn 또는 <동작-방향>')
    a = ap.parse_args()
    if hasattr(a, 'redo'): a.redo = [y for x in a.redo for y in x.split(',') if y]
    try: a.fn(a)
    except L.SpriteError as e: sys.exit(f'멈춤: {e}')


if __name__ == '__main__':
    main()
