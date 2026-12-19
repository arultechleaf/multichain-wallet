/** Web build: browsers have no fingerprint prompt here, so ask for an explicit confirmation. */
export async function authenticate(reason: string): Promise<boolean> {
  return window.confirm(`${reason}\n\nConfirm?`);
}
