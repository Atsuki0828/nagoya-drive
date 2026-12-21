# データ作成スクリプト

ゲームが読む `map/` と `l2/` は、ここのスクリプトで元データから作ります（Python 3、shapely 2、numpy、Pillow）。
元データ（`data/`）はリポジトリに入れていません。PLATEAU の配信サイトと OpenStreetMap（Overpass）からブラウザで取得したものです。

| 順番 | スクリプト | 入力 | 出力 |
|---|---|---|---|
| 1 | `prepA.py` | `data/osm.json`（OSM の道路・鉄道・面） | `out/map/net.json`, `data/graph.pkl` |
| 2 | `prepB.py` | `data/graph.pkl`, `data/roads.json`（PLATEAU 道路面）, `data/bldg.json`（PLATEAU 建物） | `data/surf.pkl`, `data/CJS.pkl`（車道・歩道の面、停止線、横断歩道、信号柱、標識など） |
| 3 | `prepM.py` | 上の 2 つ | `data/surf.pkl` の区画線を作り直す |
| 4 | `prepT.py` | 同上 | 街路樹・街灯を作り直し、`out/map/props.json` |
| 5 | `prepC.py` | 同上 | `out/map/chunks.json`, `out/map/props.json`, `out/map/bld.json`、`net.json` に停止位置を追記 |
| 6 | `decL2.py` → `prepL2.py` | `l2raw/nagoya10_lod2_*.json`（PLATEAU LOD2 をブラウザで圧縮したもの） | `out/l2/*`, `out/map/l2index.json` |

`mktex.py` は LOD2 の屋根・外壁写真だけを書き出す補助スクリプトです。
`prepB.py` は数十分かかります（2コア）。
