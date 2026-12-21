# LOD2 バンドルから屋根・外壁テクスチャ（webp, 最大2048px）だけを書き出す
import json, base64, struct, gzip, glob, io, sys, os
from PIL import Image
out = sys.argv[1]; os.makedirs(out, exist_ok=True)
for f in sorted(glob.glob('l2raw/*.json'), key=lambda p: int(p.rsplit('_', 1)[1].split('.')[0])):
    raw = base64.b64decode(json.load(open(f))['b64'])
    o = 0
    while o < len(raw):
        n = struct.unpack_from('<I', raw, o)[0]; o += 4
        t = gzip.decompress(raw[o:o + n]); o += n
        tid, ntex = struct.unpack_from('<IH', t, 0); p = 6
        for ti in range(ntex):
            L = struct.unpack_from('<I', t, p)[0]; p += 4
            img = t[p:p + L]; p += L + 4
            im = Image.open(io.BytesIO(img)).convert('RGB')
            s = min(1, 2048 / max(im.size)); im = im.resize((max(1, round(im.size[0] * s)), max(1, round(im.size[1] * s))), Image.LANCZOS)
            im.save(f'{out}/t{tid}_{ti}.webp', 'WEBP', quality=72, method=5)
print(len(os.listdir(out)))
