# OSM(名古屋駅東側5km四方) → ゲーム用データ
import json, math, struct, collections, random
from shapely.geometry import Polygon, LineString, box, Point
from shapely.strtree import STRtree

random.seed(7)
HALF = 4950.0
net = json.load(open('data/osm.json'))
SQ = box(-HALF, -HALF, HALF, HALF)

CLASSES = ['motorway', 'motorway_link', 'trunk', 'trunk_link', 'primary', 'primary_link', 'secondary', 'secondary_link',
           'tertiary', 'tertiary_link', 'unclassified', 'residential', 'living_street', 'service', 'pedestrian', 'ring']
RANK = {'motorway': 9, 'motorway_link': 8, 'trunk': 8, 'trunk_link': 7, 'primary': 7, 'primary_link': 6, 'secondary': 6, 'secondary_link': 5,
        'tertiary': 5, 'tertiary_link': 4, 'unclassified': 3, 'residential': 3, 'living_street': 2, 'service': 1, 'pedestrian': 0, 'ring': 6}
AI_OK = {'motorway', 'motorway_link', 'trunk', 'trunk_link', 'primary', 'primary_link', 'secondary', 'secondary_link', 'tertiary', 'tertiary_link', 'unclassified', 'residential', 'ring'}

def num(v, d=None):
    try:
        return float(str(v).split(';')[0].replace('m', '').strip())
    except Exception:
        return d

def pts(flat):
    return [(flat[i], flat[i + 1]) for i in range(0, len(flat), 2)]

# ---------- 道路の属性 ----------
def road_attrs(t):
    c = t['highway']
    ow = t.get('oneway') in ('yes', '1', 'true') or c in ('motorway',) or t.get('junction') == 'roundabout'
    if t.get('oneway') == '-1':
        ow = 'rev'
    L = num(t.get('lanes'))
    lf, lb = num(t.get('lanes:forward')), num(t.get('lanes:backward'))
    if c in ('motorway',):
        lf, lb = (L or 2), 0
    elif c.endswith('_link'):
        if ow: lf, lb = (L or 1), 0
        else: lf, lb = 1, 1
    elif c in ('trunk', 'primary'):
        if ow: lf, lb = (L or 2), 0
        elif lf is None: tot = L or 4; lf = max(1, math.ceil(tot / 2)); lb = max(1, int(tot - lf))
    elif c in ('secondary', 'tertiary'):
        if ow: lf, lb = (L or (2 if c == 'secondary' else 1)), 0
        elif lf is None: tot = L or 2; lf = max(1, math.ceil(tot / 2)); lb = max(1, int(tot - lf))
    else:
        if ow: lf, lb = 1, 0
        else: lf, lb = 1, 1
    lf = int(min(lf or 1, 5)); lb = int(min(lb or 0, 5))
    lw = {'motorway': 3.5, 'motorway_link': 3.5, 'trunk': 3.25, 'trunk_link': 3.25, 'primary': 3.25, 'primary_link': 3.25,
          'secondary': 3.0, 'secondary_link': 3.0, 'tertiary': 3.0, 'tertiary_link': 3.0}.get(c, 2.4)
    if c in ('unclassified', 'residential', 'living_street') and not ow:
        lw = 2.3 if c != 'unclassified' else 2.6
    if c == 'service': lw = 1.9 if not ow else 3.2
    if c == 'pedestrian': lw = 3.0
    med = 1.0 if (lb > 0 and lf + lb >= 4) else 0.0
    sh = 0.75 if RANK[c] >= 5 else 0.45
    if c in ('motorway', 'motorway_link'): sh = 1.0
    w = (lf + lb) * lw + med + 2 * sh
    sp = num(t.get('maxspeed'))
    if not sp:
        sp = {'motorway': 60, 'motorway_link': 40, 'trunk': 60, 'trunk_link': 40, 'primary': 50, 'primary_link': 40, 'secondary': 50, 'secondary_link': 40,
              'tertiary': 40, 'tertiary_link': 30, 'unclassified': 30, 'residential': 30, 'living_street': 20, 'service': 20, 'pedestrian': 10}[c]
    # 高さ
    layer = num(t.get('layer'), 0) or 0
    br = t.get('bridge') not in (None, 'no')
    h = 0.0
    if br:
        if c in ('motorway', 'motorway_link') or layer >= 2:
            h = max(1, layer) * 6.5
        else:
            h = 0.45
    return dict(c=c, ow=ow, lf=lf, lb=lb, lw=lw, med=med, w=w, sp=int(sp), h=h, name=t.get('name', ''), ref=t.get('ref', ''))

# ---------- 線分クリップ（Liang–Barsky） ----------
def clip_seg(p, q):
    x0, y0 = p; x1, y1 = q; dx, dy = x1 - x0, y1 - y0
    t0, t1 = 0.0, 1.0
    for pp, qq in ((-dx, x0 + HALF), (dx, HALF - x0), (-dy, y0 + HALF), (dy, HALF - y0)):
        if pp == 0:
            if qq < 0: return None
        else:
            r = qq / pp
            if pp < 0:
                if r > t1: return None
                t0 = max(t0, r)
            else:
                if r < t0: return None
                t1 = min(t1, r)
    return (t0, t1)

def clip_line(P):
    out, cur = [], []
    cuts = []
    for i in range(len(P) - 1):
        r = clip_seg(P[i], P[i + 1])
        if r is None:
            if cur: out.append(cur); cur = []
            continue
        t0, t1 = r
        a = (P[i][0] + (P[i + 1][0] - P[i][0]) * t0, P[i][1] + (P[i + 1][1] - P[i][1]) * t0)
        b = (P[i][0] + (P[i + 1][0] - P[i][0]) * t1, P[i][1] + (P[i + 1][1] - P[i][1]) * t1)
        a = (round(a[0], 1), round(a[1], 1)); b = (round(b[0], 1), round(b[1], 1))
        if t0 > 0:
            if cur: out.append(cur)
            cur = [a]; cuts.append(a)
        elif not cur:
            cur = [a]
        cur.append(b)
        if t1 < 1:
            cuts.append(b); out.append(cur); cur = []
    if cur: out.append(cur)
    return [o for o in out if len(o) >= 2], cuts

# ---------- 道路グラフ ----------
ways = []
boundary_cuts = []
signal_keys = set()
key = lambda p: (int(round(p[0] * 10)), int(round(p[1] * 10)))
for nd in net['nodes']:
    if nd[0] == 'traffic_signals': signal_keys.add(key((nd[1], nd[2])))
for r in net['roads']:
    c = r['highway']
    if c not in RANK: continue
    if r.get('tunnel') not in (None, 'no'): continue
    if c == 'service' and r.get('service') in ('parking_aisle', 'driveway', 'drive-through'): continue
    if r.get('access') in ('private', 'no') and c in ('service',): continue
    a = road_attrs(r)
    P = pts(r['p'])
    if a['ow'] == 'rev': P = P[::-1]; a['ow'] = True
    pieces, cuts = clip_line(P)
    for pc in pieces:
        ways.append((a, pc))
    if a['c'] in AI_OK and c not in ('service',):
        boundary_cuts += cuts

# 交点ノードの判定
use = collections.Counter()
for a, P in ways:
    ks = [key(p) for p in P]
    for k in set(ks): use[k] += 1
    use[ks[0]] += 1; use[ks[-1]] += 1
cutset = set(key(p) for p in boundary_cuts)
node_id = {}
nodes = []
def nid(p):
    k = key(p)
    if k not in node_id:
        node_id[k] = len(nodes); nodes.append([p[0], p[1]])
    return node_id[k]
edges = []
for a, P in ways:
    cur = [P[0]]
    for i in range(1, len(P)):
        cur.append(P[i])
        k = key(P[i])
        if i == len(P) - 1 or use[k] >= 2 or k in signal_keys or k in cutset:
            if len(cur) >= 2 and not (len(cur) == 2 and key(cur[0]) == key(cur[1])):
                edges.append(dict(a=nid(cur[0]), b=nid(cur[-1]), P=cur, **a))
            cur = [P[i]]

# 外周道路（境界で切れた道路をつなぐ）
B = HALF
side_pts = {0: [], 1: [], 2: [], 3: []}  # 0:北(z=-B) 1:東(x=B) 2:南(z=B) 3:西(x=-B)
for p in set(boundary_cuts):
    x, z = p
    if abs(z + B) < 0.3: side_pts[0].append(x)
    elif abs(x - B) < 0.3: side_pts[1].append(z)
    elif abs(z - B) < 0.3: side_pts[2].append(x)
    elif abs(x + B) < 0.3: side_pts[3].append(z)
ring_poly = []
corners = [(-B, -B), (B, -B), (B, B), (-B, B)]
seq = [(-B, -B)] + [(x, -B) for x in sorted(side_pts[0])] + [(B, -B)] + [(B, z) for z in sorted(side_pts[1])] + [(B, B)] + \
      [(x, B) for x in sorted(side_pts[2], reverse=True)] + [(-B, B)] + [(-B, z) for z in sorted(side_pts[3], reverse=True)] + [(-B, -B)]
ring_attr = dict(c='ring', ow=False, lf=2, lb=2, lw=3.25, med=1.0, w=4 * 3.25 + 1 + 1.5, sp=50, h=0.0, name='外周道路', ref='')
for i in range(len(seq) - 1):
    p, q = seq[i], seq[i + 1]
    if abs(p[0] - q[0]) + abs(p[1] - q[1]) < 3: continue
    edges.append(dict(a=nid(p), b=nid(q), P=[p, q], **ring_attr))

# 次数
deg = collections.Counter()
for e in edges: deg[e['a']] += 1; deg[e['b']] += 1

# ---------- 高さ ----------
inc_h = collections.defaultdict(list)
for e in edges:
    inc_h[e['a']].append(e['h']); inc_h[e['b']].append(e['h'])
node_h = []
for i in range(len(nodes)):
    hs = inc_h[i]
    cnt = collections.Counter(round(h, 1) for h in hs)
    best = [h for h, c in cnt.items() if c >= 2]
    node_h.append(max(best) if best else min(hs))
SLOPE = 0.07
def fade(x, z, h):
    d = HALF - max(abs(x), abs(z))
    return min(h, max(0.0, (d - 25) * SLOPE))
for e in edges:
    P = e['P']; s = [0.0]
    for i in range(1, len(P)): s.append(s[-1] + math.dist(P[i - 1], P[i]))
    L = s[-1] or 1e-6
    hA, hB, T = node_h[e['a']], node_h[e['b']], e['h']
    H = []
    for si in s:
        if abs(hA - hB) > SLOPE * L:
            h = hA + (hB - hA) * si / L
        else:
            h = min(max(T, hA - SLOPE * si), hA + SLOPE * si)
            h = min(max(h, hB - SLOPE * (L - si)), hB + SLOPE * (L - si))
        H.append(h)
    e['H'] = [fade(p[0], p[1], h) for p, h in zip(P, H)]
    e['L'] = L
for i, n in enumerate(nodes): node_h[i] = fade(n[0], n[1], node_h[i])

# ---------- 単純化（RDP） ----------
def rdp(P, H, eps=0.3):
    if len(P) < 3: return P, H
    a, b = P[0], P[-1]
    dx, dz = b[0] - a[0], b[1] - a[1]; L = math.hypot(dx, dz) or 1e-9
    dmax, idx = 0, 0
    for i in range(1, len(P) - 1):
        d = abs(dz * (P[i][0] - a[0]) - dx * (P[i][1] - a[1])) / L
        dh = abs(H[i] - (H[0] + (H[-1] - H[0]) * i / (len(P) - 1)))
        d = max(d, dh * 0.5)
        if d > dmax: dmax, idx = d, i
    if dmax > eps:
        l1, h1 = rdp(P[:idx + 1], H[:idx + 1], eps); l2, h2 = rdp(P[idx:], H[idx:], eps)
        return l1[:-1] + l2, h1[:-1] + h2
    return [a, b], [H[0], H[-1]]
for e in edges:
    e['P'], e['H'] = rdp(e['P'], e['H'])

# ---------- AI用: 強連結成分 ----------
adj = collections.defaultdict(list)
for i, e in enumerate(edges):
    if e['c'] not in AI_OK: continue
    adj[e['a']].append(e['b'])
    if not e['ow']: adj[e['b']].append(e['a'])
sys_lim = __import__('sys'); sys_lim.setrecursionlimit(100000)
index = {}; low = {}; onst = set(); st = []; comps = []; cnt = [0]
def tarjan(v0):
    stack = [(v0, iter(adj[v0]))]
    index[v0] = low[v0] = cnt[0]; cnt[0] += 1; st.append(v0); onst.add(v0)
    while stack:
        v, it = stack[-1]
        w = next(it, None)
        if w is not None:
            if w not in index:
                index[w] = low[w] = cnt[0]; cnt[0] += 1; st.append(w); onst.add(w)
                stack.append((w, iter(adj[w])))
            elif w in onst:
                low[v] = min(low[v], index[w])
        else:
            stack.pop()
            if stack: low[stack[-1][0]] = min(low[stack[-1][0]], low[v])
            if low[v] == index[v]:
                comp = []
                while True:
                    w = st.pop(); onst.discard(w); comp.append(w)
                    if w == v: break
                comps.append(comp)
for v in list(adj.keys()):
    if v not in index: tarjan(v)
big = set(max(comps, key=len))
print('nodes', len(nodes), 'edges', len(edges), 'SCC', len(big))

# ---------- 交差点の後退量 ----------
inc = collections.defaultdict(list)
for i, e in enumerate(edges): inc[e['a']].append(i); inc[e['b']].append(i)
setback = [0.0] * len(nodes)
for v, es in inc.items():
    if len(es) >= 3:
        setback[v] = min(16.0, max(edges[i]['w'] / 2 for i in es) + 1.2)

# ---------- 信号 ----------
sig_nodes = [node_id[k] for k in signal_keys if k in node_id]
# 交差点付近の信号は交差点ノードに寄せる
def near_junction(v, R=22):
    x, z = nodes[v]; best, bd = v, R
    for u, es in inc.items():
        pass
    return best
junction_nodes = [v for v in inc if len(inc[v]) >= 3]
jgrid = collections.defaultdict(list)
for v in junction_nodes: jgrid[(int(nodes[v][0] // 30), int(nodes[v][1] // 30))].append(v)
def nearest_j(x, z, R):
    best, bd = None, R
    gx, gz = int(x // 30), int(z // 30)
    for dx in (-1, 0, 1):
        for dz in (-1, 0, 1):
            for v in jgrid[(gx + dx, gz + dz)]:
                d = math.hypot(nodes[v][0] - x, nodes[v][1] - z)
                if d < bd: best, bd = v, d
    return best
sig_set = set()
for v in sig_nodes:
    j = nearest_j(nodes[v][0], nodes[v][1], 22) if len(inc[v]) < 3 else v
    sig_set.add(j if j is not None else v)
# クラスタ化
sig_list = sorted(sig_set)
parent = {v: v for v in sig_list}
def find(v):
    while parent[v] != v: parent[v] = parent[parent[v]]; v = parent[v]
    return v
for i, v in enumerate(sig_list):
    for u in sig_list[i + 1:]:
        if math.hypot(nodes[v][0] - nodes[u][0], nodes[v][1] - nodes[u][1]) < 32:
            parent[find(v)] = find(u)
clusters = collections.defaultdict(list)
for v in sig_list: clusters[find(v)].append(v)
clusters = list(clusters.values())
node_cluster = {}
for ci, cl in enumerate(clusters):
    for v in cl: node_cluster[v] = ci
edge_sig = {}   # (edge, dir) -> [cluster, axis]
cl_out = []
for ci, cl in enumerate(clusters):
    cs = set(cl)
    apps = []
    for v in cl:
        for i in inc[v]:
            e = edges[i]
            for d in (1, -1):
                if d == -1 and e['ow']: continue
                end = e['b'] if d == 1 else e['a']
                start = e['a'] if d == 1 else e['b']
                if end != v or start in cs: continue
                P = e['P'] if d == 1 else e['P'][::-1]
                dx, dz = P[-1][0] - P[-2][0], P[-1][1] - P[-2][1]
                ang = math.atan2(dz, dx)
                apps.append((i, d, ang, RANK[e['c']]))
    if not apps: continue
    # 2軸に分類（角度を2倍して折り返し）
    vecs = [(math.cos(2 * a), math.sin(2 * a)) for _, _, a, _ in apps]
    c0 = vecs[0]; c1 = (-c0[0], -c0[1])
    for _ in range(8):
        g0 = [v for v in vecs if v[0] * c0[0] + v[1] * c0[1] >= v[0] * c1[0] + v[1] * c1[1]]
        g1 = [v for v in vecs if v not in g0]
        if g0: c0 = (sum(v[0] for v in g0) / len(g0), sum(v[1] for v in g0) / len(g0))
        if g1: c1 = (sum(v[0] for v in g1) / len(g1), sum(v[1] for v in g1) / len(g1))
    axes = []
    for (i, d, a, rk), v in zip(apps, vecs):
        ax = 0 if v[0] * c0[0] + v[1] * c0[1] >= v[0] * c1[0] + v[1] * c1[1] else 1
        axes.append(ax); edge_sig[(i, d)] = [len(cl_out), ax]
    r0 = max([rk for (_, _, _, rk), ax in zip(apps, axes) if ax == 0] or [0])
    r1 = max([rk for (_, _, _, rk), ax in zip(apps, axes) if ax == 1] or [0])
    cx = sum(nodes[v][0] for v in cl) / len(cl); cz = sum(nodes[v][1] for v in cl) / len(cl)
    cl_out.append(dict(n=cl, x=round(cx, 1), z=round(cz, 1), r=[r0, r1], ped=0 if r1 > 0 else 1))
print('signal clusters', len(cl_out))

# 一時停止
edge_stop = set()
for nd in net['nodes']:
    if nd[0] != 'stop': continue
    j = nearest_j(nd[1], nd[2], 18)
    if j is None: continue
    best, bd = None, 18
    for i in inc[j]:
        e = edges[i]
        for d in (1, -1):
            if d == -1 and e['ow']: continue
            P = e['P'] if d == 1 else e['P'][::-1]
            end = e['b'] if d == 1 else e['a']
            if end != j: continue
            for p in P[-3:]:
                dd = math.hypot(p[0] - nd[1], p[1] - nd[2])
                if dd < bd: best, bd = (i, d), dd
    if best: edge_stop.add(best)

# ---------- 横断歩道・バス停（辺上の位置） ----------
segs_grid = collections.defaultdict(list)
for i, e in enumerate(edges):
    P = e['P']; s = 0
    for k in range(len(P) - 1):
        L = math.dist(P[k], P[k + 1])
        for gx in range(int(min(P[k][0], P[k + 1][0]) // 40), int(max(P[k][0], P[k + 1][0]) // 40) + 1):
            for gz in range(int(min(P[k][1], P[k + 1][1]) // 40), int(max(P[k][1], P[k + 1][1]) // 40) + 1):
                segs_grid[(gx, gz)].append((i, k, s))
        s += L
def nearest_edge(x, z, R, filt=lambda e: True):
    best, bd = None, R
    for (i, k, s0) in segs_grid[(int(x // 40), int(z // 40))]:
        e = edges[i]
        if not filt(e): continue
        a, b = e['P'][k], e['P'][k + 1]
        dx, dz = b[0] - a[0], b[1] - a[1]; L2 = dx * dx + dz * dz or 1e-9
        t = max(0, min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / L2))
        px, pz = a[0] + dx * t, a[1] + dz * t
        d = math.hypot(x - px, z - pz)
        if d < bd:
            side = (dx * (z - a[1]) - dz * (x - a[0]))
            best, bd = (i, s0 + math.sqrt(L2) * t, side), d
    return best
crossings = []
for nd in net['nodes']:
    if nd[0] != 'crossing' or nd[3] == 'unmarked': continue
    if abs(nd[1]) > HALF or abs(nd[2]) > HALF: continue
    r = nearest_edge(nd[1], nd[2], 2.0, lambda e: e['c'] not in ('motorway', 'motorway_link', 'service', 'pedestrian') and e['H'][0] < 3)
    if r: crossings.append([r[0], round(r[1], 1)])
busstops = []
for nd in net['nodes']:
    if nd[0] != 'bus_stop' or abs(nd[1]) > HALF or abs(nd[2]) > HALF: continue
    r = nearest_edge(nd[1], nd[2], 25, lambda e: RANK[e['c']] >= 5 and e['c'] not in ('motorway', 'motorway_link') and e['H'][0] < 3)
    if r:
        # 進行方向の左側に停留所 → 辺の向きに対して左(side<0 は右)… x-z平面で左は外積の符号で判定
        busstops.append([r[0], round(r[1], 1), 1 if r[2] < 0 else -1])
print('crossings', len(crossings), 'busstops', len(busstops), 'stops', len(edge_stop))

# ---------- 面（公園・水面・駐車場） ----------
areas = []
GREEN = {'park', 'garden', 'grass', 'forest', 'pitch', 'recreation_ground', 'playground', 'flowerbed', 'village_green', 'cemetery', 'meadow'}
for a in net['areas']:
    k = a['k']
    if a.get('w'): continue
    typ = 1 if k in GREEN else 2 if k in ('water', 'river', 'canal', 'basin', 'reservoir') else 3 if k == 'parking' else 0
    if not typ: continue
    P = pts(a['p'])
    if len(P) < 4: continue
    try:
        poly = Polygon(P).buffer(0)
        poly = poly.intersection(SQ)
    except Exception:
        continue
    if poly.is_empty or poly.area < (30 if typ == 3 else 60): continue
    geoms = [poly] if poly.geom_type == 'Polygon' else list(getattr(poly, 'geoms', []))
    for g in geoms:
        if g.geom_type != 'Polygon' or g.area < 30: continue
        g = g.simplify(0.5)
        ring = list(g.exterior.coords)[:-1]
        holes = [list(h.coords)[:-1] for h in g.interiors if Polygon(h).area > 40]
        areas.append([typ, [round(v, 1) for p in ring for v in p], [[round(v, 1) for p in h for v in p] for h in holes]])
print('areas', collections.Counter(a[0] for a in areas))

# ---------- 鉄道 ----------
rails = []
for r in net['rail']:
    if r['r'] not in ('rail', 'subway', 'light_rail', 'narrow_gauge') or r['tn'] not in ('', 'no'): continue
    if r['s'] in ('yard', 'siding', 'spur') and random.random() < 0.0: continue
    P = pts(r['p'])
    pieces, _ = clip_line(P)
    h = (max(1, num(r['l'], 1) or 1) * 7.0) if r['b'] not in ('', 'no') else 0.0
    for pc in pieces:
        pc2, _ = rdp(pc, [0] * len(pc), 0.5)
        rails.append([round(h, 1), [round(v, 1) for p in pc2 for v in p]])
print('rails', len(rails))

# ---------- 出力: ネットワーク ----------
names = []; name_idx = {}
def nm(e):
    s = e['name'] or (('名古屋高速' + e['ref'] + '号') if e['c'] in ('motorway',) and e['ref'] else '')
    if e['c'] == 'motorway' and e['ref'] == 'C1': s = '名古屋高速 都心環状線'
    if s not in name_idx: name_idx[s] = len(names); names.append(s)
    return name_idx[s]
E = []
for i, e in enumerate(edges):
    flags = (1 if (e['c'] in AI_OK and e['a'] in big and e['b'] in big) else 0) | (2 if max(e['H']) > 3 else 0)
    ss = edge_sig.get((i, 1)); sb = edge_sig.get((i, -1))
    E.append([e['a'], e['b'], CLASSES.index(e['c']), e['lf'], e['lb'], round(e['w'], 2), e['med'], e['sp'], nm(e), flags,
              [int(round(v * 10)) for p in e['P'] for v in p], [int(round(h * 10)) for h in e['H']],
              ss or 0, sb or 0, 1 if (i, 1) in edge_stop else 0, 1 if (i, -1) in edge_stop else 0, 1 if e['ow'] else 0])
N_out = [[round(n[0], 1), round(n[1], 1), round(node_h[i], 2), round(setback[i], 1)] for i, n in enumerate(nodes)]
out = dict(classes=CLASSES, names=names, nodes=N_out, edges=E, clusters=cl_out, crossings=crossings, busstops=busstops, areas=areas, rails=rails, half=HALF)
s = json.dumps(out, ensure_ascii=False, separators=(',', ':'))
open('out/map/net.json', 'w').write(s)
print('net.json', len(s) / 1e6, 'MB')

import pickle
pickle.dump(dict(nodes=nodes, edges=edges, node_h=node_h, setback=setback, clusters=clusters, edge_sig=edge_sig, edge_stop=edge_stop, deg=deg, big=big), open('data/graph.pkl', 'wb'))
print('graph.pkl saved')
