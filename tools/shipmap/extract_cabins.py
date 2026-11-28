#!/usr/bin/env python3
"""Build a compact cabin-location table from Royal's deck-plan SVGs.

Usage: python extract_cabins.py <svg_dir> <ship_code> <ship_length_m> <out.js>
  svg_dir holds deck-<n>.svg files named by deck number (deck-8.svg, deck-14.svg).

Every deck SVG is drawn in its own frame, so decks are lined up on the elevator
banks (elevators stack straight up the ship; see shipframe.py and the ship's
frame-<CODE>.json). Distances come out in metres: `a` = metres aft of the bow,
`x` = metres from the centreline (negative = port, positive = starboard; the
plans are top views, bow up).
"""
import json, math, os, re, sys
from collections import defaultdict

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from shipframe import Frame, attrs, load_decks  # noqa: E402

STAIR_FILL = '#E5CC93'


def path_box(d):
    """Bounding box (x0, y0, x1, y1) of an SVG path's points and control points."""
    toks = re.findall(r'[A-Za-z]|[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?', d)
    size = {'m': 2, 'l': 2, 'h': 1, 'v': 1, 'c': 6, 's': 4, 'q': 4, 't': 2, 'a': 7}
    xs, ys = [], []
    x = y = sx = sy = 0.0
    cmd, i = None, 0
    while i < len(toks):
        if toks[i].isalpha():
            cmd, i = toks[i], i + 1
            if cmd in 'zZ':
                x, y = sx, sy
                continue
        c = cmd.lower()
        n = size[c]
        v, i = [float(t) for t in toks[i:i + n]], i + n
        ox, oy = (x, y) if cmd.islower() else (0.0, 0.0)
        if c == 'h':
            x = ox + v[0]
        elif c == 'v':
            y = oy + v[0]
        else:
            pairs = [v[5:7]] if c == 'a' else [v[k:k + 2] for k in range(0, n, 2)]
            for px, py in pairs:
                xs.append(ox + px)
                ys.append(oy + py)
            x, y = ox + pairs[-1][0], oy + pairs[-1][1]
        xs.append(x)
        ys.append(y)
        if c == 'm':   # further pairs after a move are lines
            sx, sy = x, y
            cmd = 'l' if cmd == 'm' else 'L'
    return min(xs), min(ys), max(xs), max(ys)


def cabins_of(svg):
    out = defaultdict(list)
    for m in re.finditer(r'<(rect|polygon)\b([^>]*)/?>', svg):
        a = attrs(m.group(2))
        cid = re.fullmatch(r'R(\d+)', a.get('id', ''))
        if not cid or 'cabinShape' not in a.get('class', ''):
            continue
        if m.group(1) == 'rect':
            x, y = float(a['x']), float(a['y'])
            w, h = float(a['width']), float(a['height'])
            out[int(cid.group(1))].append((x, y, x + w, y + h))
        else:
            pts = [tuple(map(float, p.split(','))) for p in a['points'].split()]
            xs, ys = [p[0] for p in pts], [p[1] for p in pts]
            out[int(cid.group(1))].append((min(xs), min(ys), max(xs), max(ys)))
    # Cabins drawn as <path> (curved corner suites): use the number label instead.
    for m in re.finditer(r'<text\b([^>]*)>\s*(\d+)\s*</text>', svg):
        a = attrs(m.group(1))
        n = int(m.group(2))
        t = re.search(r'matrix\(1 0 0 1 ([-\d.]+) ([-\d.]+)\)', a.get('transform', ''))
        if t and 'cabinNumber' in a.get('class', '') and n not in out:
            x, y = float(t.group(1)), float(t.group(2))
            out[n].append((x, y - 2, x + 6, y + 1))
    # Path cabins whose number is turned or squeezed (bow suites): use the shape.
    for m in re.finditer(r'<path\b([^>]*)/?>', svg):
        a = attrs(m.group(1))
        cid = re.fullmatch(r'R(\d+)', a.get('id', ''))
        if cid and 'cabinShape' in a.get('class', '') and int(cid.group(1)) not in out:
            out[int(cid.group(1))].append(path_box(a['d']))
    cab = {}
    for n, boxes in out.items():   # a cabin can be drawn as several shapes
        x0 = min(b[0] for b in boxes); y0 = min(b[1] for b in boxes)
        x1 = max(b[2] for b in boxes); y1 = max(b[3] for b in boxes)
        cab[n] = ((x0 + x1) / 2, (y0 + y1) / 2)
    return cab


def stairwells(svg):
    boxes = []
    for m in re.finditer(r'<rect\b([^>]*)/?>', svg):
        a = attrs(m.group(1))
        if a.get('fill', '').upper() == STAIR_FILL:
            boxes.append((float(a['x']) + float(a['width']) / 2, float(a['y']) + float(a['height']) / 2))
    wells = []
    for p in boxes:
        for w in wells:
            if abs(w['x'] - p[0]) < 8 and abs(w['y'] - p[1]) < 8:
                w['pts'].append(p)
                w['x'] = sum(q[0] for q in w['pts']) / len(w['pts'])
                w['y'] = sum(q[1] for q in w['pts']) / len(w['pts'])
                break
        else:
            wells.append({'x': p[0], 'y': p[1], 'pts': [p]})
    return [(w['x'], w['y']) for w in wells if len(w['pts']) >= 4]


def build_runs(cabs, tol):
    """Group cabins into runs: same side and column, numbers stepping evenly,
    positions on a straight line within `tol` metres."""
    cols = defaultdict(list)
    for n, (a, x) in cabs.items():
        cols[(x < 0, round(x / 2.5))].append((a, n, x))
    runs = []
    for key in sorted(cols):
        items = sorted(cols[key])
        cur = []
        def fits(seq):
            if len(seq) < 2:
                return True
            step = seq[1][1] - seq[0][1]
            if step == 0 or abs(step) > 4:
                return False
            for i in range(1, len(seq)):
                if seq[i][1] - seq[i - 1][1] != step:
                    return False
            a0, a1 = seq[0][0], seq[-1][0]
            k = len(seq) - 1
            for i, s in enumerate(seq):
                if abs(a0 + (a1 - a0) * i / k - s[0]) > tol:
                    return False
            return max(s[2] for s in seq) - min(s[2] for s in seq) <= 2 * tol
        for it in items:
            if fits(cur + [it]):
                cur.append(it)
            else:
                runs.append(cur)
                cur = [it]
        if cur:
            runs.append(cur)
    out = []
    for r in runs:
        x = sum(s[2] for s in r) / len(r)
        step = r[1][1] - r[0][1] if len(r) > 1 else 0
        out.append([r[0][1], len(r), step, round(r[0][0], 1), round(r[-1][0], 1), round(x, 1)])
    return sorted(out)


def main():
    svg_dir, ship, length_m, out_path = sys.argv[1], sys.argv[2], float(sys.argv[3]), sys.argv[4]
    decks = load_decks(svg_dir)
    frame = Frame(decks, length_m, ship)
    A, X = frame.A, frame.X

    table = {'ship': ship, 'unit': 'm', 'banks': {'fwd': round(frame.banks[0], 1),
             'aft': round(frame.banks[1], 1)}, 'decks': {}}
    all_cabs, worst = {}, 0.0
    for d in sorted(decks):
        cab = {n: (A(d, y), X(d, x)) for n, (x, y) in cabins_of(decks[d]).items()}
        if not cab:
            continue
        for n, (a, x) in list(cab.items()):
            if n in all_cabs:          # drawn on two decks (loft suites): keep the entry deck
                del cab[n]
                continue
            all_cabs[n] = (d, a, x)
        if not cab:
            continue
        runs = build_runs(cab, tol=1.0)
        stairs = sorted((round(A(d, y), 1), round(X(d, x), 1)) for x, y in stairwells(decks[d]))
        table['decks'][str(d)] = {'runs': runs, 'stairs': stairs}
        # check the runs reproduce every cabin
        for first, count, step, a0, a1, x in runs:
            for i in range(count):
                n = first + i * step
                ai = a0 + (a1 - a0) * i / (count - 1) if count > 1 else a0
                worst = max(worst, abs(ai - cab[n][0]), abs(x - cab[n][1]))
    source = frame.config.get('source')
    js = ('// Generated by tools/shipmap/extract_cabins.py%s from Royal\'s deck-plan SVGs. Do not edit by hand.\n'
          % (' (%s)' % source if source else '') +
          'module.exports = ' + json.dumps(table, separators=(',', ':')) + ';\n')
    open(out_path, 'w').write(js)
    nruns = sum(len(v['runs']) for v in table['decks'].values())
    scales = sorted(frame.mpu(d) for d in decks)
    print('decks %d, cabins %d, runs %d, worst error %.2f m, file %d bytes, scale %.4f%s m/unit, banks %.1f / %.1f m'
          % (len(table['decks']), len(all_cabs), nruns, worst, len(js), scales[0],
             '-%.4f' % scales[-1] if frame.per_deck else '', frame.banks[0], frame.banks[1]))
    json.dump({str(n): [d, round(a, 1), round(x, 1)] for n, (d, a, x) in all_cabs.items()},
              open(out_path + '.check.json', 'w'))


if __name__ == '__main__':
    main()
