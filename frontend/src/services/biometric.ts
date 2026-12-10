import * as LocalAuthentication from 'expo-local-authentication';

/** Fingerprint / face / device PIN. Returns true if the device has none set up. */
export async function authenticate(reason: string): Promise<boolean> {
  const available = (await LocalAuthentication.hasHardwareAsync()) && (await LocalAuthentication.isEnrolledAsync());
  if (!available) return true;
  return (await LocalAuthentication.authenticateAsync({ promptMessage: reason })).success;
}
