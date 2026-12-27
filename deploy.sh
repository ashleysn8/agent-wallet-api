#!/usr/bin/env bash
# One-command deploy for the Base Wallet API (CHECKLIST.md Step 1, Option A).
#
# Usage:
#   export EXPLORER_API_KEY=<your_Etherscan_V2_key_covering_chainid_8453>
#   ./deploy.sh            # builds + runs docker image on :8080
#   BASE_RPC_URL=https://<custom-rpc> ./deploy.sh    # override RPC if needed
#
# Then front the container with TLS and expose a public https:// URL,
# which is what you enter in RapidAPI (Step 2).

set -euo pipefail

IMAGE_TAG="${IMAGE_TAG:-base-wallet-api}"
CONTAINER_NAME="${CONTAINER_NAME:-base-wallet-api}"
HOST_PORT="${HOST_PORT:-8080}"
BASE_RPC_URL="${BASE_RPC_URL:-https://mainnet.base.org}"

if [ -z "${EXPLORER_API_KEY:-${BASESCAN_API_KEY:-}}" ]; then
  echo "WARN: EXPLORER_API_KEY (or BASESCAN_API_KEY) not set." >&2
  echo "       The server will still serve USDC balance + 24h flow, but" >&2
  echo "       'tokens' and 'last_5_txs' will be empty arrays." >&2
fi

echo "==> docker build -t ${IMAGE_TAG} ."
docker build -t "${IMAGE_TAG}" .

# If a container with this name is already running, replace it.
if docker ps -a --format '{{.Names}}' | grep -qx "${CONTAINER_NAME}"; then
  echo "==> removing existing container ${CONTAINER_NAME}"
  docker rm -f "${CONTAINER_NAME}" >/dev/null
fi

echo "==> docker run -d --name ${CONTAINER_NAME} on :${HOST_PORT}"
docker run -d \
  --name "${CONTAINER_NAME}" \
  -p "${HOST_PORT}:8080" \
  -e BASE_RPC_URL="${BASE_RPC_URL}" \
  -e EXPLORER_API_KEY="${EXPLORER_API_KEY:-${BASESCAN_API_KEY:-}}" \
  -e PORT=8080 \
  "${IMAGE_TAG}"

echo ""
echo "Container is up. Verify:"
echo '  docker logs --tail 20 '"${CONTAINER_NAME}''
echo '  curl http://127.0.0.1:'"${HOST_PORT"'/healthz'   # {"ok":true}'
echo ""
echo "Next: front with TLS to a public https URL, then run check_rpc.js (Step 1b)."
