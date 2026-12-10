import { BadRequestException, Controller, Get, Injectable, Logger, Module, NotFoundException, Param } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AbiCoder, formatEther, formatUnits } from 'ethers';

export interface HistoryTx {
  hash: string;
  direction: 'in' | 'out';
  amount: string;
  counterparty: string;
  timestamp: number;
  status: 'confirmed' | 'failed';
}

/** App chain id -> EVM chain id (for Etherscan V2). */
const EVM_CHAIN_ID: Record<string, number> = {
  ethereum: 1, polygon: 137, bnb: 56, avalanche: 43114, arbitrum: 42161, optimism: 10, base: 8453,
  sepolia: 11155111, amoy: 80002, 'bnb-testnet': 97, fuji: 43113,
};

/** Keyless Etherscan-compatible explorers (Blockscout). */
const BLOCKSCOUT: Record<string, string> = {
  ethereum: 'eth.blockscout.com',
  sepolia: 'eth-sepolia.blockscout.com',
  polygon: 'polygon.blockscout.com',
  arbitrum: 'arbitrum.blockscout.com',
  optimism: 'optimism.blockscout.com',
  base: 'base.blockscout.com',
};

/** One ERC-20 transfer to or from the wallet. */
export interface TokenTx {
  hash: string;
  direction: 'in' | 'out';
  amount: string;
  symbol: string;
  contract: string;
  counterparty: string;
  timestamp: number;
}

interface EtherscanTokenTx { hash: string; from: string; to: string; value: string; timeStamp: string; tokenSymbol: string; tokenDecimal: string; contractAddress: string }

/** BNB Testnet tokens the app knows (BUSD, USDT, USDC, CAKE, WBNB), same as the swap's list. */
const TESTNET_TOKENS = ['0x78867BbEeF44f2326bF8DDd1941a4439382EF2A7', '0x7ef95a0FEE0Dd31b22626fA2e10Ee6A223F8a684', '0x64544969ed7EBf5f083679233325356EbE738930', '0xFa60D973F7642B748046464e165A65B7323b0DEE', '0xae13d989daC2f0dEbFf460aC112a837C89BAa7cd'];

/** keccak256("Transfer(address,address,uint256)") */
const TRANSFER_TOPIC = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';

/** NodeReal subdomains for BNB networks (free key at nodereal.io). */
const NODEREAL: Record<string, string> = { bnb: 'bsc-mainnet' }; // its testnet has no history method

/**
 * Free BNB Testnet nodes each refuse something: publicnode rate-limits batches (HTTP 429),
 * bnbchain.org refuses eth_getLogs. So blocks and logs are read from different nodes.
 */
const PUBLICNODE_TESTNET = 'https://bsc-testnet-rpc.publicnode.com';
const BATCH_NODES = ['https://bsc-testnet.bnbchain.org', 'https://data-seed-prebsc-1-s1.bnbchain.org:8545'];

/**
 * Reads blocks straight from a node and keeps native transfers to/from watched addresses.
 * Used where no history API exists (BNB Testnet). An address is watched from its first request:
 * the scan then covers the last BACKFILL blocks (a few hours) and follows new blocks every 10 s.
 */
class BlockScanner {
  private static readonly BACKFILL = 12_000;
  private static readonly BATCH = 25;
  private readonly log = new Logger('BlockScanner');
  private readonly txs = new Map<string, HistoryTx[]>();
  private next = 0;
  private oldest = 0;
  private running = false;
  private timer?: NodeJS.Timeout;

  private readonly logNodes: string[];
  private readonly blockNodes: string[];

  /** `rpc` (the configured node) is tried first, then the free nodes suited to each job. */
  constructor(rpc: string) {
    this.logNodes = [...new Set([rpc, PUBLICNODE_TESTNET])];
    this.blockNodes = [...new Set([rpc, ...BATCH_NODES])].filter((u) => u !== PUBLICNODE_TESTNET);
  }

  async history(address: string): Promise<HistoryTx[]> {
    if (!/^0x[0-9a-fA-F]{40}$/.test(address)) throw new BadRequestException('Invalid address');
    const me = address.toLowerCase();
    if (!this.txs.has(me)) {
      // New address: rescan the backfill window for it (other addresses already have it).
      const head = await this.head(); // before registering, so a failure here is retried next time
      if (this.txs.has(me)) return []; // a parallel request already started the scan
      this.txs.set(me, []);
      void this.scan(Math.max(0, head - BlockScanner.BACKFILL), head, new Set([me]));
      if (!this.timer) {
        this.next = head + 1;
        this.oldest = head - BlockScanner.BACKFILL;
        this.timer = setInterval(() => void this.follow(), 10_000);
      }
    }
    return [...(this.txs.get(me) ?? [])].sort((a, b) => b.timestamp - a.timestamp).slice(0, 25);
  }

  private readonly meta = new Map<string, { symbol: string; decimals: number }>();
  private readonly blockTime = new Map<number, number>();

  /** ERC-20 Transfer events to/from `address` in the last BACKFILL blocks (read with eth_getLogs). */
  async tokens(address: string): Promise<TokenTx[]> {
    if (!/^0x[0-9a-fA-F]{40}$/.test(address)) throw new BadRequestException('Invalid address');
    const me = address.toLowerCase();
    const topicAddr = '0x' + me.slice(2).padStart(64, '0');
    const head = await this.head();
    const logs: any[] = [];
    const STEP = 3_000;
    for (let to = head; to > head - BlockScanner.BACKFILL; to -= STEP) {
      const from = Math.max(0, to - STEP + 1);
      // Public BNB Testnet nodes only search logs for named contracts: the app's testnet tokens.
      const range = { fromBlock: '0x' + from.toString(16), toBlock: '0x' + to.toString(16), address: TESTNET_TOKENS };
      const [outLogs, inLogs] = await Promise.all([
        this.call({ jsonrpc: '2.0', id: 1, method: 'eth_getLogs', params: [{ ...range, topics: [TRANSFER_TOPIC, topicAddr] }] }),
        this.call({ jsonrpc: '2.0', id: 2, method: 'eth_getLogs', params: [{ ...range, topics: [TRANSFER_TOPIC, null, topicAddr] }] }),
      ]);
      for (const r of [outLogs, inLogs]) {
        if (r.error) throw new Error(r.error.message);
        logs.push(...(r.result ?? []));
      }
    }
    const out: TokenTx[] = [];
    const seen = new Set<string>();
    for (const l of logs) {
      if (l.topics?.length !== 3 || !l.data || l.data === '0x') continue; // ERC-721 has 4 topics
      const id = `${l.transactionHash}:${l.logIndex}`;
      if (seen.has(id)) continue;
      seen.add(id);
      const from = '0x' + l.topics[1].slice(26), to = '0x' + l.topics[2].slice(26);
      const m = await this.tokenMeta(l.address);
      const isOut = from.toLowerCase() === me;
      out.push({
        hash: l.transactionHash, direction: isOut ? 'out' : 'in', amount: formatUnits(BigInt(l.data), m.decimals),
        symbol: m.symbol, contract: l.address, counterparty: isOut ? to : from, timestamp: await this.timeOf(Number(l.blockNumber)),
      });
    }
    return out.sort((a, b) => b.timestamp - a.timestamp).slice(0, 50);
  }

  private async tokenMeta(contract: string) {
    const key = contract.toLowerCase();
    const hit = this.meta.get(key);
    if (hit) return hit;
    const [sym, dec] = await this.call([ // batch: needs a node that allows them
      { jsonrpc: '2.0', id: 0, method: 'eth_call', params: [{ to: contract, data: '0x95d89b41' }, 'latest'] }, // symbol()
      { jsonrpc: '2.0', id: 1, method: 'eth_call', params: [{ to: contract, data: '0x313ce567' }, 'latest'] }, // decimals()
    ], this.blockNodes).then((r: any[]) => [...r].sort((a, b) => a.id - b.id));
    let symbol = '?';
    try { symbol = AbiCoder.defaultAbiCoder().decode(['string'], sym.result)[0]; } catch { /* non-standard token */ }
    const m = { symbol, decimals: dec?.result && dec.result !== '0x' ? Number(BigInt(dec.result)) : 18 };
    this.meta.set(key, m);
    return m;
  }

  private async timeOf(block: number) {
    const hit = this.blockTime.get(block);
    if (hit) return hit;
    const r = await this.call({ jsonrpc: '2.0', id: 1, method: 'eth_getBlockByNumber', params: ['0x' + block.toString(16), false] }, this.blockNodes);
    const t = Number(r.result?.timestamp ?? 0) * 1000;
    this.blockTime.set(block, t);
    return t;
  }

  /** Sends to each node in turn (two rounds) until one answers without an error. */
  private async call(body: unknown, nodes = this.logNodes): Promise<any> {
    let last: unknown;
    for (let i = 0; i < nodes.length * 2; i++) {
      if (i >= nodes.length) await new Promise((r) => setTimeout(r, 1000));
      const url = nodes[i % nodes.length];
      try {
        const res = await fetch(url, {
          method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(15_000),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json: any = await res.json();
        // A batch must come back whole; single eth_call errors inside one are left to the caller.
        if (Array.isArray(body) !== Array.isArray(json)) throw new Error(json?.error?.message ?? 'unexpected RPC reply');
        if (json.error) throw new Error(json.error.message);
        return json;
      } catch (e: any) {
        last = new Error(`${new URL(url).host}: ${e?.message ?? e}`);
      }
    }
    throw last;
  }

  private async head() {
    const r = await this.call({ jsonrpc: '2.0', id: 1, method: 'eth_blockNumber', params: [] }, this.blockNodes);
    return Number(r.result);
  }

  /** New blocks since the last pass, for every watched address. */
  private async follow() {
    if (this.running) return;
    this.running = true;
    try {
      const head = await this.head();
      if (head >= this.next) {
        await this.scan(this.next, head, new Set(this.txs.keys()));
        this.next = head + 1;
      }
    } catch (e: any) {
      this.log.warn(`follow: ${e?.message ?? e}`);
    } finally {
      this.running = false;
    }
  }

  private async scan(from: number, to: number, watch: Set<string>) {
    for (let start = to; start >= from; start -= BlockScanner.BATCH) {
      const nums: number[] = [];
      for (let n = start; n > start - BlockScanner.BATCH && n >= from; n--) nums.push(n);
      try {
        const batch = nums.map((n, i) => ({ jsonrpc: '2.0', id: i, method: 'eth_getBlockByNumber', params: ['0x' + n.toString(16), true] }));
        const res: any[] = await this.call(batch, this.blockNodes);
        for (const r of Array.isArray(res) ? res : []) {
          const b = r?.result;
          if (!b) continue;
          for (const t of b.transactions ?? []) this.keep(t, Number(b.timestamp) * 1000, watch);
        }
      } catch (e: any) {
        this.log.warn(`blocks ${start}: ${e?.message ?? e}`);
        await new Promise((r) => setTimeout(r, 1000));
      }
    }
  }

  private keep(t: any, timestamp: number, watch: Set<string>) {
    if (!t?.value || BigInt(t.value) === 0n) return;
    const from = String(t.from ?? '').toLowerCase();
    const to = String(t.to ?? '').toLowerCase();
    for (const me of [from, to]) {
      if (!watch.has(me)) continue;
      const list = this.txs.get(me)!;
      if (list.some((x) => x.hash === t.hash)) continue;
      const out = me === from;
      list.push({ hash: t.hash, direction: out ? 'out' : 'in', amount: formatEther(BigInt(t.value)), counterparty: out ? t.to : t.from, timestamp, status: 'confirmed' });
    }
  }
}

interface EtherscanTx { hash: string; from: string; to: string; value: string; timeStamp: string; isError: string }

/** Transaction history with API keys kept server-side; cached 30s per address. */
@Injectable()
class HistoryService {
  private readonly log = new Logger('HistoryService');
  private readonly cache = new Map<string, { at: number; data: HistoryTx[] }>();

  private readonly scanner: BlockScanner;
  private readonly tokenCache = new Map<string, { at: number; data: TokenTx[] }>();

  constructor(private readonly config: ConfigService) {
    this.scanner = new BlockScanner(config.get<string>('rpc.bnb-testnet') ?? PUBLICNODE_TESTNET);
  }

  async get(chain: string, address: string): Promise<HistoryTx[]> {
    const key = `${chain}:${address.toLowerCase()}`;
    const hit = this.cache.get(key);
    if (hit && Date.now() - hit.at < 30_000) return hit.data;

    const data = chain === 'bitcoin' ? await this.bitcoin(address) : await this.evm(chain, address);
    this.cache.set(key, { at: Date.now(), data });
    return data;
  }

  /** ERC-20 transfers: Etherscan (key) or Blockscout; BNB Testnet reads Transfer logs from the chain. */
  async tokens(chain: string, address: string): Promise<TokenTx[]> {
    const chainId = EVM_CHAIN_ID[chain];
    if (!chainId) throw new NotFoundException(`No token history for ${chain}`);
    if (!/^0x[0-9a-fA-F]{40}$/.test(address)) throw new BadRequestException('Invalid address');
    const key = `tokens:${chain}:${address.toLowerCase()}`;
    const hit = this.tokenCache.get(key);
    if (hit && Date.now() - hit.at < 30_000) return hit.data;

    let data: TokenTx[] | null = null;
    if (chain === 'bnb-testnet') data = await this.scanner.tokens(address);
    else {
      const query = `module=account&action=tokentx&address=${address}&page=1&offset=50&sort=desc`;
      const etherscanKey = this.config.get<string>('apiKeys.etherscan');
      const urls: string[] = [];
      if (etherscanKey) urls.push(`https://api.etherscan.io/v2/api?chainid=${chainId}&${query}&apikey=${etherscanKey}`);
      if (BLOCKSCOUT[chain]) urls.push(`https://${BLOCKSCOUT[chain]}/api?${query}`);
      for (const url of urls) {
        try {
          const res = await fetch(url);
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const json: { message: string; result: EtherscanTokenTx[] | string | null } = await res.json();
          if (Array.isArray(json.result)) { data = this.mapTokens(json.result, address); break; }
          if (/no (token )?transfers? found|no transactions found/i.test(json.message)) { data = []; break; }
          throw new Error(String(json.result ?? json.message));
        } catch (e: any) {
          this.log.warn(`tokens ${chain} via ${new URL(url).host}: ${e?.message ?? e}`);
        }
      }
    }
    if (!data) throw new NotFoundException(`No token history source for ${chain}`);
    this.tokenCache.set(key, { at: Date.now(), data });
    return data;
  }

  private mapTokens(list: EtherscanTokenTx[], address: string): TokenTx[] {
    const me = address.toLowerCase();
    return list.filter((t) => !/^0xf{39}e$/i.test(t.contractAddress)).map((t) => {
      const out = t.from.toLowerCase() === me;
      return {
        hash: t.hash, direction: out ? 'out' : 'in', amount: formatUnits(BigInt(t.value || '0'), Number(t.tokenDecimal || 18)),
        symbol: t.tokenSymbol || '?', contract: t.contractAddress, counterparty: out ? t.to : t.from, timestamp: Number(t.timeStamp) * 1000,
      };
    });
  }

  private async evm(chain: string, address: string): Promise<HistoryTx[]> {
    const chainId = EVM_CHAIN_ID[chain];
    if (!chainId) throw new NotFoundException(`No history source for ${chain}`);
    if (!/^0x[0-9a-fA-F]{40}$/.test(address)) throw new BadRequestException('Invalid address');

    const query = `module=account&action=txlist&address=${address}&page=1&offset=25&sort=desc`;
    const etherscanKey = this.config.get<string>('apiKeys.etherscan');
    const urls: string[] = [];
    if (etherscanKey) urls.push(`https://api.etherscan.io/v2/api?chainid=${chainId}&${query}&apikey=${etherscanKey}`);
    if (BLOCKSCOUT[chain]) urls.push(`https://${BLOCKSCOUT[chain]}/api?${query}`);

    for (const url of urls) {
      try {
        const res = await fetch(url);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json: { message: string; result: EtherscanTx[] | string | null } = await res.json();
        if (Array.isArray(json.result)) return this.mapEvm(json.result, address);
        if (/no transactions found/i.test(json.message)) return [];
        throw new Error(String(json.result ?? json.message));
      } catch (e: any) {
        this.log.warn(`history ${chain} via ${new URL(url).host}: ${e?.message ?? e}`);
      }
    }
    // BNB networks: Etherscan's free plan excludes them; NodeReal (BNB Chain's node provider) has a free key.
    const nodereal = this.config.get<string>('apiKeys.nodereal');
    if (NODEREAL[chain] && nodereal) {
      try { return await this.nodereal(`https://${NODEREAL[chain]}.nodereal.io/v1/${nodereal}`, address); }
      catch (e: any) { this.log.warn(`history ${chain} via nodereal: ${e?.message ?? e}`); }
    }
    // BNB Testnet: no free history API exists, so read recent blocks ourselves.
    if (chain === 'bnb-testnet') return this.scanner.history(address);

    const hint = NODEREAL[chain] && !nodereal ? ' (set NODEREAL_API_KEY in backend/.env)' : etherscanKey ? '' : ' (set ETHERSCAN_API_KEY in backend/.env)';
    throw new NotFoundException(`No history source for ${chain}${hint}`);
  }

  /** NodeReal enhanced API: incoming + outgoing native transfers, newest first. */
  private async nodereal(rpc: string, address: string): Promise<HistoryTx[]> {
    const call = async (addressType: 'from' | 'to') => {
      const res = await fetch(rpc, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'nr_getTransactionByAddress', params: [{
          category: ['external'], addressType, address, order: 'desc', excludeZeroValue: true, maxCount: '0x19',
        }] }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json: any = await res.json();
      if (json.error) throw new Error(json.error.message ?? 'RPC error');
      return (json.result?.transfers ?? []) as any[];
    };
    const [out, inc] = await Promise.all([call('from'), call('to')]);
    const me = address.toLowerCase();
    const seen = new Set<string>();
    return [...out, ...inc]
      .filter((t) => t.hash && !seen.has(t.hash) && seen.add(t.hash))
      .map((t): HistoryTx => {
        const isOut = String(t.from).toLowerCase() === me;
        return {
          hash: t.hash,
          direction: isOut ? 'out' : 'in',
          amount: formatEther(BigInt(t.value ?? 0)),
          counterparty: isOut ? t.to : t.from,
          timestamp: Number(t.blockTimeStamp ?? 0) * 1000,
          status: t.receiptsStatus === 0 || t.receiptsStatus === '0x0' ? 'failed' : 'confirmed',
        };
      })
      .sort((a, b) => b.timestamp - a.timestamp)
      .slice(0, 25);
  }

  private mapEvm(list: EtherscanTx[], address: string): HistoryTx[] {
    const me = address.toLowerCase();
    return list.filter((t) => t.value !== '0').map((t) => {
      const out = t.from.toLowerCase() === me;
      return {
        hash: t.hash,
        direction: out ? 'out' : 'in',
        amount: formatEther(t.value),
        counterparty: out ? t.to : t.from,
        timestamp: Number(t.timeStamp) * 1000,
        status: t.isError === '1' ? 'failed' : 'confirmed',
      };
    });
  }

  /** Bitcoin mainnet via blockchain.com (BLOCKCHAIN_COM_API_KEY). */
  private async bitcoin(address: string): Promise<HistoryTx[]> {
    const key = this.config.get<string>('apiKeys.blockchainCom');
    const url = `https://blockchain.info/rawaddr/${encodeURIComponent(address)}?limit=25${key ? `&api_code=${key}` : ''}`;
    const res = await fetch(url);
    if (!res.ok) throw new NotFoundException(`blockchain.com HTTP ${res.status}`);
    const json: any = await res.json();
    return (json.txs ?? []).map((t: any): HistoryTx => {
      // Net effect on this address: outputs to it minus inputs from it (satoshis).
      const received = (t.out ?? []).filter((o: any) => o.addr === address).reduce((s: number, o: any) => s + o.value, 0);
      const spent = (t.inputs ?? []).filter((i: any) => i.prev_out?.addr === address).reduce((s: number, i: any) => s + i.prev_out.value, 0);
      const net = received - spent;
      const other = net >= 0
        ? t.inputs?.[0]?.prev_out?.addr
        : t.out?.find((o: any) => o.addr && o.addr !== address)?.addr;
      return {
        hash: t.hash,
        direction: net >= 0 ? 'in' : 'out',
        amount: (Math.abs(net) / 1e8).toString(),
        counterparty: other ?? '',
        timestamp: (t.time ?? 0) * 1000,
        status: 'confirmed',
      };
    });
  }
}

/** GET /api/history/:chain/:address — public on-chain data, no auth. */
@Controller('history')
class HistoryController {
  constructor(private readonly history: HistoryService) {}

  /** GET /api/history/:chain/:address/tokens: ERC-20 transfers. */
  @Get(':chain/:address/tokens')
  tokens(@Param('chain') chain: string, @Param('address') address: string) {
    return this.history.tokens(chain, address);
  }

  @Get(':chain/:address')
  get(@Param('chain') chain: string, @Param('address') address: string) {
    return this.history.get(chain, address);
  }
}

@Module({ controllers: [HistoryController], providers: [HistoryService] })
export class HistoryModule {}
