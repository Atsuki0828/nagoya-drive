# 出力: net.json（停止位置付き）/ chunks.json / props.json / bld.json
import json, pickle, math, collections, base64, struct, time
import shapely
from shapely.geometry import Polygon, box, LineString, MultiPolygon
from shapely.ops import unary_union
from shapely.strtree import STRtree
import shapely.prepared
# 巨大ジオメトリを四分木で分割して局所演算を速くする
class Tiled:
    def __init__(self, g, maxc=3000):
        self.parts = []
        def rec(gg, x0, z0, x1, z1, depth=0):
            if gg.is_empty: return
            if shapely.get_num_coordinates(gg) <= maxc or depth > 12:
                for p in getattr(gg, 'geoms', [gg]):
                    if not p.is_empty: self.parts.append(p)
                return
            mx, mz = (x0 + x1) / 2, (z0 + z1) / 2
            for bx in (box(x0, z0, mx, mz), box(mx, z0, x1, mz), box(x0, mz, mx, z1), box(mx, mz, x1, z1)):
                rec(gg.intersection(bx), *bx.bounds, depth + 1)
        b = g.bounds
        rec(g, b[0] - 1, b[1] - 1, b[2] + 1, b[3] + 1)
        self.tree = STRtree(self.parts)
    def local(self, g):
        idx = self.tree.query(g)
        return [self.parts[i] for i in idx]
    def inter(self, g):
        poly = g.geom_type in ('Polygon', 'MultiPolygon')
        res = [g.intersection(p) for p in self.local(g)]
        res = [r for r in res if not r.is_empty]
        if not res: return Polygon() if poly else LineString()
        return unary_union(res) if len(res) > 1 else res[0]
    def diff(self, g):
        loc = self.local(g)
        return g.difference(unary_union(loc)) if loc else g
T0 = time.time()
def log(*a): print(f'[{time.time() - T0:6.1f}s]', *a, flush=True)
HALF = 4950.0
SQ = box(-HALF, -HALF, HALF, HALF)
G = pickle.load(open('data/graph.pkl', 'rb'))
nodes, edges, node_h, deg = G['nodes'], G['edges'], G['node_h'], G['deg']
RANK = {'motorway': 9, 'motorway_link': 8, 'trunk': 8, 'trunk_link': 7, 'primary': 7, 'primary_link': 6, 'secondary': 6, 'secondary_link': 5,
        'tertiary': 5, 'tertiary_link': 4, 'unclassified': 3, 'residential': 3, 'living_street': 2, 'service': 1, 'pedestrian': 0, 'ring': 6}
for e in edges:
    e['rank'] = RANK[e['c']]
    e['elev'] = max(e['H']) > 3
    e['line'] = LineString(e['P'])
    lanes = e['lf'] + e['lb']
    e['hc'] = (lanes * e['lw'] + e['med']) / 2 + 0.25  # 車道の半幅
T0 = time.time()
def log(*a): print(f'[{time.time() - T0:6.1f}s]', *a, flush=True)
HALF = 4950.0; CH = 250
G = pickle.load(open('data/graph.pkl', 'rb'))
S = pickle.load(open('data/surf.pkl', 'rb'))
net = json.load(open('out/map/net.json'))
# リンクの停止位置
for i, e in enumerate(net['edges']):
    del e[17:]
    e.append(S['link_stop'].get((i, 1), -1)); e.append(S['link_stop'].get((i, -1), -1))
json.dump(net, open('out/map/net.json', 'w'), ensure_ascii=False, separators=(',', ':'))
log('net.json')

C, Sw, W = S['C'], S['S'], S['W']
# 公園・駐車場
greens, parks = [], []
for typ, ring, holes in net['areas']:
    try: p = Polygon([(ring[i], ring[i + 1]) for i in range(0, len(ring), 2)]).buffer(0)
    except Exception: continue
    (greens if typ == 1 else parks if typ == 3 else []).append(p)
CT = Tiled(C); WT = Tiled(W) if not W.is_empty else None
log('tiled C')
def cut(g):
    g = g.buffer(0)
    g = CT.diff(g)
    return WT.diff(g) if WT else g
Gr = Tiled(cut(unary_union(greens))) if greens else None
Pk = Tiled(cut(unary_union(parks))) if parks else None
ST = Tiled(Sw)
log('green/parking')

def enc_poly(g, prec=0.1):
    out = []
    polys = [g] if g.geom_type == 'Polygon' else [x for x in getattr(g, 'geoms', []) if x.geom_type == 'Polygon']
    for p in polys:
        if p.area < 0.5: continue
        p = p.simplify(0.08)
        if p.is_empty or p.geom_type != 'Polygon': continue
        rings = [p.exterior] + list(p.interiors)
        enc = []
        for r in rings:
            cs = list(r.coords)[:-1]
            if len(cs) < 3: continue
            enc.append([int(round(v * 10)) for c in cs for v in c])
        if enc: out.append(enc)
    return out
def enc_lines(g):
    parts = [g] if g.geom_type == 'LineString' else [x for x in getattr(g, 'geoms', []) if x.geom_type == 'LineString']
    return [[int(round(v * 100)) for c in p.coords for v in c] for p in parts if p.length > 0.5]

mk_geoms = {k: [LineString([(v[i], v[i + 1]) for i in range(0, len(v), 2)]) for v in vs] for k, vs in S['mk'].items()}
mk_tree = {k: shapely.STRtree(v) for k, v in mk_geoms.items()}
NC_all = None
chunks = {}
n = int(math.ceil(HALF * 2 / CH))
for ix in range(n):
    for iz in range(n):
        x0 = -HALF + ix * CH; z0 = -HALF + iz * CH
        sq = box(x0, z0, x0 + CH, z0 + CH)
        ch = {}
        cc = CT.inter(sq)
        ch['c'] = enc_poly(cc)
        nn = sq.difference(cc)
        ch['n'] = enc_poly(WT.diff(nn) if WT else nn)
        ch['s'] = enc_poly(ST.inter(sq))
        ch['g'] = enc_poly(Gr.inter(sq)) if Gr else []
        ch['p'] = enc_poly(Pk.inter(sq)) if Pk else []
        m = {}
        for k, tr in mk_tree.items():
            ls = []
            for i in tr.query(sq):
                gi = mk_geoms[k][i].intersection(sq)
                if not gi.is_empty: ls += enc_lines(gi)
            if ls: m[k] = ls
        ch['m'] = m
        ch['x'] = [c for c in S['crosswalks'] if x0 <= c[0] < x0 + CH and z0 <= c[1] < z0 + CH]
        ch['l'] = [l for l in S['stoplines'] if x0 <= (l[0] + l[2]) / 2 < x0 + CH and z0 <= (l[1] + l[3]) / 2 < z0 + CH]
        chunks[f'{ix},{iz}'] = ch
    log('row', ix, '/', n)
out = {'ch': CH, 'half': HALF, 'n': n, 'chunks': chunks}
s = json.dumps(out, separators=(',', ':'))
open('out/map/chunks.json', 'w').write(s)
log('chunks.json', len(s) / 1e6, 'MB')
props = {k: S[k] for k in ('signals', 'signs', 'trees', 'lights', 'piers')}
s = json.dumps(props, separators=(',', ':'))
open('out/map/props.json', 'w').write(s)
log('props.json', len(s) / 1e6, 'MB')
# 建物（チャンク順に並べる）
recs = []
for p, (h, u, st) in zip(S['bpolys'], S['bmeta']):
    p = p.simplify(0.25)
    if p.geom_type != 'Polygon' or p.is_empty: continue
    cs = list(p.exterior.coords)[:-1]
    if len(cs) < 3: continue
    c = p.centroid
    k = (int((c.x + HALF) // CH), int((c.y + HALF) // CH))
    recs.append((k, cs, h, u, st))
recs.sort(key=lambda r: r[0])
buf = bytearray(struct.pack('<I', len(recs)))
for k, cs, h, u, st in recs:
    buf += struct.pack('<HHBB', len(cs), min(65535, int(h * 10)), u, min(255, st))
    for x, z in cs: buf += struct.pack('<hh', int(round(x * 4)), int(round(z * 4)))
json.dump({'b64': base64.b64encode(bytes(buf)).decode()}, open('out/map/bld.json', 'w'))
log('bld.json', len(buf) / 1e6, 'MB raw', len(recs))
