// Minimal probe: addr+topic filter, small windows only. Fast + targeted.
const RPC = 'https://mainnet.base.org';
const USDC = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913'.toLowerCase();
const TRANSFER_TOPIC = '0xddf252ad1be2c89b60c1bbcd11ac6a29dcb2f6ef3132627ae18a407b0b81d316';

async function rpc(method, params) {
  const r = await fetch(RPC, { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({jsonrpc:'2.0',id:1,method,params}) });
  return r.json();
}

(async () => {
  const bn = (await rpc('eth_blockNumber', [])).result;
  const last = parseInt(bn, 16);
  console.log(`last block: ${last}\n`);
  // addr+topic double filter at various window sizes — this is what flow24h needs
  for (const w of [50, 200, 500, 1000]) {
    const res = await rpc('eth_getLogs', [{ fromBlock: '0x'+(last-w).toString(16), toBlock: '0x'+last.toString(16), address: USDC, topics: [TRANSFER_TOPIC] }]);
    if (res.error) console.log(`  win=${w}: ERROR ${JSON.stringify(res.error)}`);
    else console.log(`  win=${w}: logs=${res.result.length}`);
    await new Promise(r=>setTimeout(r,500));
  }
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });
