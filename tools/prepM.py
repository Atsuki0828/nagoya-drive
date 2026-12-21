# 区画線のみ再計算（offset_curve の左右は z=南向き座標系で反転する）
import pickle, math, collections, time, sys
from multiprocessing import Pool
import shapely
from shapely.geometry import Polygon, LineString, box
from shapely.ops import unary_union
from shapely.strtree import STRtree
src = open('prepB.py').read()
i = src.index('class Tiled'); j = src.index('\n\n', src.index('def diff', i))
exec(src[i:j])
T0 = time.time()
def log(*a): print(f'[{time.time() - T0:6.1f}s]', *a, flush=True)
RANK = {'motorway': 9, 'motorway_link': 8, 'trunk': 8, 'trunk_link': 7, 'primary': 7, 'primary_link': 6, 'secondary': 6, 'secondary_link': 5,
        'tertiary': 5, 'tertiary_link': 4, 'unclassified': 3, 'residential': 3, 'living_street': 2, 'service': 1, 'pedestrian': 0, 'ring': 6}
G = pickle.load(open('data/graph.pkl', 'rb'))
edges = G['edges']
for e in edges:
    e['rank'] = RANK[e['c']]; e['elev'] = max(e['H']) > 3
    e['hc'] = (( e['lf'] + e['lb']) * e['lw'] + e['med']) / 2 + 0.25
C, J, S, W, jnode_r = pickle.load(open('data/CJS.pkl', 'rb'))
todo = [e for e in edges if not (e['elev'] or e['rank'] < 3 or e['c'] in ('service', 'pedestrian'))]
CT = JxT = near30 = None
def init():
    global CT, JxT, near30
    CT = Tiled(C); JxT = Tiled(J.buffer(0.6)); near30 = Tiled(J.buffer(30))
def run(part):
    mk = collections.defaultdict(list)
    def add_line(style, geom):
        if geom.is_empty: return
        g = JxT.diff(CT.inter(geom))
        if g.is_empty: return
        parts = [g] if g.geom_type == 'LineString' else [x for x in getattr(g, 'geoms', []) if x.geom_type == 'LineString']
        for p in parts:
            if p.length < 1.5: continue
            p = p.simplify(0.1)
            mk[style].append([round(v, 2) for c in p.coords for v in c])
    for e in part:
        L = LineString(e['P'])
        oc_ = lambda d: L.offset_curve(-d)  # 世界座標で左が正
        two = e['lf'] > 0 and e['lb'] > 0
        lw = e['lw']
        try:
            if two:
                if e['med'] > 0:
                    add_line('Y', oc_(e['med'] / 2 - 0.15)); add_line('Y', oc_(-(e['med'] / 2 - 0.15)))
                elif e['rank'] >= 6: add_line('Y', L)
                elif e['rank'] >= 4: add_line('W', L)
                for sg in (1, -1):
                    n = e['lf'] if sg > 0 else e['lb']
                    for k in range(1, n):
                        oc = oc_(sg * (e['med'] / 2 + k * lw))
                        add_line('W', near30.inter(oc)); add_line('D', near30.diff(oc))
                if e['rank'] >= 4:
                    add_line('W', oc_(e['hc'] - 0.45)); add_line('W', oc_(-(e['hc'] - 0.45)))
                elif e['w'] > 4.4:
                    add_line('W', oc_(e['hc'] - 0.2)); add_line('W', oc_(-(e['hc'] - 0.2)))
            else:
                n = e['lf']
                for k in range(1, n):
                    oc = oc_((k - n / 2) * lw)
                    add_line('W', near30.inter(oc)); add_line('D', near30.diff(oc))
                if e['rank'] >= 4:
                    add_line('W', oc_(n * lw / 2 + 0.05)); add_line('Y' if e['rank'] >= 6 else 'W', oc_(-(n * lw / 2 + 0.05)))
        except Exception:
            pass
    return dict(mk)
if __name__ == '__main__':
    NP = 2
    parts = [todo[i::NP * 4] for i in range(NP * 4)]
    with Pool(NP, initializer=init) as pool:
        res = pool.map(run, parts)
    mk = collections.defaultdict(list)
    for r in res:
        for k, v in r.items(): mk[k] += v
    log('markings', {k: len(v) for k, v in mk.items()})
    Sd = pickle.load(open('data/surf.pkl', 'rb'))
    Sd['mk'] = dict(mk)
    pickle.dump(Sd, open('data/surf.pkl', 'wb'))
    log('saved')
