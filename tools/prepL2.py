# PLATEAU LOD2 → 500mセル別の建物ファイル（out/l2/c*.json）+ 屋根テクスチャ + LOD1置換表（out/map/l2index.json）
import json, base64, struct, pickle, math, io, os, collections
import numpy as np
import shapely, shapely.prepared
from shapely.geometry import Polygon, MultiPoint, Point
from shapely.strtree import STRtree
from PIL import Image
HALF = 4950.0; CELL = 500
T = pickle.load(open('data/l2.pkl', 'rb'))
C, J, S, W, _ = pickle.load(open('data/CJS.pkl', 'rb'))
Cprep = shapely.prepared.prep(C)
raw = base64.b64decode(json.load(open('out/map/bld.json'))['b64'])
n1 = struct.unpack_from('<I', raw, 0)[0]; o = 4; L1 = []
for i in range(n1):
    k, h, u, st = struct.unpack_from('<HHBB', raw, o); o += 6
    pts = [(x / 4, z / 4) for x, z in (struct.unpack_from('<hh', raw, o + j * 4) for j in range(k))]; o += k * 4
    L1.append((Polygon(pts).buffer(0), h / 10, u, st))
L1poly = [p for p, *_ in L1]
L1tree = STRtree(L1poly)
L1cent = [p.representative_point() for p in L1poly]
print('LOD1', len(L1))
# ランドマーク（自作モデルに置き換える場所: x, z, 半径）
LM = [(-3086.4, -1612.3, 34), (-3068, -1563, 18), (-2244, -148, 26), (1310, -1652, 100)]
def in_lm(x, z): return any(math.hypot(x - a, z - b) < r for a, b, r in LM)
lm_hide = [i for i, c in enumerate(L1cent) if in_lm(c.x, c.y)]
os.makedirs('out/l2', exist_ok=True)
for f in os.listdir('out/l2'): os.remove(os.path.join('out/l2', f))
texmap = {}
for tid, t in T.items():
    for ti, (img, w, h) in enumerate(t['tex']):
        im = Image.open(io.BytesIO(img)).convert('RGB')
        s = min(1, 2048 / max(im.size)); im = im.resize((max(1, round(im.size[0] * s)), max(1, round(im.size[1] * s))), Image.LANCZOS)
        im.save(f'out/l2/t{tid}_{ti}.webp', 'WEBP', quality=72, method=5)
        texmap[(tid, ti)] = len(texmap)
texnames = [None] * len(texmap)
for (tid, ti), g in texmap.items(): texnames[g] = f't{tid}_{ti}.webp'
cells = collections.defaultdict(list); covered = {}
for tid, t in T.items():
    for r in t['recs']:
        P = r['P']
        if len(P) < 3: continue
        x = P[:, 0] + r['cx']; z = P[:, 2] + r['cz']; y = P[:, 1]
        hull = MultiPoint(np.c_[x, z][::max(1, len(x) // 400)]).convex_hull
        if hull.geom_type != 'Polygon' or hull.area < 6: continue
        c = hull.centroid
        if abs(c.x) > HALF - 12 or abs(c.y) > HALF - 12: continue
        if in_lm(c.x, c.y): continue
        if Cprep.intersects(hull):
            ia = hull.intersection(C).area
            if ia > 20 and ia > hull.area * 0.15: continue
        cov = []
        for i in L1tree.query(hull):
            if hull.contains(L1cent[i]) or L1poly[i].intersection(hull).area > 0.5 * L1poly[i].area: cov.append(int(i))
        use = 0
        if cov: use = L1[max(cov, key=lambda i: L1poly[i].area)][2]
        key = (int((c.x + HALF) // CELL), int((c.y + HALF) // CELL))
        for i in cov: covered[i] = key
        cells[key].append(dict(x=x, y=y, z=z, U=r['U'], tex=texmap.get((tid, r['tex'])) if r['tex'] >= 0 and r['U'] is not None else None, use=use))
# セルファイル: u32 nb; 建物: u8 use, u16 tex(65535=なし), u32 nv, u32 ni, pos i16*3 (セル中心から2cm単位), [uv u16*2], idx (u16 or u32)
index = {'cell': CELL, 'tex': texnames, 'cells': {}, 'lm': lm_hide}
for (ix, iz), bl in cells.items():
    x0 = -HALF + (ix + 0.5) * CELL; z0 = -HALF + (iz + 0.5) * CELL
    buf = bytearray(struct.pack('<I', len(bl))); tris = 0
    for b in bl:
        qx = np.clip(np.round((b['x'] - x0) * 50).astype(np.int32), -32767, 32767); qy = np.clip(np.round(b['y'] * 50).astype(np.int32), 0, 32767); qz = np.clip(np.round((b['z'] - z0) * 50).astype(np.int32), -32767, 32767)
        hasuv = b['tex'] is not None
        keys = np.c_[qx, qy, qz, np.round(b['U'] * 65535).astype(np.int32)] if hasuv else np.c_[qx, qy, qz]
        uniq, inv = np.unique(keys, axis=0, return_inverse=True)
        tri = inv.reshape(-1).reshape(-1, 3); tri = tri[(tri[:, 0] != tri[:, 1]) & (tri[:, 1] != tri[:, 2]) & (tri[:, 0] != tri[:, 2])]
        if not len(tri): continue
        nv, ni = len(uniq), tri.size; tris += len(tri)
        buf += struct.pack('<BHII', b['use'], 65535 if not hasuv else b['tex'], nv, ni)
        buf += uniq[:, :3].astype('<i2').tobytes()
        if hasuv: buf += uniq[:, 3:5].astype('<u2').tobytes()
        buf += tri.astype('<u2' if nv < 65536 else '<u4').tobytes()
    name = f'c{ix}_{iz}.json'
    open('out/l2/' + name, 'w').write(json.dumps({'b64': base64.b64encode(bytes(buf)).decode()}))
    index['cells'][f'{ix},{iz}'] = [name, len(bl), tris]
index['cov'] = {}
for i, (ix, iz) in covered.items(): index['cov'].setdefault(f'{ix},{iz}', []).append(i)
json.dump(index, open('out/map/l2index.json', 'w'), separators=(',', ':'))
print('cells', len(cells))
