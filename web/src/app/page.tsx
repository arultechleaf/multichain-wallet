'use client';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { Spinner } from '../components/ui';
import { resumeSession } from '../hooks/useSession';
import { vault } from '../services/vault';
import { useAppStore } from '../store';

/** Entry: dashboard when unlocked, unlock when a wallet exists, welcome otherwise. */
export default function Home() {
  const router = useRouter();
  const unlocked = useAppStore((s) => s.unlocked);
  useEffect(() => {
    if (unlocked) { router.replace('/dashboard'); return; }
    resumeSession().then((ok) => router.replace(ok ? '/dashboard' : vault.exists() ? '/unlock' : '/welcome'));
  }, [router, unlocked]);
  return <div className="flex min-h-screen items-center justify-center"><Spinner /></div>;
}
