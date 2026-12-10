import { Linking } from 'react-native';
import { Body, Button, Card, Loading, Screen, Title } from '../../src/components';
import { getChain, txLink } from '../../src/constants/chains';
import { colors } from '../../src/constants/theme';
import { useHistory } from '../../src/hooks/useHistory';
import { useAppStore } from '../../src/store';
import { usePrice } from '../../src/hooks/usePrice';
import { formatAmount, formatDate, shortAddress } from '../../src/utils/format';
import { useFiat } from '../../src/hooks/useFx';

export default function ActivityScreen() {
  const chain = getChain(useAppStore((s) => s.chainId));
  const { items, source, error, loading, reload } = useHistory();
  const { price } = usePrice(chain.coingeckoId);
  const { value: fiat } = useFiat();
  return (
    <Screen>
      <Title>Activity</Title>
      <Body>{chain.name}</Body>
      {source === 'backend' && <Body>{`Showing transfers sent from this app. Full ${chain.name} history needs EXPO_PUBLIC_ETHERSCAN_API_KEY (free at etherscan.io).`}</Body>}
      {!source && !loading && !error && <Body>History unavailable: explorer unreachable and backend offline.</Body>}
      {loading && <Loading />}
      {error && <Body color={colors.danger}>{error}</Body>}
      {source && !loading && items.length === 0 && <Body>No transactions yet.</Body>}
      {items.map((t) => {
        const link = txLink(chain, t.hash);
        return (
          <Card key={t.hash}>
            <Body color={colors.text}>
              {`${t.direction === 'in' ? 'Received' : 'Sent'} ${formatAmount(t.amount, 8)} ${chain.symbol} ${t.direction === 'in' ? 'from' : 'to'} ${shortAddress(t.counterparty)}`}
            </Body>
            <Body>{`${fiat(t.amount, price) ? `≈ ${fiat(t.amount, price)} · ` : ''}${t.status}${t.timestamp ? ` · ${formatDate(t.timestamp)}` : ''}`}</Body>
            {link ? <Button label="View on explorer" variant="ghost" onPress={() => Linking.openURL(link)} /> : null}
          </Card>
        );
      })}
      <Button label="Reload" variant="ghost" onPress={reload} />
    </Screen>
  );
}
