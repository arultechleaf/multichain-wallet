import { Redirect } from 'expo-router';

/** Placeholder route for the tab bar's Scan button (the button itself opens /scan). */
export default function ScanTab() {
  return <Redirect href="/scan" />;
}
