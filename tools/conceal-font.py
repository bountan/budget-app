# Draws the sign for hidden amounts as a font with one character, so that it works in texts, fields and charts alike.
# Run: python3 tools/conceal-font.py, needs fonttools and brotli. The line takes the color of the text, the circle has an own color.
import math, sys
from fontTools.colorLib.builder import buildCOLR, buildCPAL
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen

UNIT, BASE, LINE = 1250 / 24, 970, 64
# A line drawn by its curvature like one pen stroke. Every turn is (place along the line, degrees, length of the turn).
def draw(turns, tilt=0, high=11, width=40, left=2, middle=12.4, n=420):
    x = y = a = 0; out = [(0, 0)]
    for i in range(n):
        s = (i + .5) / n; a += sum(math.radians(d) * math.exp(-((s - c) / w) ** 2) / (w * math.sqrt(math.pi)) for c, d, w in turns) / n
        x += math.cos(a) / n; y -= math.sin(a) / n; out.append((x, y))
    # Both ends lie nearly on one level, then the line is fitted into the area
    b = math.atan2(out[-1][1], out[-1][0]) - math.radians(tilt); out = [(x * math.cos(b) + y * math.sin(b), y * math.cos(b) - x * math.sin(b)) for x, y in out]
    X, Y = zip(*out); z = width / (max(X) - min(X)); v = min(z, high / (max(Y) - min(Y))); mid = (max(Y) + min(Y)) / 2
    return [(left + (x - min(X)) * z, middle + (y - mid) * v) for x, y in out][::3]
# Line and center of the circle
MARKS = {
    'early': (draw([(.12, 34, .12), (.38, 326, .12), (.80, -14, .16)], tilt=-2), (18, 9.4)),
    'middle': (draw([(.16, 18, .14), (.50, 324, .13), (.84, 18, .14)], high=11), (25.5, 9.4)),
    'late': (draw([(.18, -22, .16), (.40, 34, .12), (.66, 334, .13), (.90, -4, .1)], tilt=3), (31, 9.4)),
    'wide': (draw([(.10, -20, .1), (.48, 384, .17), (.90, -24, .1)], high=9), (26, 9.4)),
}
left, right, (line, (cx, cy)) = 1.4, 42.6, MARKS[sys.argv[1] if len(sys.argv) > 1 else 'early']
at = lambda x, y: (round((x - left) * UNIT), round(BASE - y * UNIT))

def ribbon(pen, points):
    p, sides = [((x - left) * UNIT, BASE - y * UNIT) for x, y in points], ([], [])
    for i, (x, y) in enumerate(p):
        (ax, ay), (bx, by) = p[max(0, i - 1)], p[min(len(p) - 1, i + 1)]; d = math.hypot(bx - ax, by - ay); nx, ny = -(by - ay) / d * LINE / 2, (bx - ax) / d * LINE / 2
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
