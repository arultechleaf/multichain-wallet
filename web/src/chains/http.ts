/** The server answered with an HTTP error status. */
export class HttpError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

/** The node answered, but refused the call. */
export class RpcError extends Error {
  constructor(message: string, readonly code?: number) { super(message); }
}

const TIMEOUT_MS = 15_000;

/** Host only: the rest of an RPC URL often contains an API key. */
export const hostOf = (url: string) => /^https?:\/\/([^/?#]+)/i.exec(url)?.[1] ?? url;

async function request<T>(url: string, init?: RequestInit, as: 'json' | 'text' = 'json'): Promise<T> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, { ...init, signal: ctrl.signal });
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw new HttpError(res.status, body.slice(0, 200) || `HTTP ${res.status}`);
    }
    return (await (as === 'json' ? res.json() : res.text())) as T;
  } catch (e) {
    if (ctrl.signal.aborted) throw new Error(`Request timeout: ${hostOf(url)} did not answer`);
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

export const getJson = <T>(url: string, headers: Record<string, string> = {}) => request<T>(url, { headers });

export const getText = (url: string) => request<string>(url, {}, 'text');

export const postJson = <T>(url: string, body: unknown, headers: Record<string, string> = {}) =>
  request<T>(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });

export const postText = (url: string, body: string) =>
  request<string>(url, { method: 'POST', headers: { 'content-type': 'text/plain' }, body }, 'text');

/** JSON-RPC 2.0 call; throws the node's error message. */
export async function rpc<T>(url: string, method: string, params: unknown[]): Promise<T> {
  const res = await postJson<{ result?: T; error?: { message?: string; code?: number } }>(url, { jsonrpc: '2.0', id: 1, method, params });
  // Some providers send `error` as a plain string.
  if (res.error) throw new RpcError(res.error.message ?? String(res.error), res.error.code);
  return res.result as T;
}
