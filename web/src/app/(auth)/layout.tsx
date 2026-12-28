import { ClientOnly } from '../../components/ClientOnly';
import { Logo } from '../../components/Logo';

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-tint via-white to-surface p-4">
      <div className="w-full max-w-md">
        <div className="mb-6 flex justify-center"><Logo /></div>
        <div className="rounded-3xl border border-line bg-white p-6 shadow-sm sm:p-8"><ClientOnly>{children}</ClientOnly></div>
        <p className="mt-4 text-center text-xs text-muted">Non-custodial: your recovery phrase is encrypted in this browser (ML-KEM-768 hybrid vault) and never sent anywhere.</p>
      </div>
    </div>
  );
}
