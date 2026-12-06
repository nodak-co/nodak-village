"""cut.py — 동작 띠(_raw/<key>-<동작>-<방향>.png)를 덩어리 기준으로 잘라 <작업폴더>/cut/<동작>-<방향>-<i>.png + meta json.
격자 등분 금지(칸이 고르게 안 그려진다). 배경 빼기·구멍 판정은 spritelib."""
import os, json
import numpy as np
from PIL import Image
from scipy import ndimage as ndi
from spritelib import SpriteError, key, split, fix_holes, greenish, pick_bg
from prompts import ACT_INFO, NFRAMES, ORDER
from base import _fill_ids


def cut_strip(cfg, P, act, d, n):
    name = f'{act}-{d}'; src = P.strip(act, d); info_a = ACT_INFO[act]
    raw = np.asarray(Image.open(src).convert('RGBA'))
    despill = pick_bg(cfg, quiet=True) == 'green' and not info_a.get('green_prop')     # 캐릭터·소품에 초록이 있으면 초록 깎기 안 함
    al, rgb, st = key(raw, despill=despill)
    attach = float(cfg['attach'].get(name, cfg['attach'].get(act, info_a.get('attach', 40))))
    masks, ground, info = split(al, n, attach)
    print(f'{name}: 바탕 {st["mode"]} {st["bg"]} · 가장자리 번짐 깎음 {st["spill_fixed"]}px · 덩어리 {info["blobs"]}개, 큰 {n}개 {info["big"]}, 그 다음 {info["next"]} · 초록기 {st["green_before"]}→{st["green_after"]}px'
          + (f' · 버린 조각(px,거리) {info["dropped"]} — 소품이 잘렸으면 char.json attach 를 키울 것(지금 {attach:g})' if info['dropped'] else ''))
    if info['extra_big']: print(f'  !! {n + 1}번째 덩어리도 큼 = 칸이 {n}개보다 더 그려진 듯 → 원본 띠를 보고 --redo {name}')
    if info['small_frame']: print(f'  !! 큰 {n}개 중 유난히 작은 것이 있음 = 칸이 모자라거나 둘이 붙은 듯 → 원본 띠를 보고 --redo {name}')
    meta = []
    for k, m in enumerate(masks):
        alpha = np.where(m, al, 0); ys, xs = np.where(alpha > 0); y0, y1, x0, x1 = ys.min(), ys.max() + 1, xs.min(), xs.max() + 1
        al_c = alpha[y0:y1, x0:x1].copy(); rgb_c = rgb[y0:y1, x0:x1].copy()
        filled, gaps = fix_holes(al_c, rgb_c, st['raw_k'] is not None, cfg['outline'], _fill_ids(cfg, f'{name}-{k}'))
        semi_in = int((ndi.binary_erosion(al_c >= 0.5, iterations=4) & (al_c < 0.9)).sum())
        out = np.dstack([np.clip(rgb_c, 0, 255), al_c * 255]).astype(np.uint8)
        Image.fromarray(out, 'RGBA').save(f'{P.cut}/{name}-{k}.png')
        meta.append(dict(i=k, w=int(x1 - x0), h=int(y1 - y0), lift=int(ground - y1), filled=len(filled), filled_px=sum(filled), gaps=gaps, semi_in=semi_in,
                         green=greenish(rgb_c, al_c), mode=st['mode'], extra_big=info['extra_big'], small_frame=info['small_frame'], dropped=info['dropped']))
        print(f'  {name}-{k}: {x1 - x0}x{y1 - y0} lift={ground - y1} 몸속구멍 {len(filled)}개 {sum(filled)}px→메움 · 닫힌 투명칸(틈) {len(gaps)}개 '
              + str(['#%d %dpx @(%d,%d)' % (g['id'], g['px'], g['x'], g['y']) for g in gaps]) + f' · 속살 반투명 {semi_in}px')
    json.dump(meta, open(f'{P.cut}/{name}.json', 'w'))
    return meta


def cut_all(cfg, P):
    """_raw 에 있는 이 캐릭터의 띠를 전부 다시 자른다(몇 초면 끝나고, char.json 을 고친 것이 바로 반영된다)."""
    done, bad = [], []
    for f in os.listdir(P.cut):                      # 지난번 조각 치움(띠를 지웠는데 프레임이 남는 것 막기)
        if f.endswith(('.png', '.json')): os.remove(os.path.join(P.cut, f))
    for name in ORDER:
        act, d = name.split('-')
        if not os.path.exists(P.strip(act, d)): continue
        if cfg['stance'] == 'quadruped' and ACT_INFO[act].get('biped_only'):
            print(f'{name}: 네 발 캐릭터라 건너뜀(띠가 있어도 안 씀)'); continue
        try: cut_strip(cfg, P, act, d, NFRAMES[name]); done.append(name)
        except SpriteError as e: print(f'{name}: 실패 — {e}'); bad.append(name)
    if not done: raise SpriteError(f'자를 띠가 없음: {P.raw}/{cfg["key"]}-<동작>-<방향>.png (먼저 gen)')
    return done, bad
