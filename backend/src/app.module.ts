import { Controller, Get, Global, Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import { TypeOrmModule } from '@nestjs/typeorm';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import configuration from './config/configuration';
import { dataSourceOptions } from '../database/data-source';
import { BlockchainModule } from './blockchain/blockchain.module';
import { AuthModule } from './modules/auth/auth.module';
import { UsersModule } from './modules/users/users.module';
import { WalletsModule } from './modules/wallets/wallets.module';
import { TransactionsModule } from './modules/transactions/transactions.module';
import { ProofsModule } from './modules/proofs/proofs.module';
import { BlockchainService } from './blockchain/blockchain.service';
import { PricesModule } from './modules/prices/prices.module';
import { HistoryModule } from './modules/history/history.module';
import { AiModule } from './modules/ai/ai.module';
import { BuyModule } from './modules/buy/buy.module';

@Controller()
class AppController {
  constructor(private readonly chain: BlockchainService) {}

  @Get()
  root() {
    return {
      name: 'ProofChain Wallet API',
      status: 'ok',
      endpoints: ['/api/auth', '/api/users', '/api/wallets', '/api/transactions', '/api/proofs', '/api/chains', '/api/prices/:id', '/api/history/:chain/:address'],
    };
  }

  @Get('chains')
  chains() {
    return this.chain.chains();
  }
}

/** JWT is global so JwtAuthGuard works in every module. */
@Global()
@Module({
  imports: [
    JwtModule.registerAsync({
      inject: [ConfigService],
      useFactory: (c: ConfigService) => ({
        secret: c.get<string>('jwt.secret'),
        signOptions: { expiresIn: c.get<string>('jwt.expiresIn') as any },
      }),
    }),
  ],
  exports: [JwtModule],
})
class AuthCoreModule {}

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, load: [configuration] }),
    // Per-client rate limit (by IP): 120 requests / minute by default; tighter on auth and AI.
    ThrottlerModule.forRoot([
      { name: 'default', ttl: 60_000, limit: 120 },
      { name: 'daily', ttl: 86_400_000, limit: 20_000 },
    ]),
    TypeOrmModule.forRoot({ ...dataSourceOptions, autoLoadEntities: true }),
    AuthCoreModule,
    BlockchainModule,
    AuthModule,
    UsersModule,
    WalletsModule,
    TransactionsModule,
    ProofsModule,
    PricesModule,
    HistoryModule,
    AiModule,
    BuyModule,
  ],
  controllers: [AppController],
  providers: [{ provide: APP_GUARD, useClass: ThrottlerGuard }],
})
export class AppModule {}
