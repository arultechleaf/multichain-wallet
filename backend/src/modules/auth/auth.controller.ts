import { Body, Controller, Post } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { AuthService } from './auth.service';
import { NonceDto } from './dto/nonce.dto';
import { VerifyDto } from './dto/verify.dto';

/** Sign-in: 20 attempts / minute per client. */
@Throttle({ default: { ttl: 60_000, limit: 20 } })
@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  /** POST /api/auth/nonce { address } -> { nonce, message } */
  @Post('nonce')
  nonce(@Body() dto: NonceDto) {
    return this.auth.nonce(dto.address);
  }

  /** POST /api/auth/verify { address, signature } -> { accessToken, user } */
  @Post('verify')
  verify(@Body() dto: VerifyDto) {
    return this.auth.verify(dto.address, dto.signature);
  }
}
