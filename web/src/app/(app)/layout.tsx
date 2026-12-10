import { ClientOnly } from '../../components/ClientOnly';
import { AppShell } from '../../components/AppShell';

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <ClientOnly>
      <AppShell>{children}</AppShell>
    </ClientOnly>
  );
}
