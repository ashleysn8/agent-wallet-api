# Base Wallet Portfolio

Query a Base wallet in a single JSON call: USDC balance, full token list with
lifetime in/out per token, last 5 tx hashes, and 24h USDC net flow. No
per-task setup, no per-job human loop — just the address.

## Who it's for

- DeFi dashboards and portfolio trackers
- Trading bots that need live on-chain state on Base
- Small SaaS products that surface a wallet's holdings
- Anything that wants USDC balance + flow on Base without scraping a
  block explorer

## What you get

One `GET` call. The response:

- `usdc_balance` — decimal string, human units (e.g. `"1234.567890"`)
- `tokens` — array of every ERC20 the address has ever touched, with symbol,
  name, decimals, current balance, and all-time in/out per token
- `last_5_txs` — the 5 most recent tx hashes on Base
- `flow_24h` — USDC in, USDC out, and net over the last 24 hours

All balance/flow numbers are decimal strings (no scientific notation),
exact to the token's real decimal places.

## Auth

Standard RapidAPI key in the `x-rapidapi-key` header. No additional tokens.

## Limits

- Basic plan: 10k calls/month
- 1 call per 500 ms (RapidAPI default)
- Payload is JSON, ~1–10 KB typical

## Notes

- Reads directly from Base RPC + BaseScan. Sub-second p95 on a warm node.
- If the address has never touched Base, `tokens` and `last_5_txs` come
  back as empty arrays and USDC figures as zero — that's a valid answer,
  not an error.
- The per-token `in_lifetime`/`out_lifetime` fields are all-time totals,
  not 24h windows; use `flow_24h` for a true 24h USDC figure.
