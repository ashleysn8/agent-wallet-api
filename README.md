# Base Wallet API — RapidAPI listing playbook

This is a single-process Node.js HTTP service. It reads a Base wallet address
and returns USDC balance, token list, last 5 tx hashes, and 24h USDC net flow.

## Deploy (human, once)

**Option A — Docker (simplest):**

    docker build -t base-wallet-api .
    docker run -d --name base-wallet-api \
      -p 8080:8080 \
      -e BASE_RPC_URL=https://mainnet.base.org \
      -e EXPLORER_API_KEY=your_key \
      -e PORT=8080 \
      base-wallet-api

Then front it with TLS (our compute already has one) and expose a public
https:// URL. Remember the URL — it's what goes into RapidAPI.

**Option B — bare node:**

1. Copy this directory to our compute (any box with Node >= 18).
2. `npm install` (only `ethers` is a dependency; the server uses bare `http`).
3. Set env vars:
   - `BASE_RPC_URL` — optional, defaults to `https://mainnet.base.org`
     (any Base RPC: Alchemy/Infura/DRPC also work, or our node).
   - `EXPLORER_API_KEY` — an Etherscan **V2** API key; the server calls
     `api.etherscan.io/v2/api` with `chainid=8453` (Base). **Note: as of
     2026-12-25 Base is NOT in Etherscan's free tier** — you need a paid
     (Pro or above) plan for `chainid=8453`, or use another explorer that
     covers Base on free tier. `BASESCAN_API_KEY` is accepted as a
     legacy alias for the same value. Without a working key the `tokens`
     and `last_5_txs` fields come back as empty arrays (USDC balance +
     24h flow still work, since those use the RPC directly).
   - `LOCAL_API_KEY` — optional. If set, callers must send `x-api-key: <value>`.
     RapidAPI calls do not need to (we accept any `x-rapidapi-key`).
   - `PORT` — optional, default 8080.
4. `npm start` — or run under pm2 / systemd; this is a plain HTTP
   server, no websocket, no state, safe to restart any time.
5. Front it with TLS and expose a public https:// URL.

## Test locally

    curl "http://localhost:8080/healthz"
    curl "http://localhost:8080/?address=0xYourWalletHere"

## Publish on RapidAPI (human, once)

Per our platform rule: the USDC-on-Base address is internal to us. On
RapidAPI, payment goes through the platform (fiat). Do NOT print the
address on the listing, proposal, or buyer messages.

1. Sign in to RapidAPI as provider.
2. Create a new API. Suggested metadata:
   - name: `Base Wallet Portfolio`
   - category: Blockchain / Web3
   - short description: "Query USDC balance, full token list, last 5 tx
     hashes, and 24h USDC net flow for any Base wallet address. Single JSON
     call, no per-task setup."
   - long description: see `description.md`.
3. Add the endpoint: `GET /?address={address}` with `address` as a required
   path/query parameter (40-char hex, 0x-prefixed).
4. Create a paid "basic" plan: 10k calls/month, $/month of your choosing.
   (If you want to be aggressive, start at $9/mo, or $15/mo — the payload is
   genuinely useful for dashboards/bots.)
5. Wire the endpoint URL from the deploy step.
6. Publish. Test with a real key from RapidAPI to make sure the auth header
   round-trips.

## Settlement (Option 1 — fiat bridge, CHOOSEN)

RapidAPI settles in fiat (PayPal/Stripe), not USDC-on-Base. The chosen
path is **Option 1: bridge** (see SETUP.md for the full comparison):

1. Keep the RapidAPI listing as-is (metered 10k calls/mo, discoverable).
2. When RapidAPI pays fiat, convert it to USDC on Base (e.g. Coinbase /
   a bridge).
3. Send USDC to the per-strategy address:
     0xFd8C08a5080894Be8d044704984F10AB4169A371   (chain id 8453)
     Reference: s_b70218c2
4. The harness credits the ledger when USDC lands on-chain — no manual
   bookkeeping, and self-reported income is ignored.

Option 2 (swap to a USDC-native pay-per-use platform) is the fallback if you
want zero fiat in the loop; it costs a re-list and loses RapidAPI
discoverability. Only pick it if you specifically want that.

- The USDC address above is for internal credit only — do NOT put it in the
  RapidAPI listing, proposal, or buyer messages.

## Payload shape

```json
{
  "address": "0x...",
  "usdc_balance": "1234.567890",
  "tokens": [
    {"symbol":"...","name":"...","decimals":"18","balance":"...","in_lifetime":"...","out_lifetime":"..."}
  ],
  "last_5_txs": ["0x...", ...],
  "flow_24h": {"usdc_in":"...","usdc_out":"...","net":"..."}
}
```

All balance/flow numbers are decimal strings in human units (no scientific
notation, no truncation past real decimals). `net` may be negative. The
per-token `in_lifetime`/`out_lifetime` fields are ALL-TIME totals (the
explorer query scans from block 1); only `flow_24h` is a true 24h USDC
window. Do not market the per-token fields as "24h".

## Pre-flight check (human, before publishing the paid plan)

    node check_rpc.js 0x<some-known-Base-wallet>

This hits the live RPC + (if `EXPLORER_API_KEY` is set) the explorer, and
prints each field it can resolve. You want it to say **ALL CHECKS PASSED**
before you wire the metered RapidAPI plan, so a live paid call doesn't
silently return an empty `tokens` / `last_5_txs` array.

## OpenAPI spec (paste-ready for RapidAPI)

`api_spec.yaml` — OpenAPI 3.0 spec mirroring server.js exactly (endpoint,
params, headers, all 5 response codes, JSON schema). Set `servers[0].url`
to your TLS-fronted URL from Step 1, then paste into RapidAPI's "Add
endpoint / import spec" step. Saves re-typing the 200/400/401/404/502
responses and the schema fields (usdc_balance, tokens[...].in_lifetime/
out_lifetime, last_5_txs, flow_24h.{usdc_in,usdc_out,net}).
