#!/usr/bin/env python3
"""Probe mainnet.base.org eth_getLogs request-limit: which filter x window combos pass."""
import json, time, urllib.request

RPC = 'https://mainnet.base.org'
USDC = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913'.lower()
TRANSFER_TOPIC = '0xddf252ad1be2c89b60c1bbcd11ac6a29dcb2f6ef3132627ae18a407b0b81d316'

def rpc(method, params):
    body = json.dumps({"jsonrpc":"2.0","id":1,"method":method,"params":params}).encode()
    for i in range(5):
        try:
            req = urllib.request.Request(RPC, data=body, headers={"Content-Type":"application/json"})
            with urllib.request.urlopen(req, timeout=30) as r:
                res = json.loads(r.read().decode())
            if 'error' in res:
                code = res['error'].get('code')
                if code == -32011:
                    return ('LIMIT', None)
                time.sleep(0.4); continue
            return (res.get('result'), None)
        except urllib.error.HTTPError as e:
            if e.code == 429:
                time.sleep(1.5*(i+1)); continue
            time.sleep(0.4)
    return (None, 'retries-exhausted')

def last_block():
    res, err = rpc('eth_blockNumber', [])
    if err or res is None: raise SystemExit(f'blocknumber failed {err}')
    return int(res, 16)

def tryGetLogs(last, w, topics):
    params = [{ 'fromBlock': hex(last-w), 'toBlock': hex(last), 'address': USDC, 'topics': topics }]
    res, err = rpc('eth_getLogs', params)
    if err == 'LIMIT' or (isinstance(res, tuple) and res[0]=='LIMIT'): return 'LIMIT'
    if isinstance(res, tuple):
        res, err = res[0], res[1]
    if err: return f'FATAL:{err}'
    if isinstance(res, list): return f'logs={len(res)}'
    return f'OTHER:{str(res)[:80]}'

def main():
    last = last_block()
    print(f'last block: {last}\n')
    ADDR = '0x47a36ccd02bc4033ee39a590dea3a818f650c778'

    configs = [
        ('topic-only',      [TRANSFER_TOPIC]),
        ('addr+topic',      [TRANSFER_TOPIC, None, [ADDR]]),
        ('from=USDC+topic', [TRANSFER_TOPIC, [USDC], None]),
        ('no-topic (raw)',  []),
    ]
    windows = [10, 50, 200, 800]

    for name, topics in configs:
        print(f'== {name} ==')
        for w in windows:
            r = tryGetLogs(last, w, topics)
            print(f'  win={w}: {r}')
            time.sleep(0.3)
        print()

if __name__ == '__main__':
    main()
