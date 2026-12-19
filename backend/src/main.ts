import 'reflect-metadata';
import { ValidationPipe } from '@nestjs/common';
import type { CustomOrigin } from '@nestjs/common/interfaces/external/cors-options.interface';
import { NestFactory } from '@nestjs/core';
import helmet from 'helmet';
import { AppModule } from './app.module';
import { HttpExceptionFilter } from './common/filters/http-exception.filter';
import { LoggingInterceptor } from './common/interceptors/logging.interceptor';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  app.setGlobalPrefix('api', { exclude: ['/'] });
  app.use(helmet());
  // Browsers may only call the API from these origins (comma-separated CORS_ORIGINS).
  // The mobile app sends no Origin header, so it is unaffected.
  // The deployed web app is always allowed, so it works even before CORS_ORIGINS is set on the host.
  const WEB_APP = 'https://multichain-wallet-eight.vercel.app';
  const origins = [WEB_APP, ...(process.env.CORS_ORIGINS || 'http://localhost:3002,http://127.0.0.1:3002').split(',')].map((o) => o.trim()).filter(Boolean);
  // Outside production, also allow the web app opened from a phone on the same Wi-Fi (LAN IPs).
  const lan = /^https?:\/\/(localhost|127\.0\.0\.1|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+)(:\d+)?$/;
  const dev = process.env.NODE_ENV !== 'production';
  const corsOrigin: CustomOrigin = (origin, cb) => cb(null, !origin || origins.includes(origin) || (dev && lan.test(origin)));
  app.enableCors({ origin: corsOrigin, credentials: false });
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
  app.useGlobalFilters(new HttpExceptionFilter());
  app.useGlobalInterceptors(new LoggingInterceptor());
  const port = Number(process.env.PORT ?? 3000);
  await app.listen(port, '0.0.0.0');
  console.log(`ProofChain API on http://localhost:${port}`);
}
bootstrap();
