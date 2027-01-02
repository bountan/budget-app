# Draws the sign for hidden amounts as a font with one character, so that it works in texts, fields and charts alike.
# Run: python3 tools/conceal-font.py, needs fonttools and brotli. The line takes the color of the text, the circle has an own color.
import math, sys
from fontTools.colorLib.builder import buildCOLR, buildCPAL
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen

UNIT, BASE, LINE = 1250 / 24, 970, 70
# Smooth line through points, like a pen that does not stop
def pen(p,n=12):
    P=[p[0]]+p+[p[-1]]; out=[]
    for i in range(1,len(P)-2):
        a,b,c,d=P[i-1:i+3]
        for k in range(n):
            t=k/n; out.append(tuple(.5*(2*b[j]+(c[j]-a[j])*t+(2*a[j]-5*b[j]+4*c[j]-d[j])*t*t+(3*b[j]-a[j]-3*c[j]+d[j])*t**3) for j in(0,1)))
    return out+[p[-1]]
mix=lambda v,t:(lambda i:v[i]+(v[min(i+1,len(v)-1)]-v[i])*(1-math.cos((t*(len(v)-1)-i)*math.pi))/2)(min(int(t*(len(v)-1)),len(v)-1))
def loops(sizes,pace,lean=.25,base=(13,12.5,13.4,12.6,13),n=300,turn=0):
    out=[]; x=0
    for i in range(n+1):
        t=i/n; f=turn+t*(len(sizes)-1)*2*math.pi; r=mix(sizes,t); x+=mix(pace,t)/n; y=mix(base,t)+r*math.cos(f); out.append((x+r*.8*math.sin(f)-(y-12.4)*lean,y))
    lo=min(p[0] for p in out); hi=max(p[0] for p in out); return [(2+(p[0]-lo)*40/(hi-lo),p[1]) for p in out]
fit=lambda p:(lambda lo,hi:[(2+(x-lo)*40/(hi-lo),y) for x,y in p])(min(q[0] for q in p),max(q[0] for q in p))
# Strokes to and fro. Every turn gets two points, so that it stays round.
def strokes(start,turns,end):
    return pen([start]+[q for i,(x,y) in enumerate(turns) for q in ([(x-.75,y+.5),(x+.35,y+.55)] if i%2==0 else [(x-.35,y-.55),(x+.75,y-.5)])]+end)
MARKS = {k: ([p], (29, 9.4)) for k, p in {
 'loops': loops([1.2,5.2,3.6,5.6,2.8,4.2,.8],[9,24,24,30,28,34,60]),
 'zigzag': strokes((2,14.4),[(9,7),(7.6,17.6),(15.6,6.2),(13.6,18.2),(21.6,7.6),(19.8,17.2),(27.4,6.6),(25.8,17.6),(32.4,8.8),(31.4,16)],[(35.6,12),(38.4,11.4),(42,13)]),
 'tangle': fit([(13+19*t+11*math.cos(2*math.pi*3.35*t+3.5)*(1-.2*t)+9*max(0,t-.86)**1*6,12.4+(4.9-1.1*math.sin(5*t))*math.sin(2*math.pi*3.35*t+3.5)*(1-.45*max(0,t-.8)*5)+.8*math.sin(9*t)) for t in (i/300 for i in range(301))]),
 'writing': pen([(2,13.4),(4.6,10),(7,10.2),(6.6,14.6),(9.8,13.4),(12.8,6.4),(11,5.8),(11.4,15),(14.6,13.2),(16.8,10.4),(17.6,14.8),(20.4,10.6),(21.8,14.8),(25,12.6),(27.6,9.9),(25.4,9.6),(25.4,14.2),(29.2,14),(31.6,11),(33,14.4),(36.4,12.3),(42,12.9)]),
}.items()}
left, right, (lines, (cx, cy)) = 1.4, 42.6, MARKS[sys.argv[1] if len(sys.argv) > 1 else 'tangle']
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
stroke = lambda pen: [ribbon(pen, l) for l in lines]
width, names = round((right - left) * UNIT), ['.notdef', 'mark', 'circle', 'stroke']
f = FontBuilder(1000, isTTF=True); f.setupGlyphOrder(names); f.setupCharacterMap({0xE000: 'mark'})
f.setupGlyf({'.notdef': glyph(lambda p: None), 'mark': glyph(stroke), 'circle': glyph(round_), 'stroke': glyph(stroke)})
glyf = f.font['glyf']; f.setupHorizontalMetrics({n: (width, getattr(glyf[n], 'xMin', 0) or 0) for n in names}); f.setupHorizontalHeader(ascent=950, descent=-250)
f.setupNameTable({'familyName': 'Concealed', 'styleName': 'Regular'}); f.setupOS2(sTypoAscender=950, sTypoDescender=-250, usWinAscent=1000, usWinDescent=300); f.setupPost()
f.font['COLR'] = buildCOLR({'mark': [('circle', 0), ('stroke', 0xFFFF)]}, version=0); f.font['CPAL'] = buildCPAL([[(0.62, 0.69, 0.79, 0.68)]])
f.font.flavor = 'woff2'; f.save(sys.argv[2] if len(sys.argv) > 2 else 'src/ui/conceal.woff2')
