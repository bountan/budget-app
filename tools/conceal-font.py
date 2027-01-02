# Draws the sign for hidden amounts as a font with one character, so that it works in texts, fields and charts alike.
# Run: python3 tools/conceal-font.py, needs fonttools and brotli. The line takes the color of the text, the circle has an own color.
import math
from fontTools.colorLib.builder import buildCOLR, buildCPAL
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen

UNIT, BASE = 1250 / 24, 970
# A straight line with the circle behind its left part, on the grid of the icons with a height of 24: start, end and height of the line, center of the circle, width of the character
(x1, x2, y), (cx, cy), wide = (1, 41, 12), (11, 9.6), 42
at = lambda x, y: (round(x * UNIT), round(BASE - y * UNIT))

def line(pen, thick):
    h = thick / 2 / UNIT; pen.moveTo(at(x1, y + h)); [pen.lineTo(at(*q)) for q in ((x1, y - h), (x2, y - h), (x2, y + h))]; pen.closePath()

def glyph(draw):
    pen = TTGlyphPen(None); draw(pen); return pen.glyph()

round_ = lambda pen: (pen.moveTo(at(cx + 8.4, cy)), [pen.lineTo(at(cx + 8.4 * math.cos(a), cy + 8.4 * math.sin(a))) for a in (i / 48 * 2 * math.pi for i in range(1, 48))], pen.closePath())
def build(file, family, thick):
    stroke = lambda pen: line(pen, thick)
    width, names = round(wide * UNIT), ['.notdef', 'mark', 'circle', 'stroke']
    f = FontBuilder(1000, isTTF=True); f.setupGlyphOrder(names); f.setupCharacterMap({0xE000: 'mark'})
    f.setupGlyf({'.notdef': glyph(lambda p: None), 'mark': glyph(stroke), 'circle': glyph(round_), 'stroke': glyph(stroke)})
    glyf = f.font['glyf']; f.setupHorizontalMetrics({n: (width, getattr(glyf[n], 'xMin', 0) or 0) for n in names}); f.setupHorizontalHeader(ascent=950, descent=-250)
    f.setupNameTable({'familyName': family, 'styleName': 'Regular'}); f.setupOS2(sTypoAscender=950, sTypoDescender=-250, usWinAscent=1000, usWinDescent=300); f.setupPost()
    f.font['COLR'] = buildCOLR({'mark': [('circle', 0), ('stroke', 0xFFFF)]}, version=0); f.font['CPAL'] = buildCPAL([[(0.62, 0.69, 0.79, 0.68)]])
    f.font.flavor = 'woff2'; f.save(file)

# The line is about 1.1 pixels wide like in the icons, so large amounts need a finer font
build('src/ui/conceal.woff2', 'Concealed', 68)
build('src/ui/conceal-large.woff2', 'Concealed Large', 42)
