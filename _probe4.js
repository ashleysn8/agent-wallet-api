// Test publicnode.com (max 50k block range) with the address+topic filter at various sizes.
const RPC = 'https://base-rpc.publicnode.com';
const USDC = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913'.toLowerCase();
const TRANSFER_TOPIC = '0xddf252ad1be2c89b60c1bbcd11ac6a29dcb2f6ef3132627ae18a407b0b81d316';

async function tryGetLogs(last, w) {
  try {
    const r = await fetch(RPC, { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({jsonrpc:'2.0',id:1,method:'eth_getLogs',params:[{fromBlock:'0x'+(last-w).toString(16),toBlock:'0x'+last.toString(16),address:USDC,topics:[TRANSFER_TOPIC]}]}) });
    const res = await r.json();
    if (res.error) return `ERROR ${JSON.stringify(res.error.code)}:${res.error.message?.slice(0,50)}`;
    return `logs=${res.result.length}`;
  } catch(e) { return 'EXC:'+e.message.slice(0,60); }
}

(async () => {
  const r = await fetch('https://mainnet.base.org', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({jsonrpc:'2.0',id:1,method:'eth_blockNumber',params:[]}) });
  const last = parseInt((await r.json()).result, 16);
  console.log(`last block: ${last} (publicnode.com)\n`);
  // 24h ≈ 86,000 blocks. publicnode max is 50k so we need ≤50k chunks.
  for (const w of [5000, 10000, 25000, 50000]) {
    const res = await tryGetLogs(last, w);
    console.log(`  win=${w}: ${res}`);
    await new Promise(r=>setTimeout(r,600));
  }
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });
