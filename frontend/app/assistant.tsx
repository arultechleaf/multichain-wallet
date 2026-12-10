import { router } from 'expo-router';
import { View } from 'react-native';
import { AiChat } from '../src/components/AiChat';
import { colors } from '../src/constants/theme';

/** Full-screen version of the chat (the floating button opens the same chat as a sheet). */
export default function AssistantScreen() {
  return (
    <View style={{ flex: 1, paddingTop: 40, backgroundColor: colors.background }}>
      <AiChat onClose={() => router.back()} />
    </View>
  );
}
