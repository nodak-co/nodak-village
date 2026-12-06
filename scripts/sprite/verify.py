"""verify.py — 최종 프레임 검사(숫자) + 검토판(마젠타 바탕) + 방향 확인판.
방향(left 파일이 정말 왼쪽을 보는가)은 자동으로 판정하지 않는다 — 확인판을 눈으로 본다. '닮음' 숫자는 참고일 뿐."""
import os, json
import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage as ndi
from spritelib import SpriteError, DIRS, PAD, holes, spill_counts, char_height, load_rgba, font, pick_bg
from prompts import ACT_INFO, ORDER, NFRAMES

MAG = (255, 0, 255)


def _cell(rgba, scale):
    bg = Image.new('RGBA', (rgba.shape[1], rgba.shape[0]), MAG + (255,)); bg.alpha_composite(Image.fromarray(rgba, 'RGBA'))
    return bg.convert('RGB').resize((max(1, round(rgba.shape[1] * scale)), max(1, round(rgba.shape[0] * scale))), Image.LANCZOS)


def _arrow(dr, x, y, w, left, col=(255, 255, 255)):
    """굵은 화살표(글꼴 없이 도형으로). left=True 면 ←"""
    h = w // 4; pts = [(x, y + h), (x + h * 2, y), (x + h * 2, y + h // 2 + 2), (x + w, y + h // 2 + 2), (x + w, y + h * 3 // 2 - 2), (x + h * 2, y + h * 3 // 2 - 2), (x + h * 2, y + 2 * h)]
    if not left: pts = [(2 * x + w - px, py) for px, py in pts]
    dr.polygon(pts, fill=col, outline=(0, 0, 0))


def _sim(a, b):
    """두 그림(같은 크기로 줄인 알파+색)의 닮음 0~1"""
    def prep(x):
        im = Image.fromarray(x, 'RGBA'); ys, xs = np.where(x[..., 3] > 128)
        im = im.crop((xs.min(), ys.min(), xs.max() + 1, ys.max() + 1)).resize((48, 48), Image.BILINEAR)
        v = np.asarray(im).astype(float); v[..., :3] *= v[..., 3:4] / 255.0; return v.ravel() - v.mean()
    p, q = prep(a), prep(b); return float((p * q).sum() / (np.linalg.norm(p) * np.linalg.norm(q) + 1e-9))


def direction_sheet(cfg, P, path):
    """기본 4장 + left 동작 프레임 전부를 마젠타 바탕에 놓고, 그 파일이 봐야 하는 쪽으로 화살표를 그린 한 장."""
    f20, f15 = font(20), font(15); rows = []
    base = {d: load_rgba(P.base(d)) for d in DIRS + ['right'] if os.path.exists(P.base(d))}
    rows.append(('기본', [(f'{cfg["key"]}-{d}', base[d], dict(front='앞: 얼굴 보임', left='LEFT', right='RIGHT', back='뒤: 얼굴 안 보임')[d]) for d in ['front', 'left', 'right', 'back'] if d in base]))
    hints = []
    for name in ORDER:
        act, d = name.split('-')
        if d != 'left': continue
        fr = [(f'{name}-{i}', load_rgba(f'{P.frames}/{name}-{i}.png'), 'LEFT') for i in range(NFRAMES[name]) if os.path.exists(f'{P.frames}/{name}-{i}.png')]
        if not fr: continue
        rows.append((name, fr))
        if 'left' in base and act in ('walk', 'run'):
            s = [(_sim(a, base['left']), _sim(a, base['left'][:, ::-1])) for _, a, _ in fr]
            hints.append((name, round(float(np.mean([x for x, _ in s])), 2), round(float(np.mean([y for _, y in s])), 2)))
    ch = 230; cells = []
    for label, fr in rows:
        cells.append((label, [(nm, _cell(a, ch / a.shape[0]), want) for nm, a, want in fr]))
    cw = max(c.width for _, r in cells for _, c, _ in r) + 16; n = max(len(r) for _, r in cells); lw = 150; top = 64; rh = ch + 74
    sheet = Image.new('RGB', (lw + n * cw, top + len(cells) * rh), (40, 40, 40)); dr = ImageDraw.Draw(sheet)
    dr.text((10, 8), f'{cfg["name"]}({cfg["key"]}) 방향 확인판 — 화살표 = 그 파일이 봐야 하는 쪽. 코·눈이 화살표 쪽에 있는가?', fill=(255, 255, 255), font=f20)
    dr.text((10, 36), 'LEFT 칸은 전부 왼쪽(←), RIGHT 칸은 오른쪽(→). 하나라도 반대면 SKILL.md 「방향이 반대일 때」', fill=(255, 220, 0), font=f15)
    for ri, (label, r) in enumerate(cells):
        y0 = top + ri * rh; dr.text((8, y0 + ch // 2), label, fill=(255, 255, 255), font=f20)
        for ci, (nm, c, want) in enumerate(r):
            x0 = lw + ci * cw
            if want in ('LEFT', 'RIGHT'):
                _arrow(dr, x0 + 8, y0 + 2, 110, want == 'LEFT'); dr.text((x0 + 126, y0 + 12), want, fill=(255, 255, 255), font=f20)
            else: dr.text((x0 + 8, y0 + 12), want, fill=(255, 255, 255), font=f15)
            sheet.paste(c, (x0 + 8, y0 + 50)); dr.text((x0 + 8, y0 + 52 + ch), nm, fill=(200, 200, 200), font=f15)
    sheet.save(path, quality=88)
    return hints


def review_sheet(cfg, P, entry, gapbox, path):
    """동작별 한 줄, 마젠타 바탕, 청록 줄 = 발끝 줄, 노란 네모 = 닫힌 투명칸(구멍인지 틈인지 눈으로 볼 곳)"""
    W, H = entry['cw'], entry['ch']; sc = 0.5; cw, chh = round(W * sc), round(H * sc); f = font(20)
    names = [n for n in ORDER if os.path.exists(f'{P.frames}/{n}-0.png') and n.split('-')[0] in entry['acts']]
    maxn = max(NFRAMES[n] for n in names); lw = 150
    sheet = Image.new('RGB', (lw + maxn * (cw + 8), len(names) * (chh + 8)), (40, 40, 40)); dr = ImageDraw.Draw(sheet)
    for ri, name in enumerate(names):
        y0 = ri * (chh + 8); dr.text((8, y0 + chh // 2 - 10), name, fill=(255, 255, 255), font=f)
        for ci in range(NFRAMES[name]):
            fp = f'{P.frames}/{name}-{ci}.png'
            if not os.path.exists(fp): continue
            x0 = lw + ci * (cw + 8); sheet.paste(_cell(load_rgba(fp), sc), (x0, y0))
            fy = y0 + round((H - entry['foot']) * sc); dr.line([(x0, fy), (x0 + cw, fy)], fill=(0, 255, 255), width=1)
            for (bx0, by0, bx1, by1) in gapbox.get(f'{name}-{ci}', []):
                dr.rectangle([x0 + bx0 * sc - 3, y0 + by0 * sc - 3, x0 + bx1 * sc + 3, y0 + by1 * sc + 3], outline=(255, 255, 0), width=2)
    sheet.save(path, quality=85); return sheet.size


def verify(cfg, P):
    key = cfg['key']
    if not os.path.exists(P.index): raise SpriteError(f'{P.index} 없음(먼저 cut)')
    entry = json.load(open(P.index)).get(key)
    if not entry: raise SpriteError(f'index.json 에 "{key}" 없음(먼저 cut)')
    tol = dict(spill=30, foot=1, height=3.0); tol.update(cfg.get('tolerance', {}))     # spill: 프레임당 가장자리 번짐 px · foot: 발끝 줄 px · height: 걷기 키 차이 %
    bg = pick_bg(cfg, quiet=True); bad = []; gapbox = {}; lines = []; tot = dict(n=0, gaps=0, gap_px=0, green=0, magenta=0)
    base_h = {d: char_height(load_rgba(P.base(d))) for d in DIRS if os.path.exists(P.base(d))}
    expect = set()
    for act, a in entry['acts'].items():
        for d in a['dirs']:
            name = f'{act}-{d}'; info = ACT_INFO.get(act, {}); hs = []; feet = []
            meta = json.load(open(f'{P.cut}/{name}.json')) if os.path.exists(f'{P.cut}/{name}.json') else []
            if act != 'stand' and a['n'] != NFRAMES.get(name): bad.append(f'{name}: 칸 수 {a["n"]} (정해진 수 {NFRAMES.get(name)})')
            if any(m.get('extra_big') or m.get('small_frame') for m in meta): bad.append(f'{name}: 원본 띠의 칸 수가 {a["n"]}개가 아닌 듯(자를 때 경고) → 원본 띠 확인')
            for i in range(a['n']):
                fn = f'{name}-{i}'; fp = f'{P.frames}/{fn}.png'; expect.add(fn + '.png')
                if not os.path.exists(fp): bad.append(f'{fn}: 파일 없음'); continue
                x = load_rgba(fp); al = x[..., 3] / 255.0; hh, ww = al.shape
                if (ww, hh) != (entry['cw'], entry['ch']): bad.append(f'{fn}: 캔버스 {ww}x{hh} (index {entry["cw"]}x{entry["ch"]})')
                rows = np.where((al > 0.5).any(axis=1))[0]; cols = np.where((al > 0.5).any(axis=0))[0]
                foot = hh - 1 - int(rows[-1]); top = int(rows[0]); hs.append(int(rows[-1] - rows[0] + 1)); feet.append(foot)
                hl, hn = ndi.label(holes(al, 0)); gpx = int((hl > 0).sum())
                gapbox[fn] = [(s[1].start, s[0].start, s[1].stop, s[0].stop) for s in ndi.find_objects(hl)]
                g, m = spill_counts(x[..., :3], al); prop = bool(info.get('prop'))
                air = bool(info.get('air')) and foot > entry['foot'] + tol['foot']
                tot['n'] += 1; tot['gaps'] += hn; tot['gap_px'] += gpx; tot['green'] += 0 if prop else g; tot['magenta'] += 0 if prop else m
                if abs(foot - entry['foot']) > tol['foot'] and not info.get('air'): bad.append(f'{fn}: 발끝 줄 {foot}px (기준 {entry["foot"]})')
                if cols[0] < 2 or cols[-1] > ww - 3 or top < 2: bad.append(f'{fn}: 캔버스 가장자리에 닿음')
                if not prop and bg == 'green' and g > tol['spill']: bad.append(f'{fn}: 가장자리 초록기 {g}px (허용 {tol["spill"]})')
                if not prop and m > tol['spill']: bad.append(f'{fn}: 가장자리 마젠타기 {m}px (허용 {tol["spill"]})')
                lines.append(f'{fn:16s} {ww}x{hh} 발끝 {foot:3d}px{"(공중)" if air else ""} 위 여백 {top:3d} 좌우 {cols[0]}/{ww - 1 - cols[-1]} 닫힌 투명칸 {hn}곳 {gpx}px 가장자리 초록기 {g} 마젠타기 {m}{" (소품)" if prop else ""}')
            if act == 'walk' and d in base_h and hs:
                diff = 100.0 * (float(np.median(hs)) - base_h[d]) / base_h[d]
                lines.append(f'{name}: 키 {hs} · 기본 {d} {base_h[d]}px 와 차이 {diff:+.1f}%')
                if abs(diff) > tol['height']: bad.append(f'{name}: 걷기 키가 기본 스프라이트와 {diff:+.1f}% 다름')
            if info.get('air') and feet and max(feet) <= entry['foot'] + 5: bad.append(f'{name}: 공중에 뜬 프레임이 없음')
    extra = sorted(f for f in os.listdir(P.frames) if f.endswith('.png') and f not in expect)
    if extra: bad.append(f'index.json 에 없는 프레임 파일 {len(extra)}장: {extra[:6]}')
    for d in DIRS + ['right']:
        if not os.path.exists(P.base(d)): bad.append(f'기본 스프라이트 없음: {key}-{d}.png')
    if os.path.exists(P.base('left')) and os.path.exists(P.base('right')):
        if not np.array_equal(load_rgba(P.base('left'))[:, ::-1], load_rgba(P.base('right'))): bad.append('right 가 left 를 뒤집은 그림이 아님')
    rv = f'{P.work}/review-{key}.jpg'; dv = f'{P.work}/direction-{key}.jpg'
    rsize = review_sheet(cfg, P, entry, gapbox, rv); hints = direction_sheet(cfg, P, dv)
    out = lines + [f'캔버스 {entry["cw"]}x{entry["ch"]} · 발끝 줄 {entry["foot"]}px · 기본 키 {entry["base"]}px · 프레임 {tot["n"]}장',
                   f'합계: 닫힌 투명칸 {tot["gaps"]}곳 {tot["gap_px"]}px(검토판 노란 네모 — 다리·팔 사이 틈이면 정상, 몸·눈 안이면 구멍) · 가장자리 초록기 {tot["green"]}px · 마젠타기 {tot["magenta"]}px (소품 띠 제외, 허용 프레임당 {tol["spill"]}px)']
    for name, l, r in hints:
        out.append(f'참고(믿지 말 것) {name}: 기본 left 와 닮음 {l} / 뒤집은 것과 닮음 {r}' + ('  ← 뒤집은 쪽과 더 닮음, 방향 의심' if r > l + 0.03 else ''))
    out.append('어긋남: ' + ('없음' if not bad else ''))
    out += ['  - ' + b for b in bad]
    out += [f'검토판 {rv} {rsize}', f'방향 확인판 {dv}', '!! 방향은 자동으로 판정하지 않았다. 방향 확인판을 직접 열어 LEFT 칸이 전부 왼쪽을 보는지 눈으로 볼 것(11/26 세 캐릭터 옆모습이 전부 파일 이름과 반대였다).']
    open(f'{P.work}/verify.txt', 'w').write('\n'.join(out) + '\n'); print('\n'.join(out))
    return bad
