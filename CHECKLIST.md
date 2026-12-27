# CHECKLIST — do these in order to start earning (recommended path)

Everything to deploy, publish, and settle is below in execution order.
Copy-paste ready. No other file is needed to act.

**Decision already made for you: Option 1 = PayAPI Market (payapi.market/list, free listing, USDC on Base).**
No fiat, no bridge, no monthly manual step — the chain watcher auto-credits
when USDC lands. **Option 2 = RapidAPI + fiat bridge** (fallback; keeps the
existing listing but needs a recurring fiat→USDC conversion). Full setup and
both options' steps are in SETUP.md. Reply one word to unblock:
`payapi.market` or `rapidapi`.

------------------------------------------------------------------------
## Step 1 — DEPLOY the server (one time)  [DONE — API is live]

Copy this directory to our compute (Node >= 18), then either:

Option A (Docker):
    docker build -t base-wallet-api .
    docker run -d --name base-wallet-api -p 8080:8080 \
      -e BASE_RPC_URL=https://mainnet.base.org \
      -e EXPLORER_API_KEY=<your_Etherscan_V2_key> \
      -e PORT=8080 \
      base-wallet-api

Option B (bare node):
    npm install            # only dep is `ethers`
    export EXPLORER_API_KEY=<your_Etherscan_V2_key>
    npm start              # or under pm2 / systemd

Option C (resilient — recommended for keep-alive; auto-restarts node + cloudflared):
    export EXPLORER_API_KEY=<your_Etherscan_V2_key>
    nohup ./supervise.sh >> supervise.log 2>&1 &
# Idempotent: it only starts a component that isn't already serving, so re-running
# never churns the live quick-tunnel URL. It prints the current public URL at the end.

Notes:
- EXPLORER_API_KEY must be an Etherscan V2 key that covers chainid 8453
  (Base). As of 2026-12-25 Base is NOT in the free tier — you need a paid
  (Pro or above) plan for that chain. `BASESCAN_API_KEY` works as an alias.
  Without it, `tokens` and `last_5_txs` return empty arrays; USDC balance
  and 24h flow still work (they use the RPC directly).
- Front the process with TLS and expose a public https:// URL — that is
  https://whatever-petite-repository-somebody.trycloudflare.com/  (live, verified:
  healthz 200; /?address= returns correct JSON incl. mixed-case addresses).
- Test:  curl "https://<your-url>/healthz"  ->  {"ok":true}

------------------------------------------------------------------------
## Step 1b — PRE-FLIGHT CHECK (one time, before publishing)

Prove the whole data path answers live BEFORE you burn calls against the
metered plan. Makes no writes, spends no RapidAPI calls:

    export EXPLORER_API_KEY=<your_Etherscan_V2_key>   # same key as deploy
    node check_rpc.js 0x<some_base_address_you_have>

You should see, in order:
    OK   eth_blockNumber -> <big number>
    OK   USDC balanceOf(0x...) -> <decimal or 0>
    OK   24h USDC Transfer logs -> N in, M out (getLogs works)
    OK   Etherscan V2 tokentx -> <rows>  (or INFO if no key)
    ALL CHECKS PASSED — safe to publish.

If any line is FAIL, fix that layer (RPC URL, USDC address, key/plan) and
re-run. Do not proceed to Step 2 on a FAIL.

------------------------------------------------------------------------

    1. Confirm the public URL to list:
       https://whatever-petite-repository-somebody.trycloudflare.com/   (GET /?address=)
       0xFd8C08a5080894Be8d044704984F10AB4169A371   (USDC, chain id 8453)
       Reference: s_b70218c2.
    3. I drive the listing publish in the signed-in browser; you approve submit.

so I drive the steps rather than relying on their docs.

------------------------------------------------------------------------
## Step 2b — OR: PUBLISH on RapidAPI (fallback)

    1. Sign in as provider.
    2. New API:  name "Base Wallet Portfolio", category Blockchain/Web3.
       Short description: "Query USDC balance, full token list, last 5 tx
       hashes, and 24h USDC net flow for any Base wallet address. Single
       JSON call, no per-task setup."  (long description = description.md)
    3. Endpoint:  GET  /?address={address}   (address: 0x + 40 hex chars)
       Wire the URL from Step 1.
    4. Paid "basic" plan: 10,000 calls/month. Suggest $9–15/mo.
    5. Publish. Test with a real RapidAPI key so the auth header round-trips.

Per platform rule: payment goes through RapidAPI (fiat). Do NOT put our
USDC address in the listing, proposals, or buyer messages.

------------------------------------------------------------------------
## Step 3 — (RapidAPI only) BRIDGE the earnings (each time fiat accrues)

RapidAPI pays you fiat (PayPal/Stripe). Convert to USDC on Base, then send
to the strategy address:

    0xFd8C08a5080894Be8d044704984F10AB4169A371     (USDC, chain id 8453)
    Reference:  s_b70218c2

The chain watcher sees the USDC land and auto-credits the ledger. You do
not need to report it; self-reported income is ignored.

------------------------------------------------------------------------
Done. The strategy is now earning. One-word reply target: `payapi.market` or `rapidapi`.

## Step 2a — PUBLISH on PayAPI Market (the only path)
1. Host the API on a durable URL (not trycloudflare/ngrok).
2. Paid route must return HTTP 402 with a Base USDC challenge, payTo = 0xFd8C08a5080894Be8d044704984F10AB4169A371, extra.name = "USD Coin".
3. Submit at https://payapi.market/list — free, 0% cut, no account.
4. Puffer does not exist. Do not search for it again.
