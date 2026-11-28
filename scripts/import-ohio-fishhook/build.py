"""Ohio DOT fish-hook roundabout arrows (SCD TC-71.10, Word and Symbol Pavement
Markings, sheet 1, "FISH-HOOK ARROW (ROUNDABOUTS)", revised 07-17-2026):
https://www.dot.state.oh.us/SCDs/Traffic/TC_07110.pdf

Run from an empty work directory holding the downloaded PDF as TC_07110.pdf:
  pdftocairo -svg -f 1 -l 1 TC_07110.pdf oh1.svg
  python3 -I svgsegs.py oh1.svg oh1.json
  python3 -I build.py <repo>/assets/markings/ohio.js

The detail is drawn elongation-compressed: its callouts fix a horizontal scale
(9.67 ft overall width, 1 ft stem, 4.17 ft from the left tip to the lane
center) and a separate vertical one (20.67 ft overall, 8.5 ft between the
through and left tips, 4.33 ft through head, 5.5 ft right tip). Both are
applied, so every callout is reproduced (checked below).

Elements (sheet's diagram): 0 dot (only for the leftmost lane), 1 left,
2 through, 3 right. The sheet draws 1+2 (with the stem) and 3 (with the
stem) as separate fills and the dot. Through alone: the shaft's hidden left
edge is its right edge shifted the 1 ft stem width (the shaft is a constant
1 ft wide horizontally). Left alone: the turn's outer corner, hidden behind
the through shaft, is a cubic tangent to the left branch's top edge and to
the shaft's right edge (derived, not drawn).
"""
import json, sys, math
segs = json.load(open('oh1.json'))
fills = [s['pts'] for s in segs if s['fill'] and s['fill'].startswith('rgb(0%') and len(s['pts']) > 50]
box = lambda p: (min(x for x, _ in p), min(y for _, y in p), max(x for x, _ in p), max(y for _, y in p))
# The three large fills inside the fish-hook detail (right half, lower area of sheet 1).
cand = [p for p in fills if 1500 < box(p)[0] and box(p)[2] < 1900 and 900 < box(p)[1] and box(p)[3] < 1400 and (box(p)[2] - box(p)[0]) > 40]
lt = max(cand, key=lambda p: box(p)[3] - box(p)[1])            # left + through + stem
dot = min(cand, key=lambda p: (box(p)[2] - box(p)[0]) * (box(p)[3] - box(p)[1]))
rt = [p for p in cand if p is not lt and p is not dot][0]       # right + stem
X0 = box(lt)[0]; X1 = box(rt)[2]; Ytop = box(lt)[1]; Ybot = max(box(lt)[3], box(rt)[3])
sx = (X1 - X0) / 9.67; sy = (Ybot - Ytop) / 20.67
xc = X0 + 4.17 * sx                                              # center of lane
ft = lambda p: [round((p[0] - xc) / sx, 4), round((Ybot - p[1]) / sy, 4)]
def dedupe(r):
    out = [r[0]]
    for q in r[1:]:
        if math.dist(q, out[-1]) > 0.05: out.append(q)
    if math.dist(out[0], out[-1]) < 0.05: out.pop()
    return out
lt, rt, dot = dedupe(lt), dedupe(rt), dedupe(dot)
stem = min(abs(a[0] - b[0]) for a in lt for b in lt if abs(a[1] - Ybot) < 1 and abs(b[1] - Ybot) < 1 and abs(a[0] - b[0]) > 5)
# Locate the left branch: its head tip is the leftmost point; its top edge ends
# where the outline turns up the through shaft's left edge.
tip = min(range(len(lt)), key=lambda i: lt[i][0])
n = len(lt)
# Walk forward from the tip to the first point right of the stem's left edge (top edge end).
stem_left = min(x for x, y in lt if abs(y - Ybot) < 1)
k = tip
while lt[k % n][0] < stem_left + 2: k += 1
top_end = k % n
# Walk backward from the tip along the branch's bottom edge until it meets the
# shifted right edge (where the S-curve continues down to the stem).
right_edge = [p for p in lt if p[0] > xc - 0.2 * sx]
def right_x(y):
    best = None
    for i in range(len(lt)):
        a, b = lt[i], lt[(i + 1) % n]
        if (a[1] - y) * (b[1] - y) <= 0 and a[1] != b[1] and min(a[0], b[0]) > lt[top_end][0] + stem * 0.5:
            x = a[0] + (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1])
            best = x if best is None else max(best, x)
    return best
j = tip
while True:
    j -= 1; p = lt[j % n]
    rx = right_x(p[1])
    if p[1] > lt[top_end][1] + 10 and rx and abs((rx - stem) - p[0]) < 0.6: break
join = j % n
# Through alone: left edge = right edge shifted by the stem width between the
# join and the top edge end.
y_from, y_to = lt[join][1], lt[top_end][1]
ys = [y_from - (y_from - y_to) * t / 40 for t in range(1, 40)]
shifted = [(right_x(y) - stem, y) for y in ys]
def path(a, b):  # ring points from index a to b inclusive (forward)
    out, i = [], a
    while True:
        out.append(lt[i]);
        if i == b: break
        i = (i + 1) % n
    return out
through = path(top_end, join) if False else None
# lt ring orientation: from the join, forward goes ... we build both pieces generically.
fwd = path(join, top_end)          # join -> ... -> tip -> ... -> top end (the left branch)
rest = path(top_end, join)         # top end -> through shaft/head -> right edge -> stem -> join
if lt[tip] in rest:                # orientation guard: the branch must contain the tip
    fwd, rest = rest, fwd
through_only = rest + shifted[::-1] if math.dist(rest[-1], shifted[-1]) < math.dist(rest[-1], shifted[0]) else rest + shifted
# Left alone: drop the through shaft and head above the branch; close the outer
# corner with a cubic from the branch's top-edge end to the right edge.
y_corner = y_to + (y_from - y_to) * 0.35
k2 = min(range(n), key=lambda i: abs(lt[i][1] - y_corner) + (0 if lt[i][0] > xc else 1e3))
P0, P3 = lt[top_end], lt[k2]
t0 = (P0[0] - lt[(top_end - 1) % n][0], P0[1] - lt[(top_end - 1) % n][1])
t3 = (lt[(k2 + 1) % n][0] - P3[0], lt[(k2 + 1) % n][1] - P3[1])
L = math.dist(P0, P3) / 2.5
nt0 = math.hypot(*t0) or 1; nt3 = math.hypot(*t3) or 1
c1 = (P0[0] + t0[0] / nt0 * L, P0[1] + t0[1] / nt0 * L); c2 = (P3[0] - t3[0] / nt3 * L, P3[1] - t3[1] / nt3 * L)
curve = [((1-u)**3*P0[0]+3*(1-u)**2*u*c1[0]+3*(1-u)*u*u*c2[0]+u**3*P3[0], (1-u)**3*P0[1]+3*(1-u)**2*u*c1[1]+3*(1-u)*u*u*c2[1]+u**3*P3[1]) for u in [i/16 for i in range(1, 16)]]
after = []
i = k2
while True:
    after.append(lt[i])
    if i == join: break
    i = (i + 1) % n
left_only = fwd + curve + after
def ring(r): return [ft(p) for p in r]
def ccw(r):
    a = sum(r[i][0] * r[(i+1) % len(r)][1] - r[(i+1) % len(r)][0] * r[i][1] for i in range(len(r)))
    return r if a > 0 else r[::-1]
E = {1: ccw(ring(left_only)), 2: ccw(ring(through_only)), 3: ccw(ring(rt)), 12: ccw(ring(lt))}
oval = ring(dot)
SRC = 'Ohio DOT SCD TC-71.10 sheet 1 (rev. 07-17-2026), Fish-Hook Arrow (Roundabouts)'
COMBOS = {'ohLeft': ([1], 6.5, 14.67), 'ohThrough': ([2], 3.833, 20.67), 'ohRight': ([3], 7.0, 8.0),
          'ohLeftThrough': ([12], 6.5, 20.67), 'ohLeftRight': ([1, 3], 9.67, 14.67),
          'ohThroughRight': ([2, 3], 7.0, 20.67), 'ohLeftThroughRight': ([12, 3], 9.67, 20.67)}
out = {}
for key, (parts, w, h) in COMBOS.items():
    rings = [E[p] for p in parts]
    pts = [q for r in rings for q in r]
    W = max(q[0] for q in pts) - min(q[0] for q in pts); H = max(q[1] for q in pts) - min(q[1] for q in pts)
    print(f'{key}: {W:.2f} x {H:.2f} ft (table {w} x {h})')
    out[key] = {'source': SRC, 'width': round(W, 3), 'length': round(H, 3), 'stem': 0,
                'shapes': [{'rule': 'nonzero', 'rings': rings}], 'oval': oval}
ow = max(q[0] for q in oval) - min(q[0] for q in oval); oh = max(q[1] for q in oval) - min(q[1] for q in oval)
print(f'dot {ow:.2f} x {oh:.2f} ft (callouts 2.33 x 3.33); stem {stem / sx:.3f} ft')
open(sys.argv[1], 'w').write('/* Generated by scripts/import-ohio-fishhook/build.py; see assets/markings/SOURCES.md. */\n'
    'Object.assign((globalThis.StripeMaker ??= {}).markingSymbols ??= {}, ' + json.dumps(out, separators=(',', ':')) + ');\n')
