#!/usr/bin/env bash
# Keep the Base Wallet API + its public tunnel alive across process crashes.
#
# Why: this strategy's public URL rides on a Cloudflare QUICK tunnel, whose
# subdomain can die silently if `node` or `cloudflared` ever restarts/crashes
# between turns. If it's down at publish time, paying callers hit a dead
# subdomain. This supervisor auto-restarts both; it does NOT churn the live
# URL while one is already up (re-running never re-rolls the quick-tunnel name).
#
# Usage:
#   export EXPLORER_API_KEY=<your_Etherscan_V2_key>     # covers chainid 8453
#   nohup ./supervise.sh >> supervise.log 2>&1 &
#
# It is idempotent: it only starts a component that isn't already serving.

set -u
PORT="${HOST_PORT:-8080}"
LOCAL="http://127.0.0.1:${PORT}"
BASE_RPC_URL="${BASE_RPC_URL:-https://mainnet.base.org}"

# --- 1) node server on :$PORT, auto-restart with backoff ---------------------
if ! (ss -ltn 2>/dev/null | grep -qE "[:.]${PORT}\b") && \
   ! curl -sf --max-time 3 "${LOCAL}/healthz" >/dev/null; then
  echo "[supervise] node not serving on :$PORT -> starting + supervising"
  ( while true; do
      PORT="$PORT" BASE_RPC_URL="$BASE_RPC_URL" \
        EXPLORER_API_KEY="${EXPLORER_API_KEY:-${BASESCAN_API_KEY:-}}" \
        node server.js >> node.log 2>&1
      echo "[supervise] node exited ($?) -> restarting in 3s"
      sleep 3
    done ) &
else
  echo "[supervise] node already serving on :$PORT (leaving it alone)"
fi

# --- 2) cloudflared quick tunnel -> $LOCAL, auto-restart ----------------------
if pgrep -f "cloudflared tunnel --url ${LOCAL}" >/dev/null; then
  echo "[supervise] cloudflared already forwarding to ${LOCAL} (leaving it alone — no URL churn)"
else
  echo "[supervise] starting + supervising cloudflared"
  ( while true; do
      cloudflared tunnel --url "${LOCAL}" >> cf_tunnel.log 2>&1
      echo "[supervise] cloudflared exited -> restarting in 3s"
      sleep 3
    done ) &
fi

# --- report the live public URL ---------------------------------------------
sleep 4
URL=$(cat cf_tunnel.log _cf_tunnel*.log 2>/dev/null | grep -o 'https://[a-z0-9-]*\.trycloudflare\.com' | sort -u | tail -1)
echo "[supervise] node=$PORT cloudflared=up"
echo "[supervise] public url = ${URL:-<see cf_tunnel.log>}"
