import { STORAGE_KEYS } from '../constants/config';
import { api } from './api';
import { secureStorage } from './secure-storage';
import { walletService } from './wallet.service';

/** Sign-in with wallet: POST /auth/nonce -> sign message on-device -> POST /auth/verify -> JWT. */
export const authService = {
  async signIn(): Promise<{ address: string; token: string }> {
    const signer = await walletService.getSigner();
    const { message } = await api<{ message: string }>('/auth/nonce', { body: { address: signer.address } });
    const signature = await signer.signMessage(message);
    const { accessToken } = await api<{ accessToken: string }>('/auth/verify', { body: { address: signer.address, signature } });
    await secureStorage.set(STORAGE_KEYS.token, accessToken);
    return { address: signer.address, token: accessToken };
  },
};
