import { Body, Controller, Get, Param, ParseUUIDPipe, Post, UseGuards } from '@nestjs/common';
import { JwtAuthGuard, AuthUser } from '../../common/guards/jwt-auth.guard';
import { CurrentUser } from '../../common/guards/current-user.decorator';
import { ProofsService } from './proofs.service';
import { CreateProofDto } from './dto/create-proof.dto';

@Controller('proofs')
export class ProofsController {
  constructor(private readonly proofs: ProofsService) {}

  /** Public on-chain check: GET /api/proofs/verify/0x<hash> */
  @Get('verify/:hash')
  verify(@Param('hash') hash: string) {
    return this.proofs.verify(hash);
  }

  @Get()
  @UseGuards(JwtAuthGuard)
  list(@CurrentUser() u: AuthUser) {
    return this.proofs.list(u.userId);
  }

  @Post()
  @UseGuards(JwtAuthGuard)
  create(@CurrentUser() u: AuthUser, @Body() dto: CreateProofDto) {
    return this.proofs.create(u.userId, dto);
  }

  @Get(':id')
  @UseGuards(JwtAuthGuard)
  get(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.proofs.get(u.userId, id);
  }
}
