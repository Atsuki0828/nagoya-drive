# 街路樹・街灯のみ再計算（中央分離帯の幅が狭いところには植えない）
import pickle, math, random, time, json
import shapely, shapely.prepared
from shapely.geometry import Point, LineString, Polygon
from shapely.ops import unary_union
from shapely.strtree import STRtree
random.seed(3)
T0 = time.time()
def log(*a): print(f'[{time.time() - T0:6.1f}s]', *a, flush=True)
RANK = {'motorway': 9, 'motorway_link': 8, 'trunk': 8, 'trunk_link': 7, 'primary': 7, 'primary_link': 6, 'secondary': 6, 'secondary_link': 5,
        'tertiary': 5, 'tertiary_link': 4, 'unclassified': 3, 'residential': 3, 'living_street': 2, 'service': 1, 'pedestrian': 0, 'ring': 6}
G = pickle.load(open('data/graph.pkl', 'rb')); edges = G['edges']
for e in edges: e['rank'] = RANK[e['c']]; e['elev'] = max(e['H']) > 3
C, J, S, W, jnode_r = pickle.load(open('data/CJS.pkl', 'rb'))
Sd = pickle.load(open('data/surf.pkl', 'rb'))
bpolys = Sd['bpolys']; BT = STRtree(bpolys)
Cprep = shapely.prepared.prep(C); Sprep = shapely.prepared.prep(S)
deck = unary_union([LineString(e['P']).buffer(e['w'] / 2 + 0.6, cap_style='flat') for e in edges if e['elev'] and max(e['H']) > 2.5])
Dprep = shapely.prepared.prep(deck.buffer(3.0))
Jfar = shapely.prepared.prep(J.buffer(5))
log('prep')
def in_bld(x, z, r=0.0):
    q = Point(x, z).buffer(r) if r > 0 else Point(x, z)
    return any(bpolys[i].intersects(q) for i in BT.query(q))
def at(e, s):
    P = e['P']; acc = 0
    for k in range(len(P) - 1):
        L = math.dist(P[k], P[k + 1])
        if acc + L >= s or k == len(P) - 2:
            t = max(0, min(1, (s - acc) / (L or 1e-9)))
            return (P[k][0] + (P[k + 1][0] - P[k][0]) * t, P[k][1] + (P[k + 1][1] - P[k][1]) * t, (P[k + 1][0] - P[k][0]) / (L or 1), (P[k + 1][1] - P[k][1]) / (L or 1))
        acc += L
def inC(x, z): return Cprep.contains(Point(x, z))
def walk_out(x, z, nx, nz, maxd=25, step=0.4):
    d = 0
    while d < maxd:
        if not inC(x + nx * d, z + nz * d): return d
        d += step
    return None
def strip_width(x, z, nx, nz, maxd=30, step=0.5):
    d = 0.5
    while d < maxd:
        px, pz = x + nx * d, z + nz * d
        if inC(px, pz): return d
        d += step
    return maxd
trees, lights = [], []
for e in edges:
    if e['elev'] or e['rank'] < 5 or e['c'].endswith('_link') or e['c'] == 'ring': continue
    L = e['L']
    for sg in (1, -1):
        s = 6.0; k = 0
        while s < L - 6:
            x, z, tx, tz = at(e, s)
            lx, lz = tz * sg, -tx * sg
            d = walk_out(x, z, lx, lz, 14)
            if d is not None:
                ox, oz = x + lx * d, z + lz * d
                wide = strip_width(ox, oz, lx, lz) > 5.5
                tpx, tpz = x + lx * (d + 1.3), z + lz * (d + 1.3)
                P = Point(tpx, tpz)
                ok = wide and Sprep.contains(P.buffer(0.8)) and not Jfar.contains(P) and not Dprep.contains(P) and not in_bld(tpx, tpz, 1.6)
                if ok and random.random() < 0.85: trees.append([round(tpx, 2), round(tpz, 2)])
                if k % 3 == (0 if sg > 0 else 1) and (wide or e['lb'] > 0):
                    lpx, lpz = x + lx * (d + 0.5), z + lz * (d + 0.5)
                    Q = Point(lpx, lpz)
                    if Sprep.contains(Q) and not Dprep.contains(Q) and not in_bld(lpx, lpz, 0.3) and not inC(lpx, lpz):
                        lights.append([round(lpx, 2), round(lpz, 2), round(math.atan2(-lx, -lz), 4), round(min(2.2, d), 2)])
            s += 11; k += 1
log('street trees', len(trees), 'lights', len(lights))
old = Sd['trees']
net = json.load(open('out/map/net.json'))
parks = []
for typ, ring, holes in net['areas']:
    if typ != 1: continue
    try: parks.append(Polygon([(ring[i], ring[i + 1]) for i in range(0, len(ring), 2)]).buffer(0))
    except Exception: pass
PP = shapely.prepared.prep(unary_union(parks))
pk = [t for t in old if PP.contains(Point(*t))]
trees += pk
log('park trees', len(pk))
viol = sum(1 for t in trees if inC(*t))
log('trees in road', viol)
Sd['trees'] = trees; Sd['lights'] = lights
pickle.dump(Sd, open('data/surf.pkl', 'wb'))
props = {k: Sd[k] for k in ('signals', 'signs', 'trees', 'lights', 'piers')}
json.dump(props, open('out/map/props.json', 'w'), separators=(',', ':'))
log('saved')
