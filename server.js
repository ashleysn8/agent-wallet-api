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
const CHAIN_ID = 8453; // Base
const LOCAL_API_KEY = process.env.LOCAL_API_KEY || "";
const PORT = parseInt(process.env.PORT || "8080", 10);

const USDC = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913"; // USDC on Base (verified: name()=USDC, symbol()=USDC, code present)
const USDC_DEC = 6n;
const ZERO_ADDR = "0x00000000000000000000000000000000";
const BALANCEOF_SELECTOR = ethers.id("balanceOf(address)").slice(0, 10);
// Base blocks ~2s. 24h ≈ 7200 blocks. Give a bit of margin.
const BLOCKS_24H = 7500n;
const FLOW_TTL_MS = parseInt(process.env.FLOW_TTL_MS || "30000", 10);

const provider = new ethers.JsonRpcProvider(RPC_URL, CHAIN_ID);
const logsProvider = new ethers.JsonRpcProvider(LOGS_RPC_URL, CHAIN_ID);
const iface = new ethers.Interface([
  "event Transfer(address indexed from, address indexed to, uint256 value)",
  "function balanceOf(address) view returns (uint256)",
]);
const TRANSFER_TOPIC = iface.getEvent("Transfer").topicHash;

function toUnits(raw, dec) {
  raw = BigInt(raw);
  dec = Number(dec);
  const d = 10n ** BigInt(dec);
  const q = raw / d;
  const r = raw % d;
  if (r === 0n) return q.toString();
  const fr = r.toString().padStart(Number(dec), "0").replace(/0+$/, "");
  return `${q.toString()}.${fr}`;
}

function checksum(address) {
  // Accept any casing. ethers accepts all-lowercase addresses natively, so on a
  // checksum failure (wrong/missing EIP-55 casing in the caller's input) we fall
  // back to lowercase rather than propagating an INVALID_ARGUMENT -> HTTP 502.
  try {
    return ethers.getAddress(address);
  } catch {
    return address.toLowerCase();
  }
}

async function usdcBalanceOf(address) {
  const data = iface.encodeFunctionData("balanceOf", [address]);
  const v = await provider.call({ to: USDC, data });
  return toUnits(BigInt(v), USDC_DEC);
}

// ERC20 Transfer logs for a single contract, in or out of `address`.
// Uses eth_getLogs on logsProvider (publicnode) — no Alchemy dependency.
async function _logsFor(address, direction, contract, fromBlock, toBlock) {
  const latest = await logsProvider.getBlockNumber();
  let to = toBlock ?? latest;
  const MAX_RANGE = 50000;
  if (to - fromBlock > MAX_RANGE) fromBlock = to - MAX_RANGE;
  const padded = ethers.zeroPadValue(address.toLowerCase(), 32);
  const filter = {
    address: contract,
    fromBlock: fromBlock,
    toBlock: to,
    topics: [
      TRANSFER_TOPIC,
      direction === "in" ? null : padded,
      direction === "in" ? padded : null,
    ],
  };
  const logs = await logsProvider.getLogs(filter);
  return logs.map((l) => {
    const parsed = iface.parseLog(l);
    return {
      hash: l.transactionHash,
      blockNum: l.blockNumber,
      from: parsed.args.from,
      to: parsed.args.to,
      value: parsed.args.value,
      contract: contract,
      logIndex: l.index,
    };
  });
}

async function _assetTransfers(address, direction, fromBlock, toBlock) {
  const logs = await _logsFor(address, direction, USDC, fromBlock, toBlock);
  return logs.map((l) => ({ value: l.value, hash: l.hash }));
}

async function _flow24h_uncached(address) {
  const latest = await provider.getBlockNumber();
  const from = Math.max(1, latest - Number(BLOCKS_24H));
  const [inT, outT] = await Promise.all([
    _assetTransfers(address, "in", from),
    _assetTransfers(address, "out", from),
  ]);
  let inRaw = 0n, outRaw = 0n;
  for (const t of inT) inRaw += BigInt(t.value);
  for (const t of outT) outRaw += BigInt(t.value);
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

async function _transfers(address, { direction, contract, fromBlock, maxCount = "0x3e8" } = {}) {
  // Recent-window scan of Transfer logs for one contract (or USDC if none given).
  // A from-genesis scan is an archive query: public RPCs refuse it.
  const c = contract || USDC;
  if (fromBlock == null) {
    const latest = await provider.getBlockNumber();
    fromBlock = Math.max(1, latest - Number(process.env.SCAN_BLOCKS || 50000));
  }
  const logs = await _logsFor(address, direction, c, fromBlock, undefined);
  logs.sort((a, b) => b.blockNum - a.blockNum);
  const n = parseInt(maxCount, 16) || 1000;
  return logs.slice(0, n);
}

async function _allTransfers(address, opts = {}) {
  const [i, o] = await Promise.all([
    _transfers(address, { ...opts, direction: "in" }),
    _transfers(address, { ...opts, direction: "out" }),
  ]);
  const seen = new Set(), all = [];
  for (const t of [...i, ...o]) {
    const k = t.hash + ":" + t.logIndex;
    if (seen.has(k)) continue;
    seen.add(k);
    all.push(t);
  }
  all.sort((a, b) => b.blockNum - a.blockNum);
  return all;
}

async function last5(address) {
  const a = address.toLowerCase();
  const all = await _allTransfers(address);
  return all.slice(0, 5).map((t) => ({
    hash: t.hash,
    from: t.from,
    to: t.to,
    value: toUnits(t.value, USDC_DEC),
    asset: "USDC",
    block: t.blockNum,
    direction: (t.to || "").toLowerCase() === a ? "in" : "out",
  }));
}

async function tokenList(address) {
  const a = address.toLowerCase();
  const all = await _allTransfers(address);
  const m = new Map();
  for (const t of all) {
    const addr = (t.contract || "").toLowerCase();
    if (!addr) continue;
    if (!m.has(addr)) m.set(addr, { symbol: "USDC", decimals: 6, balance: 0n, in: 0n, out: 0n });
    const k = m.get(addr), raw = BigInt(t.value);
    k.balance = BigInt(k.balance || 0);
    k.in = BigInt(k.in || 0);
    k.out = BigInt(k.out || 0);
    if ((t.to || "").toLowerCase() === a) { k.balance += raw; k.in += raw; }
    if ((t.from || "").toLowerCase() === a) { k.balance -= raw; k.out += raw; }
  }
  const out = [];
  for (const k of m.values()) out.push({
    symbol: k.symbol,
    decimals: k.decimals,
    balance: toUnits(k.balance < 0n ? 0n : k.balance, k.decimals),
    in_lifetime: toUnits(k.in, k.decimals),
    out_lifetime: toUnits(k.out, k.decimals),
  });
  return out;
}

const _flowCache = new Map();


// ---- x402 payment gate (Base USDC) ----
const PAY_TO = "0xFd8C08a5080894Be8d044704984F10AB4169A371";
const X402_PRICE_USDC = "0.01";

function x402Challenge(res) {
  const body = JSON.stringify({
    x402Version: 1,
    accepts: [{
      scheme: "exact",
      network: "base",
      maxAmountRequired: String(Math.round(parseFloat(X402_PRICE_USDC) * 1e6)),
      resource: "https://site--agent-wallet-api--75zyv7dd6yjb.code.run/paid",
      description: "Base wallet portfolio query (USDC balance, tokens, last 5 txs, 24h flow)",
      mimeType: "application/json",
      payTo: PAY_TO,
      maxTimeoutSeconds: 60,
      asset: USDC,
      extra: { name: "USD Coin", version: "2" }
    }],
    error: "X-PAYMENT header is required"
  });
  res.writeHead(402, { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(body) });
  res.end(body);
}

function hasPayment(req) { return Boolean(req.headers["x-payment"]); }

// ---- x402 verification + settlement via facilitator ----
const FACILITATOR = process.env.X402_FACILITATOR || "https://facilitator.fluxapay.xyz";
const X402_RESOURCE = "https://site--agent-wallet-api--75zyv7dd6yjb.code.run/paid";

async function facilitator(path, payload) {
  const r = await fetch(FACILITATOR + path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const text = await r.text();
  let j = null;
  try { j = JSON.parse(text); } catch (e) {}
  return { ok: r.ok, status: r.status, json: j, text };
}

// Decode the X-PAYMENT header (base64 JSON) into the x402 payment object.
function decodePayment(req) {
  try {
    const raw = Buffer.from(req.headers["x-payment"], "base64").toString("utf8");
    return JSON.parse(raw);
  } catch (e) { return null; }
}

// Returns {ok:true, response} after verify+settle, or {ok:false} to 402.
async function verifyAndSettle(req, url) {
  const payment = decodePayment(req);
  if (!payment) return { ok: false };
  const verify = await facilitator("/verify", {
    x402Version: 1,
    payment,
    paymentRequirements: {
      scheme: "exact",
      network: "base",
      maxAmountRequired: String(Math.round(parseFloat(X402_PRICE_USDC) * 1e6)),
      resource: X402_RESOURCE,
      description: "Base wallet portfolio query",
      mimeType: "application/json",
      payTo: PAY_TO,
      maxTimeoutSeconds: 60,
      asset: USDC,
      extra: { name: "USD Coin", version: "2" },
    },
  });
  if (!verify.ok || !verify.json || verify.json.isValid !== true) return { ok: false };
  const settle = await facilitator("/settle", {
    x402Version: 1,
    payment,
    paymentRequirements: verify.json.paymentRequirements || undefined,
  });
  if (!settle.ok || !settle.json || settle.json.success !== true) return { ok: false };
  return { ok: true, response: settle.json };
}

async function handle(req, res, url) {
  if (url.pathname === "/paid") {
    if (!hasPayment(req)) return x402Challenge(res);
    const v = await verifyAndSettle(req, url);
    if (!v.ok) return x402Challenge(res);
    res.setHeader("X-PAYMENT-RESPONSE", Buffer.from(JSON.stringify(v.response)).toString("base64"));
  }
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
    console.error("STACK:", e && e.stack);
    res.writeHead(502, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: String(e && e.message || e) }));
  }
}

const server = http.createServer((req, res) => handle(req, res, new URL(req.url, "http://x")));
server.listen(PORT, () => console.log(`base-wallet-api listening on :${PORT} (chain ${CHAIN_ID})`));
