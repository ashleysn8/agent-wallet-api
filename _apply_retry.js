const fs = require("fs");
const p = "server.js";
let s = fs.readFileSync(p, "utf8");
const bak = fs.readFileSync("server.js.bak", "utf8") || s;

// 1) Insert withRetry helper right before the flow24h function definition.
const anchor = "async function flow24h(address) {";
if (!s.includes("async function withRetry(")) {
  const helper =
    "async function withRetry(fn, times = 3, delayMs = 2000) {\n" +
    "  let lastErr;\n" +
    "  for (let i = 0; i < times; i++) {\n" +
    "    try { return await fn(); }\n" +
    "    catch (e) { lastErr = e; if (i < times - 1) await new Promise(r => setTimeout(r, delayMs)); }\n" +
    "  }\n" +
    "  throw lastErr;\n" +
    "}\n\n";
  if (!s.includes(anchor)) throw new Error("anchor flow24h not found");
  s = s.replace(anchor, helper + anchor);
}

// 2) Wrap the getLogs call inside flow24h in withRetry (idempotent).
const oldCall =
  "  const logs = await provider.getLogs({\n" +
  "    address: USDC,\n" +
  "    topics: [TRANSFER_TOPIC, null, address.toLowerCase()],\n" +
  "    fromBlock: from, toBlock: latest,\n" +
  "  });";
const newCall =
  "  const logs = await withRetry(() => provider.getLogs({\n" +
  "    address: USDC,\n" +
  "    topics: [TRANSFER_TOPIC, null, address.toLowerCase()],\n" +
  "    fromBlock: from, toBlock: latest,\n" +
  "  }), 3, 2000);";

if (s.includes(oldCall) && !s.includes(newCall)) {
  s = s.replace(oldCall, newCall);
}
fs.writeFileSync(p, s);
console.log("wrote", p);
console.log("hasWithRetry:", s.includes("async function withRetry("));
console.log("wrappedCall:", s.includes("await withRetry(() => provider.getLogs"));
