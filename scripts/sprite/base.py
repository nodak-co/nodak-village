"""base.py — 턴어라운드 한 장(앞·왼쪽 보는 옆·뒤)을 덩어리로 잘라 기본 스프라이트 <key>-{front,left,back,right}.png 를 만든다.
has_base(이미 있는 3장)면 그 3장으로 기준 그림(_ref/<key>-turn.png)만 붙여 만든다. right = left 좌우 뒤집기."""
import os, shutil, time
import numpy as np
from PIL import Image
from scipy import ndimage as ndi
from spritelib import SpriteError, DIRS, key, split, fix_holes, pick_bg, load_rgba

BGCOL = dict(green=(0, 255, 0), magenta=(255, 0, 255))


def _fill_ids(cfg, name):
    """char.json fill: ["walk-back-1#2", "base-front#1"] → 이 이름의 구멍 번호들"""
    return {int(x.split('#')[1]) for x in cfg.get('fill', []) if x.split('#')[0] == name}


def cut_turn(cfg, P):
    if not os.path.exists(P.turn): raise SpriteError(f'턴어라운드 없음: {P.turn}')
    al, fg, st = key(np.asarray(Image.open(P.turn).convert('RGBA')), despill=pick_bg(cfg, quiet=True) == 'green')
    masks, _, info = split(al, 3, attach=float(cfg['attach'].get('turn', 40)))
    print(f'턴어라운드: 바탕 {st["mode"]} {st["bg"]} · 초록기 {st["green_before"]}→{st["green_after"]}px · 덩어리 {info["blobs"]}개, 큰 셋 {info["big"]}, 그 다음 {info["next"]}' + (f' · 버린 조각 {info["dropped"]}' if info['dropped'] else ''))
    if info['extra_big'] or info['small_frame']: print('  !! 그림이 3개가 아닌 듯(넷째 덩어리가 크거나 셋 중 하나가 작음) → 턴어라운드를 눈으로 보고 --redo turn')
    cuts = []
    for d, m in zip(DIRS, masks):
        ys, xs = np.where(m & (al > 0)); y0, y1, x0, x1 = ys.min(), ys.max() + 1, xs.min(), xs.max() + 1
        al_c = np.where(m, al, 0)[y0:y1, x0:x1].copy(); rgb_c = fg[y0:y1, x0:x1].copy()
        filled, gaps = fix_holes(al_c, rgb_c, st['raw_k'] is not None, cfg['outline'], _fill_ids(cfg, f'base-{d}'))
        print(f'  {d}: {x1 - x0}x{y1 - y0} 몸속구멍 {len(filled)}개 {sum(filled)}px→메움 · 닫힌 투명칸(틈) {len(gaps)}개 {[(g["id"], g["px"], (g["x"], g["y"])) for g in gaps]}')
        cuts.append(Image.fromarray(np.dstack([np.clip(rgb_c, 0, 255), al_c * 255]).astype(np.uint8), 'RGBA'))
    sc = cfg['height'] / cuts[0].height
    for d, c in zip(DIRS, cuts):
        g = c.resize((round(c.width * sc), round(c.height * sc)), Image.LANCZOS); g.save(P.base(d)); print(f'  → {P.base(d)} {g.size}')
        if d == 'left': g.transpose(Image.FLIP_LEFT_RIGHT).save(P.base('right'))
    print(f'  배율 {sc:.3f} (앞모습 키 {cfg["height"]}px 기준, 셋 다 같은 배율)')


def from_images(cfg, P, force=False):
    """has_base: 이미 서 있는 앞·옆·뒤 3장 → 기본 스프라이트(자리만 옮김) + 기준 그림 한 장(배경색 위에 나란히)"""
    bg = pick_bg(cfg, quiet=True); ims = []
    for d in DIRS:
        src = cfg['has_base'][d]; a = load_rgba(src)
        if (a[..., 3] > 250).mean() > 0.98:      # 불투명 → 크로마 바탕이어야 뺄 수 있다(흰·종이 바탕이면 여기서 멈춤)
            al, fg, _ = key(a, despill=bg == 'green'); a = np.dstack([np.clip(fg, 0, 255), al * 255]).astype(np.uint8)
        ys, xs = np.where(a[..., 3] > 0); im = Image.fromarray(a[ys.min():ys.max() + 1, xs.min():xs.max() + 1], 'RGBA'); ims.append(im)
        if os.path.abspath(src) != os.path.abspath(P.base(d)): im.save(P.base(d)); print(f'  → {P.base(d)} {im.size}')
        else: print(f'  {P.base(d)} 그대로 씀 {im.size}')
    if not os.path.exists(P.base('right')) or os.path.abspath(cfg['has_base']['left']) != os.path.abspath(P.base('left')):
        ims[1].transpose(Image.FLIP_LEFT_RIGHT).save(P.base('right'))
    if os.path.exists(P.turn) and not force: return
    gap = int(max(i.width for i in ims) * 0.4); H = max(i.height for i in ims) + 2 * gap // 2
    W = sum(i.width for i in ims) + 4 * gap; cv = Image.new('RGBA', (W, H), BGCOL[bg] + (255,)); x = gap
    for im in ims:
        cv.alpha_composite(im, (x, H - gap // 2 - im.height)); x += im.width + gap
    cv.convert('RGB').save(P.turn); print(f'  기준 그림(붙여 만든 턴어라운드) → {P.turn} {cv.size} 바탕 {bg}')


def flip_figures(path, n, which, prev_dir):
    """그림 안의 큰 덩어리 n개 중 which 번째들을 제자리에서 좌우로 뒤집는다(방향이 반대로 그려졌을 때). 원본은 prev_dir 에 남긴다."""
    im = Image.open(path); a = np.asarray(im.convert('RGBA')).copy()
    if (a[..., 3] > 250).mean() < 0.9: al = a[..., 3] / 255.0
    else: al, _, _ = key(a)
    masks, _, _ = split(al, n, attach=0)
    spans = [(int(np.where(m.any(axis=0))[0][0]), int(np.where(m.any(axis=0))[0][-1]) + 1) for m in masks]
    for i in which:
        x0, x1 = spans[i]; lo = spans[i - 1][1] if i > 0 else 0; hi = spans[i + 1][0] if i + 1 < n else a.shape[1]
        mg = max(0, min(x0 - lo, hi - x1) - 1); x0 -= mg; x1 += mg          # 딸린 조각(물방울)까지, 옆 칸에 안 닿는 만큼 대칭으로 넓힘
        a[:, x0:x1] = a[:, x0:x1][:, ::-1]
    bak = os.path.join(prev_dir, os.path.basename(path)[:-4] + f'-beforeflip{time.strftime("%H%M%S")}.png'); shutil.copy2(path, bak)
    Image.fromarray(a, 'RGBA').convert(im.mode if im.mode in ('RGB', 'RGBA') else 'RGBA').save(path)
    print(f'뒤집음: {path} 의 {[i + 1 for i in which]}번째 그림 (원본 {bak}). 같은 명령을 또 돌리면 다시 원래대로 뒤집힌다')
