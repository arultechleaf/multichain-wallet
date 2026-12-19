'use client';
import { ArrowLeft, ExternalLink, Plus } from 'lucide-react';
import { formatUnits } from 'ethers';
import { useCallback, useEffect, useState } from 'react';
import { DEXES, type Pool, addLiquidity, dexFor, getPool, getPools, liquiditySupported, liquidityTokens, matchAmount, removeLiquidity } from '../../../../chains/liquidity';
import { DAY, type PoolSwap, savedSwaps, volumeSince, weekSwaps } from '../../../../chains/poolStats';
import type { Token } from '../../../../chains/tokens';
import { confirmWithPassword } from '../../../../components/PasswordPrompt';
import { PoolOverview, compact } from '../../../../components/PoolOverview';
import { TokenIcon } from '../../../../components/TokenIcon';
import { Button, Card, ErrorText, Segmented, Spinner, cx } from '../../../../components/ui';
import { type Chain, getChain, txLink } from '../../../../constants/chains';
import { useBalance } from '../../../../hooks/useBalance';
import { walletService } from '../../../../services/wallet.service';
import { useAppStore, useChainAddress } from '../../../../store';
import { formatAmount, shortAddress } from '../../../../utils/format';
import { isValidAmount } from '../../../../utils/validation';

/** Coin kept back for network fees. */

export default function LiquidityPage() {
  const chain = getChain(useAppStore((s) => s.chainId));
  const setChain = useAppStore((s) => s.setChain);
  const owner = useChainAddress();

  if (!liquiditySupported(chain)) {
    return (
      <div className="mx-auto max-w-lg space-y-3">
        <h1 className="text-2xl font-bold">Liquidity</h1>
        <Card className="space-y-3 text-center">
          <p className="text-sm text-muted">Liquidity is not available on {chain.name}. Pick a network:</p>
          <div className="flex flex-wrap justify-center gap-2">
            {Object.keys(DEXES).map((id) => (
              <Button key={id} variant={id === 'bnb-testnet' ? 'primary' : 'secondary'} onClick={() => setChain(id)}>{getChain(id).name}</Button>
            ))}
          </div>
          <p className="text-xs text-muted">BNB Testnet uses free test coins. The others use real money.</p>
        </Card>
      </div>
    );
  }
  return owner ? <Pools key={`${chain.id}:${owner}`} chain={chain} owner={owner} /> : null;
}

interface Entry { token: Token; pool: Pool }
/** Last list per wallet, shown at once when coming back to the page while it refreshes. */
const lastPools = new Map<string, Entry[]>();
const COLUMNS = [['tvl', 'TVL'], ['vol1', '24H Vol'], ['vol7', '7D Vol'], ['fee1', '24H Fee'], ['fee7', '7D Fee'], ['apr', 'APR']] as const;
type Column = (typeof COLUMNS)[number][0];

/** Overview, pool list and positions; picking a pool opens the add / remove form. */
function Pools({ chain, owner }: { chain: Chain; owner: string }) {
  const [entries, setEntries] = useState<Entry[] | null>(() => lastPools.get(`${chain.id}:${owner}`) ?? null);
  const [stats, setStats] = useState<{ swaps: PoolSwap[]; now: number } | null>(null);
  const [now] = useState(() => Date.now());
  const [error, setError] = useState<string | null>(null);
  const [statsError, setStatsError] = useState(false);
  const [tab, setTab] = useState<'All pools' | 'My positions'>('All pools');
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<Column>('tvl');
  const [open, setOpen] = useState<Token | null>(null);

  useEffect(() => {
    if (open) return; // reloads when the form closes, so new positions show up
    let live = true;
    (async () => {
      const list = await getPools(chain, liquidityTokens(chain), owner);
      lastPools.set(`${chain.id}:${owner}`, list);
      if (!live) return;
      setEntries(list);
      setError(null);
      const saved = savedSwaps(chain, list.map((e) => e.pool));
      if (saved) setStats((cur) => cur ?? { swaps: saved, now: Date.now() });
      weekSwaps(chain, list.map((e) => e.pool))
        .then((swaps) => { if (live) { setStats({ swaps, now: Date.now() }); setStatsError(false); } })
        .catch((e) => { console.warn('pool volume:', e?.message ?? e); if (live) setStatsError(true); });
    })().catch((e) => { if (live) setError(e?.shortMessage ?? e?.message ?? 'Could not load the pools'); });
    return () => { live = false; };
  }, [chain, owner, open]);

  if (open) {
    return (
      <div className="mx-auto max-w-lg space-y-3">
        <button onClick={() => setOpen(null)} className="inline-flex items-center gap-1 text-sm font-semibold text-primary"><ArrowLeft className="h-4 w-4" /> All pools</button>
        <h1 className="text-2xl font-bold">Add or remove liquidity</h1>
        <Manage chain={chain} owner={owner} initial={open} />
      </div>
    );
  }

  const at = stats?.now ?? now;
  const coin = (v: bigint) => Number(formatUnits(v, 18));
  const rows = (entries ?? []).map(({ token, pool }) => {
    const tvl = coin(pool.reserveNative) * 2;
    const own = stats?.swaps.filter((s) => s.pair === pool.pair.toLowerCase());
    const vol1 = own ? volumeSince(own, at - DAY) : null;
    const vol7 = own ? volumeSince(own, at - 7 * DAY) : null;
    const fee = (v: number | null) => (v === null ? null : v * dexFor(chain).fee);
    return { token, pool, tvl, vol1, vol7, fee1: fee(vol1), fee7: fee(vol7), apr: vol7 === null ? null : ((vol7 * dexFor(chain).fee * (365 / 7)) / tvl) * 100 };
  });
  const shown = rows
    .filter((r) => tab === 'All pools' || r.pool.lp > 0n)
    .filter((r) => `${chain.symbol}-${r.token.symbol} ${r.token.name} ${r.pool.pair}`.toLowerCase().includes(query.trim().toLowerCase()))
    .sort((a, b) => (b[sort] ?? 0) - (a[sort] ?? 0));

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold">Liquidity</h1>
          <p className="text-sm text-muted">{chain.name} · {dexFor(chain).name} · {chain.testnet ? 'test coins, no real value' : <span className="font-semibold text-warning">real money</span>}</p>
        </div>
        <Button className="shrink-0 whitespace-nowrap" onClick={() => setOpen(liquidityTokens(chain)[0])}><Plus className="h-4 w-4" /> <span className="sm:hidden">Add</span><span className="hidden sm:inline">Add liquidity</span></Button>
      </div>

      <PoolOverview swaps={stats?.swaps ?? null} now={at} tvl={rows.reduce((s, r) => s + r.tvl, 0)} symbol={chain.symbol} error={statsError} fee={dexFor(chain).fee} tracked={!!dexFor(chain).logNode} />

      <div className="flex flex-wrap items-center justify-between gap-2">
        <Segmented value={tab} options={['All pools', 'My positions']} onChange={setTab} />
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search pools" aria-label="Search pools"
          className="w-full rounded-xl sm:w-44 border border-line bg-white px-3 py-1.5 text-sm outline-none focus:border-primary" />
      </div>

      <ErrorText>{error}</ErrorText>
      <Card className="overflow-x-auto p-0!">
        {!entries ? (!error && <div className="flex justify-center p-10"><Spinner /></div>) : !shown.length ? (
          <p className="p-6 text-sm text-muted">{query ? 'No pool matches your search.' : 'You have no liquidity yet. Pick a pool in All pools to add some.'}</p>
        ) : (<>
          {/* Phones: one card per pool with every number visible */}
          <div className="divide-y divide-line sm:hidden">
            {shown.map((r) => (
              <button key={r.pool.pair} onClick={() => setOpen(r.token)} className="block w-full p-4 text-left hover:bg-surface">
                <div className="flex items-center gap-3">
                  <span className="flex shrink-0 -space-x-2"><TokenIcon symbol={chain.symbol} size={28} /><TokenIcon symbol={r.token.symbol} size={28} /></span>
                  <div className="min-w-0 flex-1">
                    <div className="font-semibold">{chain.symbol}-{r.token.symbol}</div>
                    <div className="flex items-center gap-1.5 text-[11px]">
                      <span className="rounded bg-primary px-1.5 font-semibold text-white">V2</span>
                      <span className="rounded bg-tint px-1.5 font-semibold text-primary">{dexFor(chain).fee * 100}%</span>
                      <span className="truncate font-mono text-muted">{shortAddress(r.pool.pair)}</span>
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="num text-sm font-semibold text-success">{r.apr === null ? '--' : `${r.apr.toFixed(2)}%`}</div>
                    <div className="text-[11px] text-muted">APR</div>
                  </div>
                </div>
                {r.pool.lp > 0n && <p className="mt-1 text-[11px] text-success">Yours: {compact(coin(r.pool.myNative))} {chain.symbol} + {compact(Number(formatUnits(r.pool.myToken, r.token.decimals)))} {r.token.symbol}</p>}
                <div className="num mt-3 grid grid-cols-3 gap-2 rounded-xl bg-surface p-2.5 text-xs">
                  {COLUMNS.filter(([id]) => id !== 'apr').map(([id, label]) => {
                    const v = r[id];
                    return <div key={id}><div className="text-[10px] text-muted">{label}</div><div className="font-semibold">{v === null ? '--' : compact(v)}</div></div>;
                  })}
                </div>
              </button>
            ))}
          </div>
          <table className="num hidden w-full min-w-[720px] text-right text-sm sm:table">
            <thead className="border-b border-line text-xs text-muted">
              <tr>
                <th className="px-4 py-3 text-left font-semibold">Name</th>
                {COLUMNS.map(([id, label]) => (
                  <th key={id} aria-sort={sort === id ? 'descending' : undefined} className="px-4 py-3 font-semibold">
                    <button onClick={() => setSort(id)} className={cx(sort === id && 'text-primary')}>{label}{sort === id && ' ↓'}</button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {shown.map((r) => (
                <tr key={r.pool.pair} onClick={() => setOpen(r.token)} className="cursor-pointer hover:bg-surface">
                  <td className="px-4 py-3 text-left">
                    <div className="flex items-center gap-3">
                      <span className="flex -space-x-2"><TokenIcon symbol={chain.symbol} size={28} /><TokenIcon symbol={r.token.symbol} size={28} /></span>
                      <div>
                        <button className="font-semibold">{chain.symbol}-{r.token.symbol}</button>
                        <div className="flex items-center gap-1.5 text-[11px]">
                          <span className="rounded bg-primary px-1.5 font-semibold text-white">V2</span>
                          <span className="rounded bg-tint px-1.5 font-semibold text-primary">{dexFor(chain).fee * 100}%</span>
                          <span className="font-mono text-muted">{shortAddress(r.pool.pair)}</span>
                        </div>
                        {r.pool.lp > 0n && <p className="mt-0.5 text-[11px] text-success">Yours: {compact(coin(r.pool.myNative))} {chain.symbol} + {compact(Number(formatUnits(r.pool.myToken, r.token.decimals)))} {r.token.symbol}</p>}
                      </div>
                    </div>
                  </td>
                  {COLUMNS.map(([id]) => {
                    const v = r[id];
                    return <td key={id} className="px-4 py-3">{v === null ? '--' : id === 'apr' ? `${v.toFixed(2)}%` : compact(v)}</td>;
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </>)}
      </Card>
      <p className="text-xs text-muted">Amounts are in {chain.symbol}, read from the chain. APR is an estimate from the last 7 days of swap fees; it changes and is not guaranteed.</p>
    </div>
  );
}

function Manage({ chain, owner, initial }: { chain: Chain; owner: string; initial: Token }) {
  const tokens = liquidityTokens(chain);
  const { balance, refresh } = useBalance();
  const [token, setToken] = useState(initial);
  const [mode, setMode] = useState<'Add' | 'Remove'>('Add');
  const [pool, setPool] = useState<Pool | null>(null);
  const [loading, setLoading] = useState(true);
  const [native, setNative] = useState('');
  const [amount, setAmount] = useState('');
  const [percent, setPercent] = useState(100);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ hash: string; text: string } | null>(null);

  const load = useCallback(async () => setPool(await getPool(chain, token, owner)), [chain, token, owner]);

  useEffect(() => {
    let live = true;
    getPool(chain, token, owner)
      .then((p) => { if (live) setPool(p); })
      .catch((e) => { if (live) setError(e?.shortMessage ?? e?.message ?? 'Could not load the pool'); })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [chain, token, owner]);

  const pick = (t: typeof token) => {
    if (t.contract === token.contract) return;
    setToken(t); setPool(null); setLoading(true); setNative(''); setAmount(''); setError(null); setDone(null);
  };

  const edit = (side: 'native' | 'token', raw: string) => {
    const v = raw.replace(/[^0-9.]/g, '');
    const other = pool && isValidAmount(v, side === 'native' ? 18 : token.decimals) ? matchAmount(pool, token, side, v) : '';
    setNative(side === 'native' ? v : other);
    setAmount(side === 'token' ? v : other);
  };

  const show = (v: bigint, decimals = 18) => formatAmount(formatUnits(v, decimals), 6);
  const valid = isValidAmount(native, 18) && isValidAmount(amount, token.decimals);
  const gasReserve = dexFor(chain).gasReserve;
  const lowNative = valid && balance !== null && Number(native) + gasReserve > Number(balance);
  const lowToken = valid && !!pool && Number(amount) > Number(formatUnits(pool.tokenBalance, token.decimals));
  const busy = status !== null;
  const hasShare = !!pool && pool.lp > 0n;

  const run = async (question: string, text: string, send: (seed: Uint8Array) => Promise<{ hash: string; wait: () => Promise<void> }>) => {
    setError(null);
    setDone(null);
    if (!(await confirmWithPassword(question))) return;
    try {
      setStatus('Approving and sending…');
      const tx = await send(await walletService.getSeed());
      setStatus('Waiting for confirmation…');
      setDone({ hash: tx.hash, text: 'Transaction sent' });
      await tx.wait();
      setDone({ hash: tx.hash, text });
      setNative('');
      setAmount('');
      await Promise.all([load(), refresh()]).catch(() => {});
    } catch (e: any) {
      setError(e?.shortMessage ?? e?.message ?? 'Transaction failed');
    } finally {
      setStatus(null);
    }
  };

  const add = () => (!chain.testnet && !window.confirm(
    `${chain.name} mainnet: this deposits real ${chain.symbol} and ${token.symbol}.\n\nIf the price moves, you can get back less value than you put in (impermanent loss). Continue?`))
    ? undefined
    : run(
    `Add ${formatAmount(native)} ${chain.symbol} + ${formatAmount(amount)} ${token.symbol} to the pool`, 'Liquidity added',
    (seed) => addLiquidity(seed, chain, token, native, amount));
  const remove = () => run(
    `Remove ${percent}% of your ${chain.symbol} / ${token.symbol} liquidity`, 'Liquidity removed',
    (seed) => removeLiquidity(seed, chain, token, percent));

  return (
    <>
      <div className="flex flex-wrap gap-2">
        {tokens.map((t) => (
          <button key={t.contract} disabled={busy} onClick={() => pick(t)}
            className={cx('inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-sm font-semibold', t.contract === token.contract ? 'border-primary bg-tint text-primary' : 'border-line bg-white')}>
            <TokenIcon symbol={t.symbol} size={20} /> {chain.symbol} / {t.symbol}
          </button>
        ))}
      </div>

      {loading ? <Card className="flex justify-center"><Spinner /></Card> : !pool ? (
        !error && <Card><p className="text-sm text-muted">There is no funded pool for {chain.symbol} / {token.symbol}.</p></Card>
      ) : (
        <>
          <Card className="space-y-2 text-sm">
            <Row label="Pool">{show(pool.reserveNative)} {chain.symbol} + {show(pool.reserveToken, token.decimals)} {token.symbol}</Row>
            <Row label="Your share">{hasShare ? `${show(pool.myNative)} ${chain.symbol} + ${show(pool.myToken, token.decimals)} ${token.symbol}` : 'None yet'}</Row>
          </Card>

          <Segmented value={mode} options={['Add', 'Remove']} onChange={(m) => { if (!busy) setMode(m); }} />

          {mode === 'Add' ? (
            <>
              <AmountCard symbol={chain.symbol} value={native} disabled={busy} balance={balance !== null ? formatAmount(balance) : '--'} onChange={(v) => edit('native', v)} />
              <div className="flex justify-center"><Plus className="h-4 w-4 text-muted" /></div>
              <AmountCard symbol={token.symbol} value={amount} disabled={busy} balance={show(pool.tokenBalance, token.decimals)} onChange={(v) => edit('token', v)} />
              <p className="text-xs text-muted">Both sides are needed, at the pool&apos;s current ratio. Up to 1% price change is accepted; anything unused is returned.</p>
              <Button className="w-full py-3.5 text-base" loading={busy} disabled={!valid || lowNative || lowToken} onClick={add}>
                {status ?? (!valid ? 'Enter an amount' : lowNative ? `Not enough ${chain.symbol} (keep ${gasReserve} for fees)` : lowToken ? `Not enough ${token.symbol}: swap for some first` : 'Add liquidity')}
              </Button>
            </>
          ) : (
            <>
              <div className="flex gap-2">
                {[25, 50, 75, 100].map((p) => (
                  <button key={p} disabled={busy} onClick={() => setPercent(p)}
                    className={cx('flex-1 rounded-xl border py-2 text-sm font-semibold', p === percent ? 'border-primary bg-tint text-primary' : 'border-line bg-white')}>{p}%</button>
                ))}
              </div>
              {hasShare && (
                <Card className="text-sm"><Row label="You get about">
                  {show((pool.myNative * BigInt(percent)) / 100n)} {chain.symbol} + {show((pool.myToken * BigInt(percent)) / 100n, token.decimals)} {token.symbol}
                </Row></Card>
              )}
              <Button className="w-full py-3.5 text-base" loading={busy} disabled={!hasShare} onClick={remove}>
                {status ?? (hasShare ? 'Remove liquidity' : 'No liquidity to remove')}
              </Button>
            </>
          )}
        </>
      )}

      <ErrorText>{error}</ErrorText>
      {done && (
        <Card className="flex items-center justify-between text-sm">
          <span className={cx('font-semibold', !busy && !error && 'text-success')}>{done.text}</span>
          <a href={txLink(chain, done.hash)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-semibold text-primary">View transaction <ExternalLink className="h-4 w-4" /></a>
        </Card>
      )}
    </>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return <div className="flex justify-between gap-4"><span className="shrink-0 text-muted">{label}</span><span className="num text-right font-semibold">{children}</span></div>;
}

function AmountCard({ symbol, value, balance, disabled, onChange }: { symbol: string; value: string; balance: string; disabled: boolean; onChange: (v: string) => void }) {
  return (
    <Card>
      <div className="flex justify-between text-xs font-semibold text-muted"><span>{symbol}</span><span>Balance: {balance}</span></div>
      <div className="mt-2 flex items-center gap-3">
        <input inputMode="decimal" placeholder="0" aria-label={`${symbol} amount`} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)}
          className="num min-w-0 flex-1 bg-transparent text-2xl font-bold outline-none" />
        <TokenIcon symbol={symbol} size={28} />
      </div>
    </Card>
  );
}
