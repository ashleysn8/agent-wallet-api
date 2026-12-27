// Try alternative RPCs for eth_getLogs with a 24h window (~86,000 blocks).
const USDC = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913'.toLowerCase();
const TRANSFER_TOPIC = '0xddf252ad1be2c89b60c1bbcd11ac6a29dcb2f6ef3132627ae18a407b0b81d316';

async function tryRpc(rpcUrl, last, w) {
  try {
    const r = await fetch(rpcUrl, { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({jsonrpc:'2.0',id:1,method:'eth_getLogs',params:[{fromBlock:'0x'+(last-w).toString(16),toBlock:'0x'+last.toString(16),address:USDC,topics:[TRANSFER_TOPIC]}]}) });
    const res = await r.json();
    if (res.error) return `ERROR ${JSON.stringify(res.error.code)}:${res.error.message?.slice(0,40)}`;
    return `logs=${res.result.length}`;
  } catch(e) { return 'EXC:'+e.message.slice(0,50); }
}

(async () => {
  // get block number from mainnet.base.org (it works for simple calls)
  const r = await fetch('https://mainnet.base.org', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({jsonrpc:'2.0',id:1,method:'eth_blockNumber',params:[]}) });
  const last = parseInt((await r.json()).result, 16);
  console.log(`last block: ${last}\n`);
  const rpcs = [
    'https://base.drpc.org',
    'https://mainnet.base.org',
    'https://api.base.node.env/cdn',
    'https://base.llamarpc.com',
    'https://base-rpc.publicnode.com',
  ];
  for (const url of rpcs) {
    const res = await tryRpc(url, last, 86000); // ~24h window
    console.log(`${url}\n  win=86000: ${res}`);
    await new Promise(r=>setTimeout(r,400));
  }
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });
