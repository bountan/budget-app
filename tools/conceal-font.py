# Draws the sign for hidden amounts as a font with one character, so that it works in texts, fields and charts alike.
# Run: python3 tools/conceal-font.py, needs fonttools and brotli. The line takes the color of the text, the circle has an own color.
import math, sys
from fontTools.colorLib.builder import buildCOLR, buildCPAL
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen

UNIT, BASE, LINE = 1250 / 24, 970, 72
# One pen stroke through the points, as even steps. The pen rounds the turns, soft is the length over which it does so.
def pen(points, soft=.9, step=.16):
    P = [points[0]] + points + [points[-1]]; raw = []
    for i in range(1, len(P) - 2):
        a, b, c, d = P[i - 1:i + 3]
        for k in range(40):
            t = k / 40; raw.append(tuple(.5 * (2 * b[j] + (c[j] - a[j]) * t + (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * t * t + (3 * b[j] - a[j] - 3 * c[j] + d[j]) * t ** 3) for j in (0, 1)))
    raw.append(points[-1]); even = [raw[0]]; rest = step
    for a, b in zip(raw, raw[1:]):
        d = math.dist(a, b); at = rest
        while at <= d: even.append((a[0] + (b[0] - a[0]) * at / d, a[1] + (b[1] - a[1]) * at / d)); at += step
        rest = at - d
    r = int(soft * 3 / step); w = [math.exp(-(k * step / soft) ** 2) for k in range(-r, r + 1)]; n = len(even); out = []
    for i in range(n):
        # The ends stay in place because the line is mirrored there
        q = [even[k] if 0 <= k < n else tuple(2 * e - f for e, f in zip(even[0], even[min(n - 1, -k)])) if k < 0 else tuple(2 * e - f for e, f in zip(even[-1], even[max(0, 2 * n - 2 - k)])) for k in range(i - r, i + r + 1)]
        out.append(tuple(sum(a * b[j] for a, b in zip(w, q)) / sum(w) for j in (0, 1)))
    return out
# Width of the line: strong on the way down, fine on the way up and at both ends
def press(line):
    n = len(line); raw = []
    for i in range(n):
        (ax, ay), (bx, by) = line[max(0, i - 2)], line[min(n - 1, i + 2)]; d = math.dist((ax, ay), (bx, by)) or 1; raw.append(.84 + .26 * (by - ay) / d)
    return [sum(raw[max(0, i - 9):i + 10]) / len(raw[max(0, i - 9):i + 10]) * min(1, .45 + i / n * 7, .3 + (n - 1 - i) / n * 3.2) for i in range(n)]
# Line and center of the circle
MARKS = {
    'rise': (pen([(2, 14.6), (6.4, 12.4), (12.6, 4.8), (11.2, 3.7), (9.2, 9), (9.6, 16), (13.6, 12.6), (15.8, 11), (17, 14.6), (20.6, 12), (22.6, 14), (27, 12.4), (32, 13.2), (42, 11.8)]), (18, 9.4)),
    'peaks': (pen([(2, 13.6), (8.6, 4.4), (8.6, 16.4), (14.6, 7.8), (15.6, 15.4), (20.2, 10.8), (22.2, 14.2), (26, 12.4), (30, 13.4), (42, 12.4)]), (19, 9.4)),
    'late': (pen([(2, 12.4), (6, 13.6), (9.6, 11.6), (12, 14), (15.4, 11.6), (17.6, 14), (22, 12), (29.4, 4.6), (28, 3.7), (25.6, 10), (26.6, 16.2), (31, 13.6), (36, 12.6), (42, 13.4)]), (30.5, 9.4)),
    'long': (pen([(2, 9.6), (5.4, 6.6), (7.4, 8), (5.6, 14.6), (8.6, 15), (14, 11), (16, 14.2), (20.4, 11.8), (24, 13.6), (30, 12.4), (42, 9.8)], 1.1), (17, 9.4)),
}
left, right, (line, (cx, cy)) = 1.4, 42.6, MARKS[sys.argv[1] if len(sys.argv) > 1 else 'rise']
at = lambda x, y: (round((x - left) * UNIT), round(BASE - y * UNIT))

def ribbon(pen, points):
    p, sides, wide = [((x - left) * UNIT, BASE - y * UNIT) for x, y in points], ([], []), [v * LINE / 2 for v in press(points)]
    for i, (x, y) in enumerate(p):
        (ax, ay), (bx, by) = p[max(0, i - 1)], p[min(len(p) - 1, i + 1)]; d = math.hypot(bx - ax, by - ay); nx, ny = -(by - ay) / d * wide[i], (bx - ax) / d * wide[i]
        sides[0].append((round(x + nx), round(y + ny))); sides[1].append((round(x - nx), round(y - ny)))
    ring = sides[0] + sides[1][::-1]; pen.moveTo(ring[0]); [pen.lineTo(q) for q in ring[1:]]; pen.closePath()

def glyph(draw):
    pen = TTGlyphPen(None); draw(pen); return pen.glyph()

round_ = lambda pen: (pen.moveTo(at(cx + 8.4, cy)), [pen.lineTo(at(cx + 8.4 * math.cos(a), cy + 8.4 * math.sin(a))) for a in (i / 48 * 2 * math.pi for i in range(1, 48))], pen.closePath())
stroke = lambda pen: ribbon(pen, line)
width, names = round((right - left) * UNIT), ['.notdef', 'mark', 'circle', 'stroke']
f = FontBuilder(1000, isTTF=True); f.setupGlyphOrder(names); f.setupCharacterMap({0xE000: 'mark'})
f.setupGlyf({'.notdef': glyph(lambda p: None), 'mark': glyph(stroke), 'circle': glyph(round_), 'stroke': glyph(stroke)})
glyf = f.font['glyf']; f.setupHorizontalMetrics({n: (width, getattr(glyf[n], 'xMin', 0) or 0) for n in names}); f.setupHorizontalHeader(ascent=950, descent=-250)
f.setupNameTable({'familyName': 'Concealed', 'styleName': 'Regular'}); f.setupOS2(sTypoAscender=950, sTypoDescender=-250, usWinAscent=1000, usWinDescent=300); f.setupPost()
f.font['COLR'] = buildCOLR({'mark': [('circle', 0), ('stroke', 0xFFFF)]}, version=0); f.font['CPAL'] = buildCPAL([[(0.62, 0.69, 0.79, 0.68)]])
f.font.flavor = 'woff2'; f.save(sys.argv[2] if len(sys.argv) > 2 else 'src/ui/conceal.woff2')
