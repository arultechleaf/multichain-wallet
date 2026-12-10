import { CameraView, useCameraPermissions } from 'expo-camera';
import { router } from 'expo-router';
import { useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Body, Button, Screen, Title } from '../src/components';
import { CHAINS, getChain } from '../src/constants/chains';
import { colors } from '../src/constants/theme';
import { chainService } from '../src/services/chain.service';
import { useAppStore } from '../src/store';
import { parsePaymentUri } from '../src/utils/paymentUri';

/** Scans a wallet QR code and opens Send with the address (and amount, if the code has one). */
export default function ScanScreen() {
  const [permission, requestPermission] = useCameraPermissions();
  const { chainId, setChain } = useAppStore();
  const [error, setError] = useState<string | null>(null);
  const handled = useRef(false);

  const onScan = ({ data }: { data: string }) => {
    if (handled.current) return;
    const req = parsePaymentUri(data);
    if (!req) return;

    // An EVM link naming another chain (e.g. @97) switches to it, if the app knows it.
    let target = chainId;
    if (req.chainId) {
      const match = CHAINS.find((c) => c.chainId === req.chainId);
      if (match) target = match.id;
    }
    if (!chainService.isValidAddress(target, req.address)) {
      setError(`Not a valid ${getChain(target).name} address:\n${req.address.slice(0, 60)}`);
      return;
    }
    handled.current = true;
    if (target !== chainId) setChain(target);
    router.replace({ pathname: '/send', params: { to: req.address, amount: req.amount ?? '' } });
  };

  if (!permission) return <Screen><Body>Loading camera...</Body></Screen>;
  if (!permission.granted) {
    return (
      <Screen>
        <Title>Scan QR code</Title>
        <Body>Camera access is needed to scan a wallet address.</Body>
        <Button label="Allow camera" onPress={requestPermission} />
        <Button label="Back" variant="ghost" onPress={() => router.back()} />
      </Screen>
    );
  }

  return (
    <View style={s.root}>
      <CameraView style={StyleSheet.absoluteFill} facing="back" barcodeScannerSettings={{ barcodeTypes: ['qr'] }} onBarcodeScanned={onScan} />
      <View style={s.overlay} pointerEvents="box-none">
        <Text style={s.hint}>Point the camera at a wallet QR code</Text>
        <View style={s.frame} />
        {error && <Text style={s.error} onPress={() => setError(null)}>{error}</Text>}
        <View style={{ alignSelf: 'stretch' }}>
          <Button label="Cancel" variant="ghost" onPress={() => router.back()} />
        </View>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#000' },
  overlay: { flex: 1, alignItems: 'center', justifyContent: 'space-between', padding: 24, paddingTop: 72 },
  hint: { color: '#fff', fontSize: 16, fontWeight: '600', textAlign: 'center' },
  frame: { width: 250, height: 250, borderWidth: 3, borderColor: colors.primary, borderRadius: 24 },
  error: { color: colors.danger, backgroundColor: 'rgba(0,0,0,0.7)', padding: 12, borderRadius: 12, textAlign: 'center' },
});
