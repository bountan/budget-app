# Draws the sign for hidden amounts as a font with one character, so that it works in texts, fields and charts alike.
# Run: python3 tools/conceal-font.py, needs fonttools and brotli. The line takes the color of the text, the circle has an own color.
import math
from fontTools.colorLib.builder import buildCOLR, buildCPAL
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen

UNIT, BASE = 1250 / 24, 970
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
# A long stroke like fast handwriting, on the grid of the icons with a height of 24, and the center of the circle
line, (cx, cy), left, right = pen([(2, 9), (6.4, 5), (9, 7), (5.4, 15.4), (9, 16), (15.2, 11), (16.8, 14.4), (22, 12), (30, 13), (37, 11.4), (42, 8.2)], 1.1), (18, 9.4), 1.4, 42.6
at = lambda x, y: (round((x - left) * UNIT), round(BASE - y * UNIT))

def ribbon(pen, points, width):
    p, sides = [((x - left) * UNIT, BASE - y * UNIT) for x, y in points], ([], [])
    for i, (x, y) in enumerate(p):
        (ax, ay), (bx, by) = p[max(0, i - 1)], p[min(len(p) - 1, i + 1)]; d = math.hypot(bx - ax, by - ay); nx, ny = -(by - ay) / d * width / 2, (bx - ax) / d * width / 2
        sides[0].append((round(x + nx), round(y + ny))); sides[1].append((round(x - nx), round(y - ny)))
    ring = sides[0] + sides[1][::-1]; pen.moveTo(ring[0]); [pen.lineTo(q) for q in ring[1:]]; pen.closePath()

def glyph(draw):
    pen = TTGlyphPen(None); draw(pen); return pen.glyph()

round_ = lambda pen: (pen.moveTo(at(cx + 8.4, cy)), [pen.lineTo(at(cx + 8.4 * math.cos(a), cy + 8.4 * math.sin(a))) for a in (i / 48 * 2 * math.pi for i in range(1, 48))], pen.closePath())
def build(file, family, thick):
    stroke = lambda pen: ribbon(pen, line, thick)
    width, names = round((right - left) * UNIT), ['.notdef', 'mark', 'circle', 'stroke']
    f = FontBuilder(1000, isTTF=True); f.setupGlyphOrder(names); f.setupCharacterMap({0xE000: 'mark'})
    f.setupGlyf({'.notdef': glyph(lambda p: None), 'mark': glyph(stroke), 'circle': glyph(round_), 'stroke': glyph(stroke)})
    glyf = f.font['glyf']; f.setupHorizontalMetrics({n: (width, getattr(glyf[n], 'xMin', 0) or 0) for n in names}); f.setupHorizontalHeader(ascent=950, descent=-250)
    f.setupNameTable({'familyName': family, 'styleName': 'Regular'}); f.setupOS2(sTypoAscender=950, sTypoDescender=-250, usWinAscent=1000, usWinDescent=300); f.setupPost()
    f.font['COLR'] = buildCOLR({'mark': [('circle', 0), ('stroke', 0xFFFF)]}, version=0); f.font['CPAL'] = buildCPAL([[(0.62, 0.69, 0.79, 0.68)]])
    f.font.flavor = 'woff2'; f.save(file)

# The line is about 1.1 pixels wide like in the icons, so large amounts need a finer font
build('src/ui/conceal.woff2', 'Concealed', 68)
build('src/ui/conceal-large.woff2', 'Concealed Large', 42)
