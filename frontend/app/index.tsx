import { Redirect } from 'expo-router';
import { useEffect, useState } from 'react';
import { walletService } from '../src/services/wallet.service';

/** No wallet -> welcome (create / import); wallet exists -> unlock. */
export default function Entry() {
  const [target, setTarget] = useState<'/(auth)/welcome' | '/(auth)/unlock' | null>(null);
  useEffect(() => {
    walletService.hasWallet().then((has) => setTarget(has ? '/(auth)/unlock' : '/(auth)/welcome'));
  }, []);
  return target ? <Redirect href={target} /> : null;
}
