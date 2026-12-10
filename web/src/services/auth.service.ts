import { api } from './api';
import { walletService } from './wallet.service';

/** Sign-in with wallet: POST /auth/nonce -> sign in the browser -> POST /auth/verify -> JWT (kept in memory only). */
export const authService = {
  async signIn(): Promise<{ address: string; token: string }> {
    const signer = await walletService.getSigner();
    const { message } = await api<{ message: string }>('/auth/nonce', { body: { address: signer.address } });
    const signature = await signer.signMessage(message);
    const { accessToken } = await api<{ accessToken: string }>('/auth/verify', { body: { address: signer.address, signature } });
    return { address: signer.address, token: accessToken };
  },
};
