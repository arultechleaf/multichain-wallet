import { Controller, Get, Module, Param, Query } from '@nestjs/common';
import { PricesService } from './prices.service';

/** GET /api/prices/:id — id is a CoinGecko coin id, e.g. binancecoin. Public (no auth). */
@Controller('prices')
class PricesController {
  constructor(private readonly prices: PricesService) {}

  @Get(':id')
  get(@Param('id') id: string, @Query('days') days?: string) {
    const d = [1, 7, 30, 365].includes(Number(days)) ? Number(days) : 1;
    return this.prices.get(id, d);
  }
}

@Module({ controllers: [PricesController], providers: [PricesService], exports: [PricesService] })
export class PricesModule {}
