# ブラウザで取得した LOD2 バンドル（l2raw/nagoya10_lod2_*.json）→ data/l2.pkl
import json, base64, struct, gzip, glob, pickle, numpy as np
tiles = {}
for f in sorted(glob.glob('l2raw/*.json'), key=lambda p: int(p.rsplit('_', 1)[1].split('.')[0])):
    raw = base64.b64decode(json.load(open(f))['b64'])
    o = 0
    while o < len(raw):
        n = struct.unpack_from('<I', raw, o)[0]; o += 4
        t = gzip.decompress(raw[o:o + n]); o += n
        p = 0
        tid, ntex = struct.unpack_from('<IH', t, p); p += 6
        texs = []
        for _ in range(ntex):
            L = struct.unpack_from('<I', t, p)[0]; p += 4
            img = t[p:p + L]; p += L
            W, H = struct.unpack_from('<HH', t, p); p += 4
            texs.append((img, W, H))
        nrec = struct.unpack_from('<I', t, p)[0]; p += 4
        recs = []
        for _ in range(nrec):
            cx, cz, tex, nv = struct.unpack_from('<iihI', t, p); p += 14
            P = np.frombuffer(t, np.int16, nv * 3, p).reshape(-1, 3).astype(np.float32) / 50; p += nv * 6
            has = t[p]; p += 1
            U = None
            if has: U = np.frombuffer(t, np.uint16, nv * 2, p).reshape(-1, 2).astype(np.float32) / 65535; p += nv * 4
            recs.append(dict(cx=cx, cz=cz, tex=tex, P=P, U=U))
        tiles[tid] = dict(tex=texs, recs=recs)
print(len(tiles), 'tiles')
pickle.dump(tiles, open('data/l2.pkl', 'wb'))
