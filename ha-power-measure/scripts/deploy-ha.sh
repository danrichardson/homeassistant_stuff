#!/usr/bin/env bash
# Deploy the built card to Dan's Home Assistant. Read docs/DEPLOY.md first.
#
#   bash scripts/deploy-ha.sh --check            read-only: compare the local build with what HA serves (default)
#   bash scripts/deploy-ha.sh --deploy           test, build, push, verify (no-op if already deployed)
#   bash scripts/deploy-ha.sh --rollback 0.2.0   copy an archived version back over the stable file
#
# How it works: Home Assistant OS runs as Proxmox VM 240. The QEMU guest agent runs commands on the HAOS
# HOST, where the HA config volume is /mnt/data/supervisor/homeassistant. We push base64 over ssh to a temp
# file, rename it into place (so HA never serves a half-written file), then verify the sha256 on the host
# AND over HTTP. Nothing here needs an HA login or token.
#
# Files in www/ha-power-measure/:  ha-power-measure.js (stable, what the loader imports),
# ha-power-measure-<version>.js (immutable archive per release), ha-power-measure-loader.js (the resource).
#
# Env overrides: PVE_HOST (node that runs VM 240; check `qm list` if the VM moves), VMID, HA_URL, SKIP_TESTS=1.
# ASCII only, per the user's global rule.

set -euo pipefail

PVE_HOST="${PVE_HOST:-pve3.throughlinetech.net}"
VMID="${VMID:-240}"
HA_URL="${HA_URL:-http://192.168.29.83:8123}"
DEST="/mnt/data/supervisor/homeassistant/www/ha-power-measure"
MODE="${1:---check}"

cd "$(dirname "$0")/.."
VERSION="$(sed -n 's/.*"version": *"\([^"]*\)".*/\1/p' package.json | head -1)"
BUNDLE="dist/ha-power-measure.js"
LOADER="loader/ha-power-measure-loader.js"

say() { printf '%s\n' "$*"; }
die() { printf 'ERROR: %s\n' "$*" >&2; exit 1; }
sha_of() { sha256sum "$1" | cut -d' ' -f1; }

# Run a command on the HAOS host through the guest agent. Prints stdout; fails if the exit code is not 0.
guest() {
  local out
  out="$(ssh -o BatchMode=yes -o ConnectTimeout=10 -l root "$PVE_HOST" "qm guest exec $VMID -- /bin/sh -c '$1'")" \
    || die "ssh/qm failed (is $PVE_HOST the node running VM $VMID? try: ssh root@$PVE_HOST qm list)"
  printf '%s' "$out" | grep -q '"exitcode" : 0' || die "command failed on the HAOS host: $1
$out"
  printf '%s' "$out" | python -c 'import sys,json; print(json.load(sys.stdin).get("out-data",""), end="")'
}

# Push a local file to a path on the HAOS host (via a temp file + rename). Content comes from stdin as base64.
push() {
  local src="$1" dst="$2" tmp
  tmp="$DEST/.push.$$"
  base64 -w0 "$src" | ssh -o BatchMode=yes -l root "$PVE_HOST" \
    "qm guest exec $VMID --pass-stdin 1 -- /bin/sh -c 'base64 -d > $tmp && chmod 644 $tmp && mv $tmp $dst'" \
    | grep -q '"exitcode" : 0' || die "push of $src to $dst failed"
}

served_sha() { # sha256 of what HA serves over HTTP for a www file name
  curl -s -m 15 -o /tmp/ha-served.$$ -w '%{http_code}' "$HA_URL/local/ha-power-measure/$1" | grep -q 200 || { rm -f /tmp/ha-served.$$; echo "(HTTP error)"; return 0; }
  sha_of /tmp/ha-served.$$; rm -f /tmp/ha-served.$$
}

host_sha() { guest "sha256sum $DEST/$1 2>/dev/null | cut -d\" \" -f1" || true; }

report() {
  local local_sha=""
  [ -f "$BUNDLE" ] && local_sha="$(sha_of "$BUNDLE")"
  say "package.json version : $VERSION"
  say "local build          : ${local_sha:-(not built: run npm run build)}"
  say "served stable file   : $(served_sha ha-power-measure.js)"
  say "served ${VERSION} archive : $(served_sha "ha-power-measure-$VERSION.js")"
  say "served loader        : $(served_sha ha-power-measure-loader.js)  (local: $(sha_of "$LOADER"))"
  say "files on the host:"
  guest "ls -la $DEST" | sed 's/^/  /'
}

case "$MODE" in
  --check)
    report
    ;;

  --deploy)
    if [ "${SKIP_TESTS:-0}" != "1" ]; then
      say "== typecheck, unit tests, build (set SKIP_TESTS=1 to skip the first two)"
      npm run typecheck >/dev/null && npm test >/dev/null || die "typecheck or unit tests failed; fix before deploying. (Also run: npm run test:e2e)"
    fi
    npm run build >/dev/null
    [ -f "$BUNDLE" ] || die "$BUNDLE missing after build"
    LOCAL="$(sha_of "$BUNDLE")"
    ARCHIVE="ha-power-measure-$VERSION.js"

    say "== checking the host"
    guest "test -d $DEST" >/dev/null || die "$DEST does not exist on the HAOS host"
    HOST_ARCHIVE="$(host_sha "$ARCHIVE")"
    HOST_STABLE="$(host_sha ha-power-measure.js)"
    if [ -n "$HOST_ARCHIVE" ] && [ "$HOST_ARCHIVE" != "$LOCAL" ]; then
      die "$ARCHIVE already exists on HA with DIFFERENT content. Versions are immutable: bump package.json and src/version.ts, rebuild, retry."
    fi

    if [ "$HOST_ARCHIVE" = "$LOCAL" ] && [ "$HOST_STABLE" = "$LOCAL" ]; then
      say "already deployed: nothing to do"
    else
      say "== pushing $VERSION"
      [ -n "$HOST_ARCHIVE" ] || push "$BUNDLE" "$DEST/$ARCHIVE"
      push "$BUNDLE" "$DEST/ha-power-measure.js"
    fi

    # the loader almost never changes; push it only if missing or different
    LOADER_LOCAL="$(sha_of "$LOADER")"
    if [ "$(host_sha ha-power-measure-loader.js)" != "$LOADER_LOCAL" ]; then
      say "== pushing the loader"
      push "$LOADER" "$DEST/ha-power-measure-loader.js"
    fi

    say "== verifying over HTTP"
    [ "$(served_sha ha-power-measure.js)" = "$LOCAL" ] || die "HA serves different bytes for ha-power-measure.js"
    [ "$(served_sha "$ARCHIVE")" = "$LOCAL" ] || die "HA serves different bytes for $ARCHIVE"
    [ "$(served_sha ha-power-measure-loader.js)" = "$LOADER_LOCAL" ] || die "HA serves a different loader"
    say "OK: $VERSION is live ($LOCAL). Reload the dashboard (the loader fetches fresh)."
    say "Roll back with: bash scripts/deploy-ha.sh --rollback <previous version>"
    ;;

  --rollback)
    TARGET="${2:-}"; [ -n "$TARGET" ] || die "usage: --rollback <version>   (e.g. 0.2.0)"
    case "$TARGET" in *[!0-9.]*) die "version looks wrong: $TARGET";; esac
    ARCHIVE="ha-power-measure-$TARGET.js"
    WANT="$(host_sha "$ARCHIVE")"; [ -n "$WANT" ] || die "$ARCHIVE is not on the host"
    say "== restoring $TARGET over ha-power-measure.js"
    guest "cp $DEST/$ARCHIVE $DEST/.rb.$$ && mv $DEST/.rb.$$ $DEST/ha-power-measure.js" >/dev/null
    [ "$(served_sha ha-power-measure.js)" = "$WANT" ] || die "HA does not serve the restored file"
    say "OK: HA now serves $TARGET. Reload the dashboard."
    ;;

  *) die "unknown mode '$MODE' (use --check, --deploy, or --rollback <version>)" ;;
esac
