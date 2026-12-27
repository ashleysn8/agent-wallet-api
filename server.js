// Base Wallet API — single-process Node.js server for RapidAPI
//
// Endpoints
//   GET /?address=0x...   ->  portfolio payload (see README.md)
//   GET /healthz          ->  { ok: true }
//
// Payload
//   {
//     address, usdc_balance (decimal string, human units),
//     tokens: [{symbol, name, decimals, balance, in_lifetime, out_lifetime}],
//     last_5_txs: [hash, ...],
//     flow_24h: { usdc_in, usdc_out, net }   (decimal strings)
//   }
//
//   NOTE: tokens[].in_lifetime / out_lifetime are ALL-TIME totals (the
//   explorer tokentx query scans from block 1). Only flow_24h is a true
//   24h window. Do not market the per-token fields as "24h".
//
// Auth
//   RapidAPI passes `x-rapidapi-key` and we accept any value (the platform
//   meters the call). An optional `LOCAL_API_KEY` env, checked against
//   `x-api-key`, lets you gate locally.
//
// Env
//   BASE_RPC_URL        default https://mainnet.base.org
//   EXPLORER_API_KEY    Etherscan V2 API key (Base = chainid 8453; requires
//                       a paid/Pro plan — Base is NOT in the free tier as of
//                       2026-12-25). Without it, `tokens` and `last_5_txs`
//                       come back as empty arrays; USDC balance + 24h flow
//                       still work.
//   LOCAL_API_KEY       optional local secret
//   PORT               default 8080
"use strict";

const http = require("http");
const { ethers } = require("ethers");

const RPC_URL = process.env.BASE_RPC_URL || "https://mainnet.base.org";
// publicnode tolerates much larger eth_getLogs windows than mainnet.base.org
// (probed 50k-block ranges OK). Use it ONLY for the flow24h getLogs call;
// everything else stays on mainnet.base.org which is fine for balanceOf/blockNumber.
const LOGS_RPC_URL = process.env.LOGS_RPC_URL || "https://base-rpc.publicnode.com";
// Etherscan V2 (Base = chainid 8453). The old V1 endpoint
// api.basescan.org/api is now deprecated (returns status:0 "NOTOK").
const EXPLORER_API = process.env.EXPLORER_API || "https://api.etherscan.io/v2/api";
const CHAIN_ID = 8453; // Base
const EXPLORER_API_KEY = process.env.EXPLORER_API_KEY || process.env.BASESCAN_API_KEY || "";
const LOCAL_API_KEY = process.env.LOCAL_API_KEY || "";
const PORT = parseInt(process.env.PORT || "8080", 10);

const USDC = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913"; // USDC on Base (verified: name()=USDC, symbol()=USDC, code present)
const USDC_DEC = 6n;
const ZERO_ADDR = "0x00000000000000000000000000000000";
const BALANCEOF_SELECTOR = ethers.id("balanceOf(address)").slice(0, 10);
// Base blocks ~2s. 24h ≈ 7200 blocks. Give a bit of margin.
const BLOCKS_24H = 7500n;

const provider = new ethers.JsonRpcProvider(RPC_URL, CHAIN_ID);
const logsProvider = new ethers.JsonRpcProvider(LOGS_RPC_URL, CHAIN_ID);
const iface = new ethers.Interface([
  "event Transfer(address indexed from, address indexed to, uint256 value)",
  "function balanceOf(address) view returns (uint256)",
]);
const TRANSFER_TOPIC = iface.getEvent("Transfer").topicHash;

function toUnits(raw, dec) {
  const d = 10n ** dec;
  const q = raw / d;
  const r = raw % d;
  if (r === 0n) return q.toString();
  const fr = r.toString().padStart(Number(dec), "0").replace(/0+$/, "");
  return `${q.toString()}.${fr}`;
}

function checksum(address) {
  try {
    return ethers.getAddress(address);
  } catch {
    return address;
  }
}

async function usdcBalanceOf(address) {
  const data = iface.encodeFunctionData("balanceOf", [address]);
  const v = await provider.call({ to: USDC, data });
  return toUnits(BigInt(v), USDC_DEC);
}

async function explorerGet(params) {
  const qs = new URLSearchParams({ chainid: String(CHAIN_ID), apikey: EXPLORER_API_KEY, ...params });
  const r = await fetch(`${EXPLORER_API}?${qs.toString()}`, { signal: AbortSignal.timeout(8000) });
  const j = await r.json();
  if (String(j.status) === "0") {
    throw new Error(`explorer: ${j.message} ${j.result}`);
  }
  return j;
}

async function tokenList(address) {
  if (!EXPLORER_API_KEY) return [];
  const a = address.toLowerCase();
  const j = await explorerGet({
    module: "account", action: "tokentx",
    address: a, startblock: 1, endblock: 99999999,
    page: 1, offset: 500, sort: "asc",
  });
  const map = new Map();
  for (const it of j.result || []) {
    const dec = BigInt(it.tokenDecimal || 0);
    const addr = it.contractAddress?.toLowerCase();
    if (!addr) continue;
    if (!map.has(addr)) {
      map.set(addr, { addr, symbol: it.tokenSymbol || "", name: it.tokenName || "",
        decimals: Number(it.tokenDecimal || 0), balance: 0n, in_lifetime: 0n, out_lifetime: 0n });
    }
    const t = map.get(addr);
    const v = BigInt(it.value || "0");
    if (it.from === ZERO_ADDR.toLowerCase()) t.in_lifetime += v;
    else if (it.to === ZERO_ADDR.toLowerCase()) t.out_lifetime += v;
    else {
      if (it.from === a) t.out_lifetime += v;
      if (it.to === a) t.in_lifetime += v;
    }
    // net for held-token balance:
    if (it.to === a) t.balance += v;
    if (it.from === a) t.balance -= v;
  }
  const dec0 = (t) => toUnits(t.balance < 0n ? 0n : t.balance, t.decimals);
  const inT = (t) => toUnits(t.in_lifetime < 0n ? 0n : t.in_lifetime, t.decimals);
  const outT = (t) => toUnits(t.out_lifetime < 0n ? 0n : t.out_lifetime, t.decimals);
  return [...map.values()].map((t) => ({
    symbol: t.symbol, name: t.name, decimals: t.decimals,
    balance: dec0(t), in_lifetime: inT(t), out_lifetime: outT(t),
  }));
}

async function last5(address) {
  if (!EXPLORER_API_KEY) return [];
  const j = await explorerGet({
    module: "account", action: "txlist",
    address: address.toLowerCase(), startblock: 1, endblock: 99999999,
    page: 1, offset: 5, sort: "desc",
  });
  return (j.result || []).map((r) => r.hash);
}

async function withRetry(fn, times = 3, delayMs = 2000) {
  let lastErr;
  for (let i = 0; i < times; i++) {
    try { return await fn(); }
    catch (e) { lastErr = e; if (i < times - 1) await new Promise(r => setTimeout(r, delayMs)); }
  }
  throw lastErr;
}

const _flowCache = new Map(); // address -> {t, val}
const FLOW_TTL_MS = 60_000;

async function _assetTransfers(address, direction, fromBlock) {
  const params = {
    fromBlock: "0x" + fromBlock.toString(16),
    toBlock: "latest",
    contractAddresses: [USDC],
    category: ["erc20"],
    maxCount: "0x3e8",
  };
  if (direction === "in") params.toAddress = address;
  else params.fromAddress = address;
  const body = { jsonrpc: "2.0", id: 1, method: "alchemy_getAssetTransfers", params: [params] };
  const r = await fetch(LOGS_RPC_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const j = await r.json();
  if (j.error) throw new Error("alchemy: " + j.error.message);
  return (j.result && j.result.transfers) || [];
}

async function _flow24h_uncached(address) {
  const latest = await provider.getBlockNumber();
  const from = Math.max(1, latest - Number(BLOCKS_24H));
  const [inT, outT] = await Promise.all([
    _assetTransfers(address, "in", from),
    _assetTransfers(address, "out", from),
  ]);
  let inRaw = 0n, outRaw = 0n;
  for (const t of inT) inRaw += BigInt(Math.round(Number(t.value) * 1e6));
  for (const t of outT) outRaw += BigInt(Math.round(Number(t.value) * 1e6));
  return { usdc_in: toUnits(inRaw, USDC_DEC), usdc_out: toUnits(outRaw, USDC_DEC), net: toUnits(inRaw - outRaw, USDC_DEC) };
}

async function flow24h(address) {
  const key = address.toLowerCase();
  const hit = _flowCache.get(key);
  if (hit && Date.now() - hit.t < FLOW_TTL_MS) return hit.val;
  const val = await _flow24h_uncached(address);
  _flowCache.set(key, { t: Date.now(), val });
  return val;
}

async function handle(req, res, url) {
  const path = url.pathname;
  if (path === "/healthz") {
    res.writeHead(200, { "content-type": "application/json" });
    return res.end(JSON.stringify({ ok: true }));
  }
  if (path !== "/") {
    res.writeHead(404, { "content-type": "application/json" });
    return res.end(JSON.stringify({ error: "not found" }));
  }
  const key = req.headers["x-rapidapi-key"] || req.headers["x-api-key"] || "";
  if (LOCAL_API_KEY && req.headers["x-api-key"] && key !== LOCAL_API_KEY) {
    res.writeHead(401, { "content-type": "application/json" });
    return res.end(JSON.stringify({ error: "bad key" }));
  }
  const address = url.searchParams.get("address") || "";
  if (!/^0x[0-9a-fA-F]{40}$/.test(address)) {
    res.writeHead(400, { "content-type": "application/json" });
    return res.end(JSON.stringify({ error: "address must be 0x + 40 hex chars" }));
  }
  const addr = checksum(address);
  try {
    const [usdc_balance, tokens, last_5_txs, flow_24h] = await Promise.all([
      usdcBalanceOf(addr), tokenList(addr), last5(addr), flow24h(addr),
    ]);
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ address: addr, usdc_balance, tokens, last_5_txs, flow_24h }));
  } catch (e) {
    res.writeHead(502, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: String(e && e.message || e) }));
  }
}

const server = http.createServer((req, res) => handle(req, res, new URL(req.url, "http://x")));
server.listen(PORT, () => console.log(`base-wallet-api listening on :${PORT} (chain ${CHAIN_ID})`));
