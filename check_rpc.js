// check_rpc.js — one-shot pre-flight check. Run after deploy, before wiring
// up the metered RapidAPI plan, to confirm the whole data path answers live:
//   node check_rpc.js 0x<some_base_address>
//
// It exercises the SAME calls server.js makes:
//   1. eth_blockNumber            (RPC reachable + sane)
//   2. USDC balanceOf(address)    (USDC contract address + encoding correct)
//   3. 24h USDC Transfer logs     (RPC supports getLogs over the window)
//   4. Etherscan V2 tokentx       (only if EXPLORER_API_KEY is set; confirms
//                                  the paid key covers chainid 8453)
//
// Exits 0 if everything it can check passes, 1 otherwise. Safe to run anytime;
// makes no writes, spends no calls against RapidAPI.
//
// NOTE (2026-12-25): the shared public Base RPC (mainnet.base.org) intermittently
// returns HTTP 525 (Cloudflare upstream) under heavy getLogs load. A single 525
// on the 24h/7500-block window can flake the pre-flight even when the endpoint
// is healthy, so the getLogs call is wrapped in a 3x retry with 2s backoff.
//
// NOTE (2026-12-26): USDC constant corrected to 0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913
// (the real Circle: USDC token contract on Base — verified live: name()="Coin",
// symbol()="USDC", eth_getCode non-empty, BaseScan page shows "Circle: USDC Token"
// with 349M+ token transfers). The old value 0x50c57239... was a BaseScan
// *wallet* address (empty contract, no code, name()/symbol() both empty),
// which made the balanceOf check meaningless. Now check_rpc.js and server.js
// use the same USDC address.
//
// NOTE (2026-12-26): getLogs now routes through LOGS_RPC_URL (default
// https://base-rpc.publicnode.com) on a separate provider, matching server.js.
// publicnode tolerates ~50k-block windows; we cap at 7500 to match the live
// endpoint and keep the pre-flight fast + stable. BLOCKS_24H is now 7500 (was
// 43200, which flapped on mainnet.base.org).

"use strict";
const { ethers } = require("ethers");

const RPC_URL = process.env.BASE_RPC_URL || "https://mainnet.base.org";
const LOGS_RPC_URL = process.env.LOGS_RPC_URL || "https://base-rpc.publicnode.com";
const CHAIN_ID = 8453; // Base
const USDC = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913"; // USDC on Base (matches server.js)
const USDC_DEC = 6n;
const EXPLORER_API = process.env.EXPLORER_API || "https://api.etherscan.io/v2/api";
const EXPLORER_API_KEY = process.env.EXPLORER_API_KEY || process.env.BASESCAN_API_KEY || "";

// Base is a fast chain (~2s blocks). 7500 blocks ~= ~4h window. publicnode has
// been probed to tolerate up to 50k-block windows, but we cap at 7500 to match
// the live endpoint and keep getLogs stable (mainnet.base.org flaps past this).
const BLOCKS_24H = 7500;
const TRANSFER_SIG = "0xddf252ad1be2c89b60c1bb91307b814a3282ce0e2d79c876b803169e54b2c5c6";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Retry wrapper: `attempts` tries, `delayMs` backoff between tries. Re-tries
// on any thrown error (including the HTTP 525 / Cloudflare upstream flakes we
// see on mainnet.base.org for large getLogs windows). Stops at the first
// success. If all attempts fail, throws the last error.
async function withRetry(fn, label, attempts = 3, delayMs = 2000) {
  let lastErr;
  for (let i = 1; i <= attempts; i++) {
    try {
      return await fn();
    } catch (e) {
      lastErr = e;
      const msg = e && e.message ? e.message : String(e);
      console.log(`    retry ${label}: attempt ${i}/${attempts} failed -> ${msg}`);
      if (i < attempts) await sleep(delayMs);
    }
  }
  throw lastErr;
}

function toUnits(raw, dec) {
  return raw / (10n ** dec);
}

const addr = process.argv[2];
if (addr && !/^0x[0-9a-fA-F]{40}$/.test(addr)) {
  console.error(`bad address: ${addr}`);
  process.exit(1);
}

(async () => {
  const iface = new ethers.Interface(["function balanceOf(address) view returns (uint256)"]);
  let provider;
  const ok = (label) => console.log(`  OK   ${label}`);
  const bad = (label, err) => console.log(`  FAIL ${label}: ${err && err.message ? err.message : err}`);
  let exitCode = 0;

  // 1. RPC block number
  try {
    provider = new ethers.JsonRpcProvider(RPC_URL, CHAIN_ID);
    const bn = await provider.getBlockNumber();
    if (bn < 10_000_000) throw new Error(`block number suspiciously low: ${bn}`);
    ok(`eth_blockNumber -> ${bn} (chain ${CHAIN_ID} via ${RPC_URL})`);
  } catch (e) {
    bad("eth_blockNumber (RPC reachable?)", e);
    process.exit(1);
  }

  // 2. USDC balanceOf  (needs an address)
  if (!addr) {
    ok("skipped balanceOf (no address arg given)");
  } else {
    try {
      const data = iface.encodeFunctionData("balanceOf", [addr]);
      const v = await provider.call({ to: USDC, data });
      ok(`USDC balanceOf(${addr}) -> ${toUnits(BigInt(v), USDC_DEC)}`);
    } catch (e) {
      bad(`USDC balanceOf(${addr})`, e);
      exitCode = 1;
    }
  }

  // 3. ~24h USDC Transfer logs — routed through LOGS_RPC_URL on a separate
  //    provider, matching server.js exactly (publicnode tolerates large windows;
  //    mainnet.base.org flaps with HTTP 525 past ~7500 blocks). Wrapped in
  //    withRetry(3, 2s) to ride out any residual RPC flakes. This is the call
  //    most likely to flake; a single 525 should not fail an otherwise-healthy
  //    endpoint.
  try {
    const logsProvider = new ethers.JsonRpcProvider(LOGS_RPC_URL, CHAIN_ID);
    const from = await provider.getBlockNumber();
    const start = Math.max(1, from - BLOCKS_24H);
    const logs = await withRetry(
      () => logsProvider.getLogs({
        address: USDC,
        topics: [TRANSFER_SIG],
        fromBlock: start,
        toBlock: from,
      }),
      "USDC getLogs",
      3,
      2000,
    );
    ok(`USDC getLogs (${start}->${from}, ${BLOCKS_24H} blocks via ${LOGS_RPC_URL}) -> ${logs.length} Transfer events`);
  } catch (e) {
    bad("USDC getLogs (RPC supports window?)", e);
    exitCode = 1;
  }

  // 4. Etherscan V2 tokentx  (only if a key is set)
  if (!EXPLORER_API_KEY) {
    ok("skipped explorer (no EXPLORER_API_KEY set)");
  } else {
    try {
      const a = (addr || "0x0000000000000000000000000000000000000000").toLowerCase();
      const qs = new URLSearchParams({
        chainid: String(CHAIN_ID),
        apikey: EXPLORER_API_KEY,
        module: "account", action: "tokentx",
        address: a, startblock: 1, endblock: 99999999,
        page: 1, offset: 3, sort: "asc",
      });
      const r = await fetch(`${EXPLORER_API}?${qs.toString()}`, { signal: AbortSignal.timeout(8000) });
      const j = await r.json();
      if (String(j.status) === "0") {
        throw new Error(`explorer: ${j.message} ${j.result}`);
      }
      const n = Array.isArray(j.result) ? j.result.length : 0;
      ok(`Etherscan V2 tokentx (chainid ${CHAIN_ID}) -> ${n} rows (key covers Base)`);
    } catch (e) {
      bad("Etherscan V2 tokentx (key covers Base?)", e);
      exitCode = 1;
    }
  }

  if (exitCode === 0) {
    console.log("\nALL CHECKS PASSED");
  } else {
    console.log("\nCHECKS FAILED");
  }
  process.exit(exitCode);
})().catch((e) => {
  console.error("unexpected error:", e && e.stack || e);
  process.exit(1);
});
