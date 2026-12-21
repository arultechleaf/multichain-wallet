import { Body, Controller, Injectable, Logger, Module, Post, Req, ServiceUnavailableException, BadRequestException, BadGatewayException, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { IsIn, IsNumber, IsOptional, IsString, Length, Max, Min } from 'class-validator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';

/**
 * Buy crypto with card / bank through Transak. Transak no longer accepts widget links built in the
 * browser: the partner backend creates a one-time link (valid 5 minutes) with its API secret.
 * Docs: https://docs.transak.com/api/public/create-widget-url
 *
 * Network names come from Transak's crypto list; avaxcchain, arbitrum and optimism were not confirmed
 * there and may need adjusting if Transak rejects them.
 */
const NETWORKS: Record<string, { network: string; coin: string; tokens?: boolean }> = {
  ethereum: { network: 'ethereum', coin: 'ETH', tokens: true },
  polygon: { network: 'polygon', coin: 'POL', tokens: true },
  bnb: { network: 'bsc', coin: 'BNB', tokens: true },
  base: { network: 'base', coin: 'ETH', tokens: true },
  arbitrum: { network: 'arbitrum', coin: 'ETH', tokens: true },
  optimism: { network: 'optimism', coin: 'ETH', tokens: true },
  avalanche: { network: 'avaxcchain', coin: 'AVAX', tokens: true },
  solana: { network: 'solana', coin: 'SOL', tokens: true },
  tron: { network: 'tron', coin: 'TRX', tokens: true },
  bitcoin: { network: 'mainnet', coin: 'BTC' },
};
export const BUY_CHAINS = Object.keys(NETWORKS);

class BuySessionDto {
  @IsIn(BUY_CHAINS) chainId!: string;
  @IsString() @Length(20, 100) address!: string;
  /** Coin to buy: the chain's own coin (default), USDT or USDC. */
  @IsOptional() @IsIn(['native', 'USDT', 'USDC']) asset?: 'native' | 'USDT' | 'USDC';
  @IsOptional() @IsIn(['INR', 'USD', 'EUR', 'GBP', 'AED']) fiatCurrency?: string;
  @IsOptional() @IsNumber() @Min(1) @Max(1_000_000) fiatAmount?: number;
}

@Injectable()
class BuyService {
  private readonly log = new Logger('Buy');
  private token: { value: string; until: number } | null = null;

  private get settings() {
    const env = process.env.TRANSAK_ENV === 'production' ? 'production' : 'staging';
    const prod = env === 'production';
    return {
      env,
      apiKey: process.env.TRANSAK_API_KEY ?? '',
      secret: process.env.TRANSAK_API_SECRET ?? '',
      tokenUrl: process.env.TRANSAK_TOKEN_URL || (prod ? 'https://api.transak.com/partners/api/v2/refresh-token' : 'https://api-stg.transak.com/partners/api/v2/refresh-token'),
      sessionUrl: prod ? 'https://api-gateway.transak.com/api/v2/auth/session' : 'https://api-gateway-stg.transak.com/api/v2/auth/session',
      referrer: process.env.TRANSAK_REFERRER_DOMAIN || 'multichain-wallet-eight.vercel.app',
    };
  }

  /** Partner access token: valid 7 days, renewed after 6. */
  private async accessToken(): Promise<string> {
    if (this.token && Date.now() < this.token.until) return this.token.value;
    const s = this.settings;
    const res = await fetch(s.tokenUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': s.apiKey, 'api-secret': s.secret },
      body: JSON.stringify({ apiKey: s.apiKey }),
    });
    const json: any = await res.json().catch(() => null);
    const value = json?.data?.accessToken;
    if (!res.ok || !value) {
      this.log.warn(`Transak token: HTTP ${res.status} ${JSON.stringify(json)?.slice(0, 200)}`);
      throw new BadGatewayException('The payment provider refused the request. Check TRANSAK_API_KEY / TRANSAK_API_SECRET.');
    }
    this.token = { value, until: Date.now() + 6 * 24 * 3600_000 };
    return value;
  }

  async session(dto: BuySessionDto, userIp: string) {
    const s = this.settings;
    if (!s.apiKey || !s.secret) {
      throw new ServiceUnavailableException('Buying is not set up yet: add TRANSAK_API_KEY and TRANSAK_API_SECRET on the backend.');
    }
    const n = NETWORKS[dto.chainId];
    const asset = dto.asset ?? 'native';
    if (asset !== 'native' && !n.tokens) throw new BadRequestException(`${asset} is not available on this network`);
    const widgetParams: Record<string, unknown> = {
      apiKey: s.apiKey,
      referrerDomain: s.referrer,
      walletAddress: dto.address,
      disableWalletAddressForm: true, // coins can only go to this wallet
      cryptoCurrencyCode: asset === 'native' ? n.coin : asset,
      network: n.network,
      fiatCurrency: dto.fiatCurrency ?? 'INR',
      ...(dto.fiatAmount ? { defaultFiatAmount: dto.fiatAmount } : {}),
      redirectURL: `https://${s.referrer}/dashboard`,
    };
    const call = async () => fetch(s.sessionUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'access-token': await this.accessToken(), 'x-api-key': s.apiKey, 'x-user-ip': userIp },
      body: JSON.stringify({ widgetParams }),
    });
    let res = await call();
    if (res.status === 401) { this.token = null; res = await call(); } // token revoked or expired early
    const json: any = await res.json().catch(() => null);
    const url = json?.data?.widgetUrl;
    if (!res.ok || !url) {
      this.log.warn(`Transak session: HTTP ${res.status} ${JSON.stringify(json)?.slice(0, 300)}`);
      throw new BadGatewayException(json?.error?.message ?? json?.message ?? 'The payment provider could not start a purchase.');
    }
    return { url, env: s.env, expiresInSeconds: 300 };
  }
}

/** POST /api/buy/session: a one-time Transak checkout link for the signed-in user's wallet. */
@Controller('buy')
@UseGuards(JwtAuthGuard)
class BuyController {
  constructor(private readonly buy: BuyService) {}

  @Post('session')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  session(@Body() dto: BuySessionDto, @Req() req: { headers: Record<string, string | string[] | undefined>; socket: { remoteAddress?: string } }) {
    // Render puts the visitor's IP first in X-Forwarded-For; Transak requires it.
    const ip = String(req.headers['x-forwarded-for'] ?? '').split(',')[0].trim() || req.socket.remoteAddress || '';
    return this.buy.session(dto, ip.replace(/^::ffff:/, ''));
  }
}

@Module({ controllers: [BuyController], providers: [BuyService] })
export class BuyModule {}
