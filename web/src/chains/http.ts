async function request<T>(url: string, init?: RequestInit, as: 'json' | 'text' = 'json'): Promise<T> {
  const res = await fetch(url, init);
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(body.slice(0, 200) || `HTTP ${res.status}`);
  }
  return (as === 'json' ? res.json() : res.text()) as Promise<T>;
}

export const getJson = <T>(url: string, headers: Record<string, string> = {}) => request<T>(url, { headers });

export const getText = (url: string) => request<string>(url, {}, 'text');

export const postJson = <T>(url: string, body: unknown, headers: Record<string, string> = {}) =>
  request<T>(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });

export const postText = (url: string, body: string) =>
  request<string>(url, { method: 'POST', headers: { 'content-type': 'text/plain' }, body }, 'text');

/** JSON-RPC 2.0 call; throws the node's error message. */
export async function rpc<T>(url: string, method: string, params: unknown[]): Promise<T> {
  const res = await postJson<{ result?: T; error?: { message: string } }>(url, { jsonrpc: '2.0', id: 1, method, params });
  if (res.error) throw new Error(res.error.message);
  return res.result as T;
}
