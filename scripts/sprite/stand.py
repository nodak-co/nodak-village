"""stand.py — 서 있는 모습(기본 스프라이트)을 동작 프레임과 **같은 캔버스·같은 기준점**에 놓은 `stand-<방향>-0.png` 를 만든다.
왜: 기본 스프라이트는 그림 가운데로, 동작 프레임은 머리(네 발은 몸) 기준으로 놓여서, 걷다 멈출 때 그림이 옆으로 튀고 떨려 보인다(11/29 닿 「뽀야가 너무 떨리면서 걸어가」).
방법: 그 방향 걷기 프레임들의 기준점 x·발끝 줄을 재서 기본 스프라이트를 같은 자리에 놓는다(파이프라인 내부 값에 안 기댄다 → 옛 방식으로 만든 캐릭터도 됨).

  python3 stand.py <out>/anim/index.json <key> [<key> …]    # 이미 만든 캐릭터에 뒤늦게 넣기. index.json 의 acts.stand 도 갱신"""
import os, sys, json
import numpy as np
from PIL import Image
from spritelib import head_sil, core_center, guess_head_frac, load_rgba, merge_index

SDIRS = ('front', 'back', 'left')


def _ax(stance, rgba, d, top):
    if stance == 'quadruped': return float(core_center(rgba, front=(d == 'left')))
    return float(head_sil(rgba, top, center=True, sym=d != 'left'))


def _foot_row(rgba):
    rows = np.where((rgba[..., 3] > 127).any(axis=1))[0]; return int(rows[-1])


def add_stand(frames_dir, base_of, stance, n_walk=4):
    """frames_dir 에 stand-<d>-0.png 를 쓰고 만든 방향 목록을 돌려준다. base_of(d) = 기본 스프라이트 경로"""
    top = guess_head_frac(load_rgba(base_of('front'))); made = []
    for d in SDIRS:
        ws = [f'{frames_dir}/walk-{d}-{i}.png' for i in range(n_walk)]
        ws = [load_rgba(p) for p in ws if os.path.exists(p)]
        if not ws or not os.path.exists(base_of(d)): continue
        H, W = ws[0].shape[:2]
        ax = float(np.median([_ax(stance, w, d, top) for w in ws])); fr = int(np.median([_foot_row(w) for w in ws]))
        b = load_rgba(base_of(d)); ys, xs = np.where(b[..., 3] > 0); b = b[ys.min():ys.max() + 1, xs.min():xs.max() + 1]
        x0 = round(ax - _ax(stance, b, d, top)); y0 = fr - _foot_row(b)
        cv = Image.new('RGBA', (W, H), (0, 0, 0, 0)); img = Image.fromarray(b)
        if x0 < 0 or y0 < 0 or x0 + img.width > W or y0 + img.height > H:      # 캔버스 밖으로 나가면 잘리지 않게 안쪽으로 민다(드묾)
            x0 = min(max(x0, 0), max(0, W - img.width)); y0 = min(max(y0, 0), max(0, H - img.height))
        cv.alpha_composite(img, (x0, y0)); cv.save(f'{frames_dir}/stand-{d}-0.png'); made.append(d)
    return made


if __name__ == '__main__':
    index = sys.argv[1]; out = os.path.dirname(os.path.dirname(os.path.abspath(index)))
    for key in sys.argv[2:]:
        data = json.load(open(index)); e = data[key]
        dirs = add_stand(f'{out}/anim/{key}', lambda d: f'{out}/{key}-{d}.png', e.get('stance', 'biped'), e['acts']['walk']['n'])
        e['acts']['stand'] = {'dirs': dirs, 'n': 1}; merge_index(index, key, e)
        print(f'{key}: stand {dirs}')
