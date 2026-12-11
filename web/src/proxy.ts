import { NextRequest, NextResponse } from 'next/server';

/**
 * Strict Content-Security-Policy with a fresh nonce per request: only Next.js's own scripts
 * (which get the nonce) can run. An injected <script> or a script from another site is blocked,
 * which is what keeps the encrypted vault in localStorage safe from XSS.
 * Plain http is allowed to localhost only, for a node the user runs on this computer.
 */
export function proxy(request: NextRequest) {
  const nonce = Buffer.from(crypto.randomUUID()).toString('base64');
  const isDev = process.env.NODE_ENV === 'development';
  const api = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3000/api';
  const apiOrigin = (() => { try { return new URL(api).origin; } catch { return ''; } })();

  const csp = `
    default-src 'self';
    script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDev ? " 'unsafe-eval'" : ''};
    style-src 'self' 'unsafe-inline';
    img-src 'self' blob: data: https:;
    font-src 'self';
    connect-src 'self' https: wss: http://localhost:* http://127.0.0.1:* ${apiOrigin}${isDev ? ' ws:' : ''};
    object-src 'none';
    base-uri 'self';
    form-action 'self';
    frame-ancestors 'none';
    worker-src 'self' blob:;
  `.replace(/\s{2,}/g, ' ').trim();

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set('x-nonce', nonce);
  requestHeaders.set('Content-Security-Policy', csp);

  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set('Content-Security-Policy', csp);
  return response;
}

export const config = {
  matcher: [
    {
      source: '/((?!_next/static|_next/image|favicon.ico|icon.png|wallet.png).*)',
      missing: [
        { type: 'header', key: 'next-router-prefetch' },
        { type: 'header', key: 'purpose', value: 'prefetch' },
      ],
    },
  ],
};
