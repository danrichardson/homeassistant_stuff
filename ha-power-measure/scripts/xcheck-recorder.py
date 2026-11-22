# READ-ONLY independent check of an energy figure, straight from Home Assistant's recorder database.
# Runs INSIDE the homeassistant container (python3 + sqlite3 are there). Use the wrapper:
#     bash scripts/xcheck-recorder.sh sensor.vuetonia_123_1min 2026-11-19T11:00:00Z 2026-11-19T11:55:00Z
#
# It integrates the raw `states` rows with a plain sample-and-hold loop that shares NO code with the card,
# then does the same from HA's own 5-minute (statistics_short_term) and hourly (statistics) means, clipping bins
# to the range exactly as the card does. If the card's number is right, all three roughly agree (raw and 5-minute
# agree exactly on whole 5-minute ranges). Only reads: sqlite URI mode=ro and PRAGMA query_only=1, so it cannot
# change anything. The recorder is SQLite in WAL mode, so reading while HA writes is fine.
#
# Output is JSON. Values are NOT unit-converted: for a W sensor they are kWh; the printed unit_of_measurement tells
# you if you need to scale (a kW sensor's figures are 1000x too small). ASCII only.
import json
import sqlite3
import sys
from datetime import datetime, timezone

DB = "file:/config/home-assistant_v2.db?mode=ro"


def parse(ts):
    # accepts 2026-11-19T11:00:00Z or +00:00
    return datetime.fromisoformat(ts.replace("Z", "+00:00")).astimezone(timezone.utc).timestamp()


def num(s):
    try:
        return float(s)
    except (TypeError, ValueError):
        return None


def main():
    if len(sys.argv) != 4:
        sys.exit("usage: xcheck-recorder.py <entity_id> <start ISO UTC> <end ISO UTC>")
    entity, a, b = sys.argv[1], parse(sys.argv[2]), parse(sys.argv[3])
    if not a < b:
        sys.exit("start must be before end")

    con = sqlite3.connect(DB, uri=True, timeout=30)
    con.execute("PRAGMA query_only=1")
    row = con.execute("select metadata_id from states_meta where entity_id=?", (entity,)).fetchone()
    if not row:
        sys.exit("entity not found in states_meta: " + entity)
    mid = row[0]

    # --- raw: the state in force at A (the anchor) plus every change up to B
    anchor = con.execute(
        "select last_updated_ts, state from states where metadata_id=? and last_updated_ts<=? "
        "order by last_updated_ts desc limit 1", (mid, a)).fetchone()
    rows = con.execute(
        "select last_updated_ts, state from states where metadata_id=? and last_updated_ts>? and last_updated_ts<=? "
        "order by last_updated_ts", (mid, a, b)).fetchall()
    states = ([anchor] if anchor else []) + rows
    S = [(t, num(v)) for t, v in states]

    ws = 0.0
    covered = 0.0
    segments = []
    for i, (t, w) in enumerate(S):
        nxt = S[i + 1][0] if i + 1 < len(S) else b
        s, e = max(t, a), min(nxt, b)
        if w is not None and e > s:
            ws += w * (e - s)
            covered += e - s
            segments.append((s, e))
    gaps = []
    cursor = a
    for s, e in segments:
        if s > cursor + 1e-6:
            gaps.append([round(cursor - a, 1), round(s - a, 1)])
        cursor = e
    if cursor < b - 1e-6:
        gaps.append([round(cursor - a, 1), round(b - a, 1)])

    out = {
        "entity": entity,
        "range_s": round(b - a, 1),
        "raw_rows_in_range": len(rows),
        "raw_has_anchor": anchor is not None,
        "raw_kwh_sample_and_hold": round(ws / 3.6e6, 4),
        "raw_covered_s": round(covered, 1),
        "raw_uncovered_gaps_s_from_start": gaps,
    }
    if len(S) > 2:
        d = sorted(round(S[i + 1][0] - S[i][0], 1) for i in range(len(S) - 1))
        out["update_interval_s_min_median_max"] = [d[0], d[len(d) // 2], d[-1]]

    # --- statistics: mean x overlap, clipped to the range (same rule as the card)
    unit = None
    meta = con.execute("select id, unit_of_measurement from statistics_meta where statistic_id=?", (entity,)).fetchone()
    if meta:
        sid, unit = meta
        for label, table, period in (("5min", "statistics_short_term", 300), ("hour", "statistics", 3600)):
            bins = con.execute(
                "select start_ts, mean from %s where metadata_id=? and start_ts<? and start_ts+?>? order by start_ts" % table,
                (sid, b, period, a)).fetchall()
            wsum = 0.0
            cov = 0.0
            for s0, mean in bins:
                lo, hi = max(s0, a), min(s0 + period, b)
                if mean is not None and hi > lo:
                    wsum += mean * (hi - lo)
                    cov += hi - lo
            out["stat_" + label] = {"bins": len(bins), "kwh": round(wsum / 3.6e6, 4), "covered_s": round(cov, 1)}
    else:
        out["statistics"] = "no statistics metadata (the entity has no state_class?)"
    out["unit_of_measurement"] = unit
    out["note"] = "kwh figures assume the unit is W; if the unit is kW the real energy is 1000x these"
    print(json.dumps(out, indent=1))


main()
