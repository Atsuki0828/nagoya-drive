# 道路の面（PLATEAU）+ OSM → 車道・歩道・交差点・区画線・停止線・横断歩道・信号柱・標識・街路樹・街灯・橋脚
import json, pickle, math, collections, random, time, os
import numpy as np
import shapely
from shapely.geometry import Polygon, MultiPolygon, LineString, Point, box, MultiLineString
from shapely.ops import unary_union
from shapely.strtree import STRtree

random.seed(3)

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

# ---------- PLATEAU 道路面 ----------
R0 = json.load(open('data/roads.json'))
def rings_to_polys(rings):
    out, cur = [], None
    for r in rings:
        pts = [(r[i] / 10, r[i + 1] / 10) for i in range(0, len(r), 2)]
        if len(pts) < 3: continue
        a = 0
        for i in range(len(pts)):
            x1, y1 = pts[i]; x2, y2 = pts[(i + 1) % len(pts)]; a += x1 * y2 - x2 * y1
        if a > 0 or cur is None:
            if cur: out.append(cur)
            cur = [pts, []]
        else:
            cur[1].append(pts)
    if cur: out.append(cur)
    res = []
    for sh, hs in out:
        try:
            p = Polygon(sh, hs).buffer(0)
            if not p.is_empty: res.append(p)
        except Exception: pass
    return res
pieces = []
for pid, rings, sect, width, lanes, func in R0['pieces']:
    for p in rings_to_polys(rings): pieces.append((p, sect, func))
log('plateau polys', len(pieces))
# 高架（OSMの高架中心線）・地上道路のバッファ
elev_lines = [e['line'].buffer(e['w'] / 2 + 1.5, cap_style='flat') for e in edges if e['elev']]
E = unary_union(elev_lines)
gnd = [e['line'].buffer(e['hc'] + 1, cap_style='flat') for e in edges if not e['elev'] and e['rank'] >= 1 and e['c'] != 'ring']
Gd = unary_union(gnd)
ET = Tiled(E); GdT = Tiled(Gd)
log('elev/ground buffers')
keep = []
for p, sect, func in ([] if os.path.exists('data/R.pkl') else pieces):
    if sect == '橋・高架' or func == '高速自動車国道' or sect == 'トンネル':
        a = p.area or 1
        if ET.inter(p).area / a > 0.45 and GdT.inter(p).area / a < 0.35: continue
        if sect == 'トンネル': continue
    keep.append(p)
if os.path.exists('data/R.pkl'): R = pickle.load(open('data/R.pkl', 'rb'))
else:
    R = unary_union(keep).intersection(SQ)
    R = shapely.set_precision(R, 0.05)
    pickle.dump(R, open('data/R.pkl', 'wb'))
log('R area km2', R.area / 1e6)

# ---------- 車道 ----------
ring_e = [e for e in edges if e['c'] == 'ring']
Cparts = []
Rb = Tiled(R.buffer(0.3))
log('Rb tiles', len(Rb.parts))
for e in edges:
    if e['elev'] or e['c'] in ('pedestrian',): continue
    L = e['line']
    if e['c'] == 'ring':
        Cparts.append(L.buffer(e['hc'], cap_style='flat')); continue
    if e['rank'] >= 4:
        b = L.buffer(e['hc'], cap_style='flat', join_style='round')
        bi = Rb.inter(b)
        Cparts.append(bi if bi.area > b.area * 0.55 else b)
    elif e['c'] == 'service':
        Cparts.append(L.buffer(1.7, cap_style='flat'))
    else:
        b = L.buffer(max(e['hc'], 3.6), cap_style='flat')
        bi = Rb.inter(b)
        Cparts.append(bi if bi.area > L.length * 3.0 else L.buffer(2.2, cap_style='flat'))
C = unary_union(Cparts)
log('C parts unioned')
# 交差点
Jd = []
jnode_r = {}
inc = collections.defaultdict(list)
for i, e in enumerate(edges):
    if e['elev']: continue
    inc[e['a']].append(i); inc[e['b']].append(i)
for v, es in inc.items():
    if len(es) < 3: continue
    if all(edges[i]['c'] == 'service' for i in es): continue
    r = min(18.0, max(edges[i]['hc'] for i in es if edges[i]['c'] != 'service') + 1.2)
    jnode_r[v] = r
    Jd.append(Point(nodes[v]).buffer(r, 16))
J = unary_union(Jd).intersection(unary_union([C, R]).buffer(0.2))
C = unary_union([C, J]).intersection(SQ)
C = shapely.set_precision(C.buffer(0.15).buffer(-0.15), 0.05)
J = shapely.set_precision(J, 0.05)
log('C area km2', C.area / 1e6, 'J', J.area / 1e6)
# 水面
water = []
for typ, ring, holes in json.load(open('out/map/net.json'))['areas']:
    if typ == 2:
        try: water.append(Polygon([(ring[i], ring[i + 1]) for i in range(0, len(ring), 2)]).buffer(0))
        except Exception: pass
W = unary_union(water) if water else Polygon()
C_noW = C  # 橋の上は車道優先
S = R.difference(C).difference(W)
S = MultiPolygon([p for p in getattr(S, 'geoms', [S]) if p.geom_type == 'Polygon' and p.area > 3 and p.area / max(p.length, 1e-6) > 0.35])
S = shapely.set_precision(S, 0.05)
log('S area km2', S.area / 1e6)

pickle.dump((C, J, S, W, jnode_r), open('data/CJS.pkl', 'wb'))
log('cached CJS')
# ---------- 建物 ----------
import base64, struct
B0 = json.load(open('data/bldg.json'))
raw = base64.b64decode(B0['b64']); nb = struct.unpack_from('<I', raw, 0)[0]; off = 4
blds = []
for i in range(nb):
    k, h, u, st = struct.unpack_from('<HHBB', raw, off); off += 6
    pts = [struct.unpack_from('<hh', raw, off + j * 4) for j in range(k)]; off += k * 4
    pts = [(x / 4, z / 4) for x, z in pts]
    blds.append((pts, h / 10, u, st))
bpolys, bmeta = [], []
Cidx = STRtree([C]) if False else None
for pts, h, u, st in blds:
    if len(pts) < 3: continue
    cx = sum(p[0] for p in pts) / len(pts); cz = sum(p[1] for p in pts) / len(pts)
    if abs(cx) > HALF - 12 or abs(cz) > HALF - 12: continue
    try:
        p = Polygon(pts)
        if not p.is_valid: p = p.buffer(0)
        if p.geom_type != 'Polygon' or p.area < 8: continue
    except Exception: continue
    bpolys.append(p); bmeta.append((h, u, st))
log('buildings in square', len(bpolys))
# 車道に食い込む建物を除外
Cprep = shapely.prepared.prep(C)
CT = Tiled(C)
keepb = []
btree_all = STRtree(bpolys)
for i, p in enumerate(bpolys):
    if Cprep.intersects(p):
        ia = CT.inter(p).area
        if ia > 12 or ia > p.area * 0.12: continue
    keepb.append(i)
bpolys = [bpolys[i] for i in keepb]; bmeta = [bmeta[i] for i in keepb]
BT = STRtree(bpolys)
log('buildings kept', len(bpolys))

# ---------- 便利関数 ----------
Sprep = shapely.prepared.prep(S)
Rprep = shapely.prepared.prep(R)
Jprep = shapely.prepared.prep(J)
deck = unary_union([e['line'].buffer(e['w'] / 2 + 0.6, cap_style='flat') for e in edges if e['elev'] and max(e['H']) > 2.5])
deckLow = unary_union([LineString([(p[0], p[1]) for p, h in zip(e['P'], e['H'])]).buffer(e['w'] / 2 + 0.6, cap_style='flat') for e in edges if e['elev'] and min(e['H']) < 9])
Dprep = shapely.prepared.prep(deck.buffer(3.0))
DLprep = shapely.prepared.prep(deckLow.buffer(1.0))
def in_bld(x, z, r=0.0):
    p = Point(x, z)
    q = p.buffer(r) if r > 0 else p
    for i in BT.query(q):
        if bpolys[i].intersects(q): return True
    return False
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
    """(x,z) から (nx,nz) 方向へ進み、車道の外に出た位置までの距離"""
    d = 0
    while d < maxd:
        if not inC(x + nx * d, z + nz * d): return d
        d += step
    return None

# ---------- 交差点への進入点・横断歩道・停止線 ----------
cl_of_node = {}
for ci, cl in enumerate(G['clusters']):
    for v in cl['n']: cl_of_node[v] = ci
Jb = J.boundary
crosswalks, stoplines, link_stop = [], [], {}
cw_seen = set()
for i, e in enumerate(edges):
    if e['elev'] or e['rank'] < 3 or e['c'] in ('service', 'pedestrian', 'ring'): continue
    for end, d in ((e['b'], 1), (e['a'], -1)):
        if end not in jnode_r: continue
        L = e['L']
        # 端から内側へ: 交差点領域 J から出る位置（ノードからの距離）
        dist = None
        for t in np.arange(0.5, min(L * 0.5, 40), 0.5):
            s = L - t if d == 1 else t
            x, z, tx, tz = at(e, s)
            if not Jprep.contains(Point(x, z)): dist = t; break
        if dist is None: continue
        sig = end in cl_of_node
        big = e['rank'] >= 5 or sig
        cwd = dist + 2.6
        if big and L > cwd * 2 + 4:
            s = L - cwd if d == 1 else cwd
            x, z, tx, tz = at(e, s)
            l1 = walk_out(x, z, tz, -tx); l2 = walk_out(x, z, -tz, tx)
            if l1 and l2 and l1 + l2 < 45:
                key = (round(x), round(z))
                if key not in cw_seen:
                    cw_seen.add(key); crosswalks.append([round(x, 2), round(z, 2), round(tx, 4), round(tz, 4), round(l1 - 0.3, 2), round(l2 - 0.3, 2)])
        # 停止線（その方向の進入リンクのみ）
        n_in = e['lf'] if d == 1 else e['lb']
        if n_in <= 0: continue
        stopd = (dist + 5.6) if big else (dist + 1.2)
        if stopd > L * 0.8: stopd = dist + 0.6
        if stopd > L * 0.9: continue
        s = L - stopd if d == 1 else stopd
        link_stop[(i, d)] = round(L - stopd, 2)  # リンク座標（進行方向）での停止位置
        controlled = sig or (i, d) in G['edge_stop'] or e['rank'] >= 4
        if not controlled: continue
        x, z, tx, tz = at(e, s)
        tx, tz = tx * d, tz * d
        two = e['lf'] > 0 and e['lb'] > 0
        lat0 = e['med'] / 2 if two else -n_in * e['lw'] / 2
        lat1 = (e['med'] / 2 + n_in * e['lw']) if two else n_in * e['lw'] / 2
        lo = walk_out(x, z, tz, -tx) or lat1
        lat1 = min(lat1, lo - 0.25)
        stoplines.append([round(x + tz * lat0, 2), round(z - tx * lat0, 2), round(x + tz * lat1, 2), round(z - tx * lat1, 2), 1 if (i, d) in G['edge_stop'] else 0])
# 単路の横断歩道（OSMのcrossingノード）
net = json.load(open('out/map/net.json'))
for ei, s in net['crossings']:
    e = edges[ei]
    if e['elev']: continue
    x, z, tx, tz = at(e, s)
    if any(abs(c[0] - x) < 14 and abs(c[1] - z) < 14 for c in crosswalks[-400:]) or Jprep.contains(Point(x, z)): continue
    l1 = walk_out(x, z, tz, -tx); l2 = walk_out(x, z, -tz, tx)
    if l1 and l2 and l1 + l2 < 40: crosswalks.append([round(x, 2), round(z, 2), round(tx, 4), round(tz, 4), round(l1 - 0.3, 2), round(l2 - 0.3, 2)])
log('crosswalks', len(crosswalks), 'stoplines', len(stoplines))

# ---------- 区画線 ----------
mk = collections.defaultdict(list)  # style -> list of coords
JxT = Tiled(J.buffer(0.6))
CinT = CT
def add_line(style, geom):
    if geom.is_empty: return
    g = JxT.diff(CinT.inter(geom))
    if g.is_empty: return
    parts = [g] if g.geom_type == 'LineString' else [x for x in getattr(g, 'geoms', []) if x.geom_type == 'LineString']
    for p in parts:
        if p.length < 1.5: continue
        p = p.simplify(0.1)
        mk[style].append([round(v, 2) for c in p.coords for v in c])
near30 = Tiled(J.buffer(30))
for e in edges:
    if e['elev'] or e['rank'] < 3 or e['c'] in ('service', 'pedestrian'): continue
    L = e['line']
    two = e['lf'] > 0 and e['lb'] > 0
    lw = e['lw']
    try:
        if two:
            if e['med'] > 0:
                add_line('Y', L.offset_curve(e['med'] / 2 - 0.15)); add_line('Y', L.offset_curve(-(e['med'] / 2 - 0.15)))
            elif e['rank'] >= 6: add_line('Y', L)
            elif e['rank'] >= 4: add_line('W', L)
            for sg in (1, -1):
                n = e['lf'] if sg > 0 else e['lb']
                for k in range(1, n):
                    off = sg * (e['med'] / 2 + k * lw)
                    oc = L.offset_curve(off)
                    add_line('W', near30.inter(oc)); add_line('D', near30.diff(oc))
            if e['rank'] >= 4:
                add_line('W', L.offset_curve(e['hc'] - 0.45)); add_line('W', L.offset_curve(-(e['hc'] - 0.45)))
            elif e['w'] > 4.4:
                add_line('W', L.offset_curve(e['hc'] - 0.2)); add_line('W', L.offset_curve(-(e['hc'] - 0.2)))
        else:
            n = e['lf']
            for k in range(1, n):
                oc = L.offset_curve((k - n / 2) * lw)
                add_line('W', near30.inter(oc)); add_line('D', near30.diff(oc))
            if e['rank'] >= 4:
                add_line('W', L.offset_curve(n * lw / 2 + 0.05)); add_line('Y' if e['rank'] >= 6 else 'W', L.offset_curve(-(n * lw / 2 + 0.05)))
    except Exception as ex:
        pass
log('markings', {k: len(v) for k, v in mk.items()})

# ---------- 信号柱 ----------
def search_pole(x, z, lx, lz, maxd=30):
    d = walk_out(x, z, lx, lz, maxd)
    if d is None: return None
    for extra in (0.7, 1.2, 1.8, 2.5):
        px, pz = x + lx * (d + extra), z + lz * (d + extra)
        if inC(px, pz) or in_bld(px, pz, 0.35) or DLprep.contains(Point(px, pz)): continue
        return px, pz, d
    return None
signals = []
bad_sig = 0
for (i, d), (ci, ax) in G['edge_sig'].items():
    e = edges[i]
    if e['elev']: continue
    L = e['L']
    end = e['b'] if d == 1 else e['a']
    stop = link_stop.get((i, d))
    se = stop if stop is not None else L - 3
    s = se if d == 1 else L - se
    x, z, tx, tz = at(e, s)
    tx, tz = tx * d, tz * d
    lx, lz = tz, -tx  # 左
    cl = G['clusters'][ci]
    placed = None
    # 交差点の向こう側（遠方左）
    for ahead in ([6] if cl['ped'] else [None]):
        pass
    if cl['ped']:
        cands = [(x + tx * 8, z + tz * 8)]
    else:
        # J を横断して出る点
        far = None
        for t in np.arange(4, 70, 0.75):
            px, pz = x + tx * t, z + tz * t
            if far is None and Jprep.contains(Point(px, pz)): far = 'in'
            if far == 'in' and not Jprep.contains(Point(px, pz)): far = t; break
        cands = [(x + tx * (far + 4.5), z + tz * (far + 4.5))] if isinstance(far, float) else []
        cands.append((x + tx * 1.5, z + tz * 1.5))  # 手前左（予備）
    for cx, cz in cands:
        r = search_pole(cx, cz, lx, lz)
        if r: placed = (cx, cz, r); break
    if not placed: bad_sig += 1; continue
    cx, cz, (px, pz, dd) = placed
    two = e['lf'] > 0 and e['lb'] > 0
    n_in = e['lf'] if d == 1 else e['lb']
    lat_head = (e['med'] / 2 + n_in * e['lw'] / 2) if two else 0
    arm = min(dd + 0.7 - 0.5, 9.0)
    hx, hz = px - lx * max(1.0, min(arm, dd + 0.7 - lat_head)), pz - lz * max(1.0, min(arm, dd + 0.7 - lat_head))
    signals.append([ci, ax, i, d, round(px, 2), round(pz, 2), round(hx, 2), round(hz, 2), round(math.atan2(-tx, -tz), 4)])
log('signals', len(signals), 'unplaced', bad_sig)

# ---------- 標識 ----------
signs = []
for i, e in enumerate(edges):
    if e['elev'] or e['rank'] < 3 or e['c'] in ('service', 'pedestrian', 'ring'): continue
    for d in (1, -1):
        n_in = e['lf'] if d == 1 else e['lb']
        if n_in <= 0: continue
        L = e['L']
        items = []
        if L > 90: items.append(('spd', min(L * 0.3, 14)))
        if (i, d) in G['edge_stop'] and (i, d) in link_stop: items.append(('stop', link_stop[(i, d)] - 0.6))
        for kind, sl in items:
            s = sl if d == 1 else L - sl
            x, z, tx, tz = at(e, s); tx, tz = tx * d, tz * d
            r = search_pole(x, z, tz, -tx, 20)
            if r: signs.append([kind, e['sp'], round(r[0], 2), round(r[1], 2), round(math.atan2(-tx, -tz), 4)])
log('signs', len(signs))

# ---------- 街路樹・街灯 ----------
trees, lights = [], []
Jfar = shapely.prepared.prep(J.buffer(5))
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
                tpx, tpz = x + lx * (d + 1.3), z + lz * (d + 1.3)
                P = Point(tpx, tpz)
                ok = Sprep.contains(P.buffer(0.8)) and not Jfar.contains(P) and not Dprep.contains(P) and not in_bld(tpx, tpz, 1.6)
                if ok and random.random() < 0.85: trees.append([round(tpx, 2), round(tpz, 2)])
                if k % 3 == (0 if sg > 0 else 1):
                    lpx, lpz = x + lx * (d + 0.5), z + lz * (d + 0.5)
                    Q = Point(lpx, lpz)
                    if Sprep.contains(Q) and not Dprep.contains(Q) and not in_bld(lpx, lpz, 0.3) and not inC(lpx, lpz):
                        lights.append([round(lpx, 2), round(lpz, 2), round(math.atan2(-lx, -lz), 4), round(min(2.2, d), 2)])
            s += 11; k += 1
# 公園の木
for typ, ring, holes in net['areas']:
    if typ != 1: continue
    try: poly = Polygon([(ring[i], ring[i + 1]) for i in range(0, len(ring), 2)]).buffer(0)
    except Exception: continue
    if poly.is_empty: continue
    pp = shapely.prepared.prep(poly)
    x0, z0, x1, z1 = poly.bounds
    cnt = int(min(300, poly.area / 140))
    for _ in range(cnt * 2):
        if cnt <= 0: break
        x, z = random.uniform(x0, x1), random.uniform(z0, z1)
        if pp.contains(Point(x, z)) and not in_bld(x, z, 2.2) and not Cprep.intersects(Point(x, z).buffer(1.5)) and not Dprep.contains(Point(x, z)): trees.append([round(x, 2), round(z, 2)]); cnt -= 1
log('trees', len(trees), 'lights', len(lights))

# ---------- 橋脚 ----------
piers = []
for e in edges:
    if not e['elev']: continue
    L = e['L']; s = 10
    while s < L - 5:
        x, z, tx, tz = at(e, s)
        # 高さ
        acc = 0; h = 0
        P, Hh = e['P'], e['H']
        for k in range(len(P) - 1):
            l = math.dist(P[k], P[k + 1])
            if acc + l >= s: h = Hh[k] + (Hh[k + 1] - Hh[k]) * (s - acc) / (l or 1); break
            acc += l
        if h > 4.5 and not inC(x, z) and not in_bld(x, z, 1.2):
            piers.append([round(x, 2), round(z, 2), round(math.atan2(tx, tz), 4), round(h, 2), round(e['w'], 2)])
        s += 32
log('piers', len(piers))

# ---------- 自動チェック ----------
viol = collections.Counter()
for t in trees:
    if inC(*t): viol['tree_in_road'] += 1
    if Dprep.contains(Point(*t)): viol['tree_under_deck'] += 1
for s in signals:
    if inC(s[4], s[5]): viol['signal_pole_in_road'] += 1
    if in_bld(s[4], s[5]): viol['signal_in_building'] += 1
for s in signs:
    if inC(s[2], s[3]): viol['sign_in_road'] += 1
for l in lights:
    if inC(l[0], l[1]): viol['light_in_road'] += 1
for p in piers:
    if inC(p[0], p[1]): viol['pier_in_road'] += 1
log('CHECK violations', dict(viol))

pickle.dump(dict(C=C, S=S, J=J, R=R, W=W, bpolys=bpolys, bmeta=bmeta, crosswalks=crosswalks, stoplines=stoplines, link_stop=link_stop, mk=dict(mk),
                 signals=signals, signs=signs, trees=trees, lights=lights, piers=piers), open('data/surf.pkl', 'wb'))
log('saved')
