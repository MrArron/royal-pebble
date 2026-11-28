"""Ship frame shared by extract_cabins.py, extract_places.py, find_restrooms.py and review_walkways.py.

Frame(decks, length_m, ship) -> A(d, y) = metres aft of the bow, X(d, x) = metres from the
centreline (negative = port), banks = (a of the forward elevator bank, a of the aft one), and the
inverse helpers svgY(d, a), svgX(d, x) for drawing over rendered plans.

Each ship says how Royal drew its plans in tools/shipmap/frame-<CODE>.json:

  "scale": "single" (Oasis class). Every deck plan has the same scale. Decks are lined up on the
      forward bank, found from the "ELEV" letters; "bankGap" is the allowed SVG distance between
      the banks and "gapDeck" the deck whose measured gap places decks that show one bank. The
      longest plan is the ship's length.

  "scale": "per-deck" (Voyager class). Every plan is scaled to fill the drawing, so each deck has
      its own scale. Both banks are found from the boxes behind the "ELEV." labels; the plan is
      placed and scaled by them. The bank gap in metres follows from the ship's length, measured
      from the foremost plan end to the aftmost one. "oneBank" names the bank of a plan that shows
      only one (scaled by the size of its label box), and "matched" places a plan with none against
      features it shares with another deck.
"""
import json, os, re

HERE = os.path.dirname(os.path.abspath(__file__))
ELEV_E = re.compile(r'<path d="M([\d.]+),([\d.]+)h-2\.\d+v-1\.\d+h0\.4')


def load_decks(svg_dir):
    decks = {}
    for f in os.listdir(svg_dir):
        m = re.fullmatch(r'deck-(\d+)\.svg', f)
        if m:
            decks[int(m.group(1))] = open(os.path.join(svg_dir, f), encoding='utf-8').read()
    return decks


def config(ship):
    path = os.path.join(HERE, 'frame-%s.json' % ship)
    if not os.path.exists(path):
        raise SystemExit('No %s: see tools/shipmap/README.md, Other ships.' % path)
    return json.load(open(path, encoding='utf-8'))


def attrs(tag):
    return dict(re.findall(r'([\w:-]+)="([^"]*)"', tag))


def viewbox(svg):
    return list(map(float, re.search(r'viewBox="([^"]*)"', svg).group(1).split()))


def clusters(values, gap):
    values = sorted(values)
    groups = []
    for v in values:
        if groups and v - groups[-1][-1] <= gap:
            groups[-1].append(v)
        else:
            groups.append([v])
    return groups


def elevator_banks(svg, bank_gap):
    """Single-scale plans: (forward_y, aft_y) of the elevator lobbies, either may be None."""
    es = [(float(x), float(y)) for x, y in ELEV_E.findall(svg)]
    # An ELEV label pair (one per side of the lobby) sits ~4 units apart.
    ys = [sum(g) / len(g) for g in clusters([e[1] for e in es], 6) if len(g) >= 2]
    for i, a in enumerate(ys):
        for b in ys[i + 1:]:
            if bank_gap[0] <= b - a <= bank_gap[1]:
                return a, b
    return (None, ys[0]) if len(ys) == 1 else (None, None)


def label_boxes(svg):
    """Per-deck plans: the upright white boxes behind the "ELEV." labels, grouped into lobbies,
    forward first: [[(centre_x, centre_y, height), ...], ...]."""
    boxes = []
    for m in re.finditer(r'<rect\b([^>]*)/?>', svg):
        a = attrs(m.group(1))
        if a.get('fill', '').upper() != '#FFFFFF' or 'width' not in a or 'height' not in a:
            continue
        w, h = float(a['width']), float(a['height'])
        if 3.6 < w < 5.6 and 2.85 < h / w < 2.97:
            boxes.append((float(a['x']) + w / 2, float(a['y']) + h / 2, h))
    rows = []
    for b in sorted(boxes, key=lambda b: b[1]):
        if rows and b[1] - rows[-1][-1][1] <= 3:
            rows[-1].append(b)
        else:
            rows.append([b])
    return rows


def _mean(v):
    return sum(v) / len(v)


class Frame:
    def __init__(self, decks, length_m, ship):
        self.config = config(ship)
        self.per_deck = self.config['scale'] == 'per-deck'
        self.info = {d: {'vb': viewbox(svg)} for d, svg in decks.items()}
        if self.per_deck:
            self._per_deck(decks, length_m)
        else:
            self._single(decks, length_m)

    # ---- one scale for every deck ----------------------------------------

    def _single(self, decks, length_m):
        info, cfg = self.info, self.config
        for d, svg in decks.items():
            info[d]['banks'] = elevator_banks(svg, cfg['bankGap'])
        both = [d for d in sorted(info) if info[d]['banks'][0] is not None]
        if not both:
            raise SystemExit('No deck shows both elevator banks: check bankGap in the frame file.')
        ref_gap = cfg.get('gapDeck') if cfg.get('gapDeck') in both else both[0]
        gap = info[ref_gap]['banks'][1] - info[ref_gap]['banks'][0]
        for d in sorted(info):
            f, a = info[d]['banks']
            if f is None and a is not None:
                f = a - gap
            if f is None:   # no lobby drawn (top deck): borrow the deck below's frame
                below = max(k for k in info if k < d and info[k].get('fwd') is not None)
                f = info[below]['fwd'] + (info[d]['vb'][1] - info[below]['vb'][1])
            info[d]['fwd'] = f
        # Scale: the longest deck outline is the ship's length overall.
        ref = max(info, key=lambda d: info[d]['vb'][3])
        vb = info[ref]['vb']
        self.scale = length_m / (vb[3] - 4.0)          # viewBox carries ~2 units of margin each end
        bow_to_fwd = (info[ref]['fwd'] - (vb[1] + 2.0)) * self.scale
        for d in info:
            v = info[d]['vb']
            info[d].update(mpu=self.scale, refY=info[d]['fwd'], refA=bow_to_fwd, cx=v[0] + v[2] / 2)
        self.banks = (bow_to_fwd, bow_to_fwd + gap * self.scale)

    # ---- every deck its own scale ----------------------------------------

    def _per_deck(self, decks, length_m):
        info, cfg = self.info, self.config
        rows = {d: label_boxes(svg) for d, svg in decks.items()}
        full = sorted(d for d in decks if len(rows[d]) == 2)
        if not full:
            raise SystemExit('No deck shows both elevator banks.')
        y = {d: [_mean([b[1] for b in r]) for r in rows[d]] for d in full}
        # The bank gap: the ship's length spans from the foremost plan end to the aftmost.
        bow, stern = 0.0, 0.0
        for d in full:
            vb, (f, a) = info[d]['vb'], y[d]
            bow = max(bow, (f - (vb[1] + 2.0)) / (a - f))
            stern = max(stern, (vb[1] + vb[3] - 2.0 - f) / (a - f))
        gap_m = length_m / (bow + stern)
        self.banks = (bow * gap_m, bow * gap_m + gap_m)
        box_m, half = [], [[], []]
        for d in full:
            f, a = y[d]
            mpu = gap_m / (a - f)
            mids = []
            for k, r in enumerate(rows[d]):
                box_m.extend(b[2] * mpu for b in r)
                if len(r) == 2:
                    mids.append((r[0][0] + r[1][0]) / 2)
                    half[k].append(abs(r[1][0] - r[0][0]) / 2 / _mean([r[0][2], r[1][2]]))
            vb = info[d]['vb']
            info[d].update(mpu=mpu, refY=f, refA=self.banks[0], cx=_mean(mids) if mids else vb[0] + vb[2] / 2)
        box_m = _mean(box_m)
        for d in sorted(decks):
            if d in full:
                continue
            vb = info[d]['vb']
            middle = vb[0] + vb[2] / 2
            one = cfg.get('oneBank', {}).get(str(d))
            if len(rows[d]) == 1 and one in ('fwd', 'aft'):
                r, k = rows[d][0], 0 if one == 'fwd' else 1
                h = _mean([b[2] for b in r])
                if len(r) == 2:
                    cx = (r[0][0] + r[1][0]) / 2
                else:   # one side only: the centreline is the usual half spacing away
                    cx = r[0][0] + (1 if r[0][0] < middle else -1) * _mean(half[k]) * h
                info[d].update(mpu=box_m / h, refY=_mean([b[1] for b in r]), refA=self.banks[k], cx=cx)
                continue
            m = cfg.get('matched', {}).get(str(d))
            if m:
                o = info[m['deck']]
                info[d].update(mpu=o['mpu'] * m['scale'], refY=m['y'],
                               refA=o['refA'] + (m['deckY'] - o['refY']) * o['mpu'], cx=m.get('x', middle))
                continue
            raise SystemExit('Deck %d: %d elevator lobbies found; add it to oneBank or matched in the frame file.'
                             % (d, len(rows[d])))
        self.scale = None

    # ---- conversions -------------------------------------------------------

    def mpu(self, d):
        """Metres per SVG unit on deck d."""
        return self.info[d]['mpu']

    def A(self, d, y):
        i = self.info[d]
        return (y - i['refY']) * i['mpu'] + i['refA']

    def X(self, d, x):
        i = self.info[d]
        return (x - i['cx']) * i['mpu']

    def svgY(self, d, a):
        i = self.info[d]
        return (a - i['refA']) / i['mpu'] + i['refY']

    def svgX(self, d, x):
        i = self.info[d]
        return x / i['mpu'] + i['cx']


def launch(playwright):
    """Chromium for rendering plans. SHIPMAP_BROWSER=msedge or chrome uses an installed browser."""
    channel = os.environ.get('SHIPMAP_BROWSER')
    return playwright.chromium.launch(channel=channel) if channel else playwright.chromium.launch()
