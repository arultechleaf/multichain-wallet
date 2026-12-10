import { Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { randomBytes } from 'crypto';
import { verifyMessage } from 'ethers';
import { UsersService } from '../users/users.service';

/**
 * Sign-in with wallet: the app asks for a nonce, signs the message with the
 * user's key on-device, and sends the signature back. No password, no keys on the server.
 */
@Injectable()
export class AuthService {
  constructor(private readonly users: UsersService, private readonly jwt: JwtService) {}

  static message(nonce: string) {
    return `Sign in to ProofChain Wallet\nNonce: ${nonce}`;
  }

  async nonce(address: string) {
    const user = await this.users.findOrCreate(address);
    const nonce = randomBytes(16).toString('hex');
    await this.users.setNonce(user.id, nonce);
    return { nonce, message: AuthService.message(nonce) };
  }

  async verify(address: string, signature: string) {
    const user = await this.users.findByAddress(address);
    if (!user?.nonce) throw new UnauthorizedException('Request a nonce first');
    let recovered: string;
    try {
      recovered = verifyMessage(AuthService.message(user.nonce), signature);
    } catch {
      throw new UnauthorizedException('Bad signature');
    }
    if (recovered.toLowerCase() !== user.address) throw new UnauthorizedException('Signature does not match address');
    await this.users.setNonce(user.id, null); // one-time use
    const accessToken = await this.jwt.signAsync({ sub: user.id, address: user.address });
    return { accessToken, user: { id: user.id, address: user.address } };
  }
}
