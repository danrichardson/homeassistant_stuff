#!/usr/bin/env bash
# Independent, read-only energy check against the recorder database. See scripts/xcheck-recorder.py.
#
#   bash scripts/xcheck-recorder.sh <entity_id> <start ISO UTC> <end ISO UTC>
#   bash scripts/xcheck-recorder.sh sensor.vuetonia_123_1min 2026-11-19T11:00:00Z 2026-11-19T11:55:00Z
#
# Times are UTC (Pacific is UTC-8 in winter: 3:00 AM PST = 11:00Z). The card's debug drawer
# (`debug: true`) prints the exact UTC start/end of a selection, so you can paste those here.
# The recorder keeps 10 days (purge_keep_days) of raw history; older ranges only have statistics.
set -euo pipefail
[ $# -eq 3 ] || { echo "usage: $0 <entity_id> <start ISO UTC> <end ISO UTC>" >&2; exit 2; }
PVE_HOST="${PVE_HOST:-pve3.throughlinetech.net}"
VMID="${VMID:-240}"
cd "$(dirname "$0")"
ssh -o BatchMode=yes -l root "$PVE_HOST" \
  "qm guest exec $VMID --pass-stdin 1 -- /bin/sh -c 'docker exec -i homeassistant python3 - \"$1\" \"$2\" \"$3\"'" \
  < xcheck-recorder.py \
  | python -c 'import sys,json; d=json.load(sys.stdin); print(d.get("out-data") or ""); e=d.get("err-data"); e and print(e, file=sys.stderr); sys.exit(d.get("exitcode",1))'
