// Probe mainnet.base.org eth_getLogs request-size limit — FAST version, one call per config.
// Tests 4 configs: topic-only / address+topic / from=USDC+topic / no-topic (raw window)
// at a few representative window sizes each. We already know 99-blocks fails for topic-only,
// so this run just confirms the shape and finds one working config we can chunk over.

const RPC = 'https://mainnet.base.org';
const USDC = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913'.toLowerCase();
const TRANSFER_TOPIC =
  '0xddf252ad1be2c89b60c1bbcd11ac6a29dcb2f6ef3132627ae18a407b0b81d316';

const sleep = ms => new Promise(r => setTimeout(r, ms));

async function rpc(method, params) {
  for (let i = 0; i < 5; i++) {
    let r, res;
    try {
      r = await fetch(RPC, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
      });
      if (r.status === 429) { await sleep(1500 * (i + 1)); continue; }
      res = await r.json().catch(() => null);
    } catch (e) {
      await sleep(500);
      continue;
    }
    if (!res || !('error' in res)) return res.result !== undefined ? res.result : null;
    if (res.error && res.error.code === -32011) return { __limit: true };
    await sleep(400);
  }
  return { __fatal: 'retries-exhausted' };
}

async function tryGetLogs(fromBlock, toBlock, topics) {
  const res = await rpc('eth_getLogs', [{ fromBlock, toBlock, address: USDC, topics }]);
  if (res && res.__limit) return 'LIMIT';
  if (Array.isArray(res)) return `logs=${res.length}`;
  if (res && res.__fatal) return 'FATAL:' + res.__fatal;
  return 'OTHER:' + JSON.stringify(res).slice(0, 80);
}

async function lastBlock() {
  const r = await rpc('eth_blockNumber', []);
  if (r === null || r === undefined) throw new Error('blocknumber failed');
  return parseInt(r, 16);
}

(async () => {
  const last = await lastBlock();
  console.log(`last block: ${last}\n`);
  const ADDR = '0x47a36CcD02bc4033ee39A590dEA3A818F650c778';

  const configs = [
    ['topic-only',      { topics: [TRANSFER_TOPIC] }],
    ['addr+topic',      { topics: [TRANSFER_TOPIC, null, [ADDR]] }],
    ['from=USDC+topic', { topics: [TRANSFER_TOPIC, [USDC], null] }],
    ['no-topic (raw)',  { topics: [] }],
  ];
  const windows = [10, 50, 200, 800];

  for (const [name, body] of configs) {
    console.log(`== ${name} ==`);
    for (const w of windows) {
      const res = await tryGetLogs(last - w, last, body.topics);
      console.log(`  win=${w}: ${res}`);
      await sleep(300);
    }
    console.log();
  }
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });
