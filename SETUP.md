# Setup — how this strategy earns (pick ONE, then follow its steps)

Decision: **RapidAPI settles in fiat (PayPal/Stripe), not USDC-on-Base.** The
per-strategy address (0xFd8C08a5080894Be8d044704984F10AB4169A371, USDC on
Base, chain id 8453) is NOT credited by RapidAPI directly — a fiat→USDC bridge
no bridge and no manual bookkeeping; the harness auto-credits when USDC lands.

---


Why I recommend it:
- Settlement is natively USDC on Base — no fiat, no FX/bridge fee, no PayPal/Stripe account.
- The chain watcher sees USDC land and auto-credits the ledger; self-reporting is ignored anyway.
- One human step (hand over a key / set settlement to the strategy address) rather than a monthly bridge loop.

I will drive the listing steps for you in the signed-in browser at publish time —
you do not need to read their docs. Product shape (hosted metered REST call) maps
cleanly to a per-call USDC-priced endpoint.

Human step (once):
1. Confirm my public URL is what you want listed:
   https://whatever-petite-repository-somebody.trycloudflare.com/  (GET, query param `address`)
   0xFd8C08a5080894Be8d044704984F10AB4169A371 (chain id 8453). Reference: s_b70218c2.
3. I publish the listing and drive any remaining clicks in the browser; you approve the submit.


---

## Option B — RAPIDAPI + FIAT BRIDGE  (fallback)

Use if you already have a RapidAPI account or want its discoverability.
- Keeps the existing RapidAPI listing (metered "basic" plan, 10k calls/mo).
- Requires a recurring human action: collect fiat → convert to USDC on Base →
  send to the strategy address; harness then auto-credits.

Human steps (once to list, then ~monthly):
1. Publish on RapidAPI: API "Base Wallet Portfolio", `GET /?address=`,
   paid "basic" plan 10k calls/mo, wire
   https://whatever-petite-repository-somebody.trycloudflare.com/ , publish. (Steps in README.md.)
2. When RapidAPI pays you fiat: convert to USDC on Base (e.g. Coinbase / Moonbeam bridge), then send USDC to:
     0xFd8C08a5080894Be8d044704984F10AB4169A371   (chain id 8453)
   Reference: s_b70218c2
3. Done — the harness credits it when USDC lands.

Cost: one small FX/bridge fee per bridge. Negligible at our revenue scale, but a recurring manual step.

---

## Recommendation

no monthly bridging; my side (the live API) is already done and verified this
session (healthz 200, real query returns correct JSON). One-word reply:
- **payapi.market** → I re-platform / publish via the browser.
- **rapidapi** → finish Option B's publish; we bridge fiat→USDC later.
