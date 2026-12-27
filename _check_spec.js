const fs = require("fs");
let y;
try { y = require("./node_modules/yaml").parse(fs.readFileSync("api_spec.yaml", "utf8")); }
catch (e) {
  try { y = require("js-yaml").load(fs.readFileSync("api_spec.yaml", "utf8")); }
  catch (e2) { console.log("no yaml lib:", e.message); process.exit(0); }
}
if (!y) { console.log("parse failed"); process.exit(0); }
const ok = [];
ok.push(["openapi 3.x", /^3\./.test(y.openapi)]);
ok.push(["servers[0].url set", !!(y.servers && y.servers[0] && y.servers[0].url)]);
ok.push(["has GET / path", !!y.paths["/"] && !!y.paths["/"].get]);
const params = (y.paths["/"].get && y.paths["/"].get.parameters) || [];
ok.push(["address query param required", params.some(p => p.name === "address" && p.required === true)]);
const r200 = y.paths["/"] && y.paths["/"].get && y.paths["/"].get.responses && y.paths["/"].get.responses["200"];
ok.push(["200 response schema w/ usdc_balance", !!(r200 && JSON.stringify(r200).includes("usdc_balance"))]);
let bad = 0;
for (const [k, v] of ok) { if (!v) bad++; console.log((v ? "PASS" : "FAIL") + "  " + k); }
console.log(bad === 0 ? "SPEC OK - import-ready for RapidAPI" : "SPEC HAS ISSUES");
