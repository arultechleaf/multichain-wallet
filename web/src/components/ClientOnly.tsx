'use client';
import { ReactNode, useEffect, useState } from 'react';
import { Spinner } from './ui';

/** Renders children only in the browser (the vault and keys live in localStorage / memory). */
export function ClientOnly({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  return ready ? <>{children}</> : <div className="flex justify-center py-10"><Spinner /></div>;
}
