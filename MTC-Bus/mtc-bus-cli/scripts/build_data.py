#!/usr/bin/env python3
"""
OPTIONAL — only needed if you want to refresh data/bus_data.json from newer GTFS data.
The project already ships with a ready-made data/bus_data.json (MTC GTFS feed 2026-03-30).

Usage:
    git clone https://github.com/ungalsoththu/ChennaiGTFS
    pip install pandas
    python3 scripts/build_data.py ./ChennaiGTFS data/bus_data.json

What it does (MTC bus only — metro/CMRL is intentionally dropped):
  * keeps only the 'Regular' service
  * picks the MOST COMMON stop pattern per route_id so times match what runs most
  * merges route_ids that share name + stop list, unioning their departure times
  * stores per-stop minute offsets + first-stop start times
  * keeps only stops that some route actually uses
"""
import sys, json, collections
import pandas as pd

repo, out = sys.argv[1].rstrip('/'), sys.argv[2]
B = f'{repo}/data/'

trips = pd.read_csv(B + 'trips.txt', dtype=str)
trips = trips[trips.service_id == 'Regular'][['trip_id', 'route_id']]
routes = pd.read_csv(B + 'routes.txt', dtype=str).set_index('route_id')
stops = pd.read_csv(B + 'stops.txt').set_index('stop_id')

st = pd.read_csv(B + 'stop_times.txt', usecols=['trip_id', 'arrival_time', 'stop_id', 'stop_sequence'], dtype={'trip_id': str})
st = st[st.trip_id.isin(trips.trip_id)]
t = st.arrival_time.str.split(':', expand=True).astype(int)
st['m'] = t[0] * 60 + t[1]
st = st.sort_values(['trip_id', 'stop_sequence'])
tp = st.groupby('trip_id').agg(stops=('stop_id', tuple), m=('m', tuple)).join(trips.set_index('trip_id'))

merged = {}
for rid, g in tp.groupby('route_id'):
    if rid not in routes.index:
        continue
    pat = collections.Counter(g.stops).most_common(1)[0][0]
    if len(pat) < 2:
        continue
    same = g[g.stops == pat]
    first = same.iloc[0]
    off = [int(x - first.m[0]) for x in first.m]
    r = routes.loc[rid]
    key = (str(r.route_short_name).strip(), str(r.route_long_name).strip(), pat)
    ent = merged.setdefault(key, [off, set()])
    ent[1].update(int(m[0]) % 1440 for m in same.m)

sidx, S, R = {}, [], []
for (short, long_, pat), (off, starts) in merged.items():
    ids = []
    for s in pat:
        if s not in stops.index:
            ids = None
            break
        if s not in sidx:
            sidx[s] = len(S)
            S.append([stops.loc[s, 'stop_name'].strip(), round(float(stops.loc[s, 'stop_lat']), 5), round(float(stops.loc[s, 'stop_lon']), 5)])
        ids.append(sidx[s])
    if ids:
        R.append([short, long_, ids, off, sorted(starts)])

ver = open(B + 'feed_info.txt').read().split('\n')[1].split(',')[5]
json.dump({'s': S, 'r': R, 'v': ver}, open(out, 'w'), separators=(',', ':'), ensure_ascii=False)
print(f'{len(R)} bus route patterns, {len(S)} stops, feed {ver}')
