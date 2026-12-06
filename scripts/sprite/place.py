"""place.py — 잘라 둔 프레임을 기본 스프라이트와 같은 크기로 맞추고, 한 캐릭터의 전 프레임을 같은 캔버스에
발끝 같은 줄·가로 기준점 가운데로 놓아 <out>/anim/<key>/ 에 저장하고 index.json 에 이 캐릭터 항목을 합쳐 넣는다.

크기 맞춤(띠마다 배율 하나 — 띠 안의 프레임끼리 상대 크기는 그린 그대로):
- 걷기 = 서 있는 키 → 프레임 키(가운데값)가 같은 방향 기본 스프라이트 키와 같게
- 그 밖 = 같은 방향 걷기와 '재는 값'이 같게. 재는 값은
    두 발, 네 발 앞·뒤: 실루엣 머리폭(위쪽 head_frac 안에서 가장 넓은 줄)
    네 발 옆: 실루엣 넓이의 제곱근(옆모습은 머리가 한쪽 끝에 붙어 머리폭을 줄 단위로 못 잰다)
가로 기준: 두 발 = 머리 가운데(팔·소품이 튀어나와도 몸이 안 밀림) / 네 발 = 몸통 가운데(꼬리·다리 뺀 덩어리 bbox)"""
import os, json
import numpy as np
from PIL import Image
from spritelib import SpriteError, DIRS, PAD, head_sil, core_center, sil_area, char_height, guess_head_frac, merge_index, load_rgba
from prompts import ACT_INFO, ORDER
from stand import add_stand


def _measure(cfg, rgba, d, top):
    if cfg['stance'] == 'quadruped' and d == 'left': return sil_area(rgba) ** 0.5
    return head_sil(rgba, top, pct=float(cfg.get('head_pct', 85)), sym=d in ('front', 'back'))


def _is_head(cfg, d):
    return not (cfg['stance'] == 'quadruped' and d == 'left')


def _anchor(cfg, rgba, d, top):
    if cfg['stance'] == 'quadruped': return core_center(rgba)
    return head_sil(rgba, top, center=True, pct=float(cfg.get('head_pct', 85)), sym=d in ('front', 'back'))


def place(cfg, P):
    for d in DIRS:
        if not os.path.exists(P.base(d)): raise SpriteError(f'기본 스프라이트 없음: {P.base(d)} (먼저 turn)')
    base = {d: load_rgba(P.base(d)) for d in DIRS}
    top = float(cfg.get('head_frac') or guess_head_frac(base['front']))
    refh = {d: char_height(base[d]) for d in DIRS}; refm = {d: _measure(cfg, base[d], d, top) for d in DIRS}
    print(f'기준: 기본 스프라이트 키 {refh} · 머리 비율 head_frac {top:.2f}' + ('' if cfg.get('head_frac') else '(자동)') + f' · 재는 값 {dict((d, round(v)) for d, v in refm.items())}')
    strips, walk, warn = [], {}, []
    for name in ORDER:
        if not os.path.exists(f'{P.cut}/{name}.json'): continue
        act, d = name.split('-'); info = ACT_INFO[act]; meta = json.load(open(f'{P.cut}/{name}.json'))
        frames = [Image.open(f'{P.cut}/{name}-{m["i"]}.png') for m in meta]
        ms = [_measure(cfg, np.asarray(f), d, top) for f in frames]
        mm = float(ms[-1] if info.get('measure_last') else np.median(ms))      # 숙인 프레임이 있는 동작(수확)은 마지막(선) 프레임 값
        hmed = float(np.median([m['h'] for m in meta])); sc_h = refh.get(d, refh['front']) / (meta[-1]['h'] if info.get('measure_last') else hmed)
        if act == 'walk':
            sc = refh.get(d, refh['front']) / hmed; walk[d] = (sc, mm); how = '키'
            big = mm * sc / refm.get(d, refm['front']) - 1; hs = [m['h'] for m in meta]; hsp = (max(hs) - min(hs)) / hmed
            if abs(big) > 0.06: warn.append(f'{name}: 키를 맞추니 {"머리" if _is_head(cfg, d) else "몸"}가 기본 그림보다 {big:+.0%} = 다리가 {"짧게" if big > 0 else "길게"} 그려진 듯 → 검토판에서 기본 그림과 비교, 어긋나면 gen --redo {name}')
            if hsp > 0.03: warn.append(f'{name}: 걷기 프레임끼리 키가 {hsp:.0%} 다름(걸을 때 머리가 오르내림) → 심하면 gen --redo {name}')
        elif d in walk: sc = walk[d][0] * walk[d][1] / mm; how = '걷기와 같은 값'
        else: sc = refm.get(d, refm['front']) / mm; how = '기본 그림과 같은 값'
        mul = float(cfg['scale'].get(name, 1)); sc *= mul
        spread = (max(ms) - min(ms)) / float(np.median(ms))
        note = ''
        if act != 'walk' and info.get('standing') and (cfg['stance'] == 'biped' or act == 'run'):
            diff = sc / mul / sc_h - 1; note = f' · 키 기준이면 {sc_h:.3f}({diff:+.0%})'
            if abs(diff) > 0.08: warn.append(f'{name}: 재는 값 기준 배율과 키 기준 배율이 {diff:+.0%} 다름 → 검토판에서 걷기와 머리 크기 비교, 어긋나면 char.json "scale": {{"{name}": {sc_h / (sc / mul):.2f}}}')
        if spread > 0.15 and not info.get('measure_last'): warn.append(f'{name}: 프레임끼리 재는 값이 {spread:.0%} 벌어짐(팔·소품이 머리 옆으로 나왔거나 크기가 다르게 그려짐) → 검토판 확인')
        out = []
        for f, m in zip(frames, meta):
            g = f.resize((round(f.width * sc), round(f.height * sc)), Image.LANCZOS)
            out.append(dict(img=g, lift=round(m['lift'] * sc) if info.get('air') else 0, cx=float(_anchor(cfg, np.asarray(g), d, top))))   # 공중 프레임만 뜬 높이 유지
        if cfg['stance'] == 'quadruped' and d == 'left':      # 꼬리 뿌리가 깎기에서 남는 프레임만 bbox 가 길어져 가운데가 프레임마다 ±20px 흔들린다
            fx = [core_center(np.asarray(o['img']), front=True) for o in out]      # → 머리 앞 끝 + 띠 안에서 같은 거리(가운데값)
            k = float(np.median([o['cx'] - x for o, x in zip(out, fx)]))
            for o, x in zip(out, fx): o['cx'] = x + k
        strips.append((name, out))
        print(f'{name}: 배율 {sc:.3f}({how}' + (f' ×{mul:g}' if mul != 1 else '') + f') 재는 값 {[round(x) for x in ms]} 편차 {spread:.0%}{note}')
    if not strips: raise SpriteError('놓을 프레임이 없음(먼저 cut)')
    W = max(max(max(o['cx'], o['img'].width - o['cx']) for o in s[1]) for s in strips) * 2 + 2 * PAD
    H = max(max(o['img'].height + o['lift'] for o in s[1]) for s in strips) + 2 * PAD
    W, H = int(np.ceil(W / 2) * 2), int(np.ceil(H / 2) * 2)
    made = set(); feet = []; acts = {}
    for name, out in strips:
        act, d = name.split('-')
        for i, o in enumerate(out):
            cv = Image.new('RGBA', (W, H), (0, 0, 0, 0))
            cv.alpha_composite(o['img'], (round(W / 2 - o['cx']), H - PAD - o['lift'] - o['img'].height))
            fn = f'{name}-{i}.png'; cv.save(f'{P.frames}/{fn}'); made.add(fn)
            if not o['lift']:
                rows = np.where((np.asarray(cv)[..., 3] > 127).any(axis=1))[0]; feet.append(H - 1 - int(rows[-1]))
        a = acts.setdefault(act, dict(dirs=[], n=len(out))); a['dirs'].append(d)
        if a['n'] != len(out): warn.append(f'{act}: 방향마다 칸 수가 다름')
    sd = add_stand(P.frames, P.base, cfg['stance'], acts.get('walk', {}).get('n', 4))      # 서 있는 모습도 같은 캔버스·같은 기준점으로(걷다 멈출 때 안 튀게)
    if sd: acts['stand'] = dict(dirs=sd, n=1); made.update(f'stand-{d}-0.png' for d in sd)
    stale = sorted(f for f in os.listdir(P.frames) if f.endswith('.png') and f not in made)
    if stale: warn.append(f'{P.frames} 에 이번에 안 만든 옛 프레임 {len(stale)}장이 남아 있음(캔버스가 다를 수 있음): {stale[:6]}{"…" if len(stale) > 6 else ""} — 필요 없으면 직접 치울 것')
    foot = PAD      # 발끝 줄 = 프레임 bbox 아랫변이 놓이는 자리(캔버스 아래에서 PAD px). 불투명 칸으로 재면 줄인 그림 끝줄이 옅어 1px 더 나올 수 있다
    feet_m = int(np.median(feet)) if feet else PAD
    entry = dict(name=cfg['name'], stance=cfg['stance'], base=int(Image.open(P.base('front')).height), cw=W, ch=H, foot=foot, acts=acts)
    others = merge_index(P.index, cfg['key'], entry)
    print(f'캔버스 {W}x{H} · 발끝 줄 아래에서 {foot}px(불투명 칸으로 재면 {feet_m}px) · 프레임 {len(made)}장 → {P.frames}')
    print(f'index.json: "{cfg["key"]}" 갱신, 다른 캐릭터 {others or "없음"} 그대로 → {P.index}')
    print('  ' + json.dumps({cfg['key']: entry}, ensure_ascii=False))
    for w in warn: print('  !! ' + w)
    return entry, warn
