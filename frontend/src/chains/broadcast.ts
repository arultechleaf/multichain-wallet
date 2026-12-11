import type { Chain } from '../constants/chains';
import { RpcError } from './http';
import { isNodeFailure, markBad, nodeUrls } from './nodes';

export interface Signed { raw: string; hash: string }

/** No node confirmed or refused the transaction, so it may or may not go through. */
export class BroadcastUnknownError extends Error {
  constructor(readonly hash: string) {
    super(`No clear reply from the network, so this transaction may already be sent. Check it on the explorer before paying again. Retrying the same payment without closing the app is safe: it re-sends this transaction instead of making a new one. ${hash}`);
  }
}

const unsettled = new Map<string, Signed>();
const inFlight = new Map<string, Promise<string>>();

/** Node replies that mean "I already have this transaction". */
const ALREADY = /already known|known transaction|already imported|already been processed|already in (mempool|block ?chain|utxo set)|txn-already|DUP_TRANSACTION/i;

interface SendOnce {
  chain: Chain;
  /** Idempotency key: the same payment must give the same key. */
  key: string;
  sign: () => Promise<Signed>;
  submit: (url: string, raw: string) => Promise<unknown>;
  /** Does this node know the transaction? */
  seen: (url: string, hash: string) => Promise<boolean>;
}

/**
 * Broadcasts a payment at most once. It is signed a single time and those exact bytes go to each
 * node in turn, so failover can't create a second payment. If the outcome is unknown the signed
 * transaction is kept (until the app closes) and reused when the user retries the same payment.
 */
export function sendOnce(o: SendOnce): Promise<string> {
  const running = inFlight.get(o.key);
  if (running) return running;
  const p = run(o).finally(() => inFlight.delete(o.key));
  inFlight.set(o.key, p);
  return p;
}

async function run({ chain, key, sign, submit, seen }: SendOnce): Promise<string> {
  const retry = unsettled.get(key);
  const signed = retry ?? (await sign());
  unsettled.set(key, signed);
  const done = () => { unsettled.delete(key); return signed.hash; };

  let noReply = false;
  let refused: unknown;
  for (const url of nodeUrls(chain)) {
    try {
      await submit(url, signed.raw);
      return done();
    } catch (e) {
      if (e instanceof Error && ALREADY.test(e.message)) return done();
      if (isNodeFailure(e)) { markBad(url); noReply = true; continue; }
      refused = e;
      break;
    }
  }
  // A node that timed out may still have accepted it (then others refuse it, e.g. "nonce too low").
  for (const url of nodeUrls(chain)) {
    if (await seen(url, signed.hash).catch(() => false)) return done();
  }
  if (refused && (!noReply || retry)) {
    unsettled.delete(key);
    throw refused;
  }
  throw new BroadcastUnknownError(signed.hash);
}

/** A node's refusal that isn't a JSON-RPC error. */
export const refusal = (message: string) => new RpcError(message);
