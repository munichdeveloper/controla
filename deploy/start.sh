#!/bin/bash
set -eu

# Only the ingress is public. It normalizes client IPs before Next's rewrite.
export CONTROLA_AUTH_TRUST_FORWARDED_FOR="${CONTROLA_AUTH_TRUST_FORWARDED_FOR:-true}"
export CONTROLA_AUTH_FORWARDED_FOR_TRUSTED_HOPS="${CONTROLA_AUTH_FORWARDED_FOR_TRUSTED_HOPS:-1}"
export SERVER_ADDRESS="${SERVER_ADDRESS:-127.0.0.1}"
java -jar /app/backend.jar &
backend_pid=$!
(cd /app/frontend && HOSTNAME=127.0.0.1 PORT="${CONTROLA_NEXT_PORT:-3001}" exec node server.js) &
frontend_pid=$!
node /app/ingress.mjs &
ingress_pid=$!

cleanup() {
    kill -TERM "$backend_pid" "$frontend_pid" "$ingress_pid" 2>/dev/null || true
    wait "$backend_pid" "$frontend_pid" "$ingress_pid" 2>/dev/null || true
}
trap 'cleanup; exit 0' TERM INT

# Any process ending means the combined service needs to restart.
set +e
wait -n "$backend_pid" "$frontend_pid" "$ingress_pid"
status=$?
cleanup
if [ "$status" -eq 0 ]; then status=1; fi
exit "$status"
