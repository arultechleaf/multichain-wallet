import { Image, View } from 'react-native';
import { colors } from '../constants/theme';

const WALLET_IMG = require('../../assets/wallet.png');

/** Wallet logo: the wallet image asset on a soft tile. */
export function WalletLogo({ size = 42, radius }: { seed?: string | null; size?: number; radius?: number }) {
  return (
    <View
      style={{
        width: size, height: size, borderRadius: radius ?? size * 0.3, backgroundColor: colors.tint,
        alignItems: 'center', justifyContent: 'center',
      }}
    >
      <Image source={WALLET_IMG} style={{ width: size * 0.62, height: size * 0.62 }} resizeMode="contain" />
    </View>
  );
}

/** Logo of the currently open wallet. */
export function ActiveWalletLogo(props: { size?: number; radius?: number }) {
  return <WalletLogo {...props} />;
}
