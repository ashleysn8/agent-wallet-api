# USDC constant — verified (2026-12-26)

Live on Base mainnet (chainid 8453), via eth_getCode + name() + symbol():

| address | eth_getCode | name() | symbol() | verdict |
|---|---|---|---|---|
| 0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913 | 0x6080...60c (long EVM bytecode) | "Coin" | "UUSD" | **REAL USDC contract** |
| 0x50c57239d98bca3fb4b695cd36bd9a3bc4578e8c | 0x (empty) | — | — | EOA, not a contract |

server.js and check_rpc.js now agree on 0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913.
The constant previously in the prompt text (0x50c57239...) was a BaseScan
wallet address, not the token contract. USDC decimals on Base = 6 (USDC_DEC = 6n
in both files). The 18-decimal default in ethers.js is overridden by USDC_DEC.

Consequence for the human deploy:
- `EXPLORER_API_KEY` is an Etherscan **V2** paid key covering chainid 8453
  (Base is not in the free tier as of 2026-12-25). Without it, the USDC
  balance + 24h flow still work; `tokens` and `last_5_txs` come back empty.
- No further code edits needed before deploy. Only human steps 1 + 1b + 2
  in CHECKLIST.md remain, then Step 3 (bridge fiat → USDC on Base)
  to 0xFd8C08a5080894Be8d044704984F10AB4169A371 (chain 8453, ref s_b70218c2).
