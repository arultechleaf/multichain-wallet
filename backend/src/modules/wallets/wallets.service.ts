import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { BlockchainService } from '../../blockchain/blockchain.service';
import { Wallet } from './wallet.entity';
import { CreateWalletDto } from './dto/create-wallet.dto';

@Injectable()
export class WalletsService {
  constructor(
    @InjectRepository(Wallet) private readonly repo: Repository<Wallet>,
    private readonly chain: BlockchainService,
  ) {}

  list(userId: string) {
    return this.repo.find({ where: { userId }, order: { createdAt: 'ASC' } });
  }

  async get(userId: string, id: string) {
    const w = await this.repo.findOne({ where: { id, userId } });
    if (!w) throw new NotFoundException('Wallet not found');
    return w;
  }

  async create(userId: string, dto: CreateWalletDto) {
    const address = dto.address.toLowerCase();
    if (await this.repo.findOne({ where: { userId, address, chainId: dto.chainId } })) {
      throw new ConflictException('Wallet already added for this chain');
    }
    return this.repo.save(this.repo.create({ userId, address, chainId: dto.chainId, label: dto.label ?? null }));
  }

  async remove(userId: string, id: string) {
    await this.repo.remove(await this.get(userId, id));
    return { deleted: true };
  }

  async balance(userId: string, id: string) {
    const w = await this.get(userId, id);
    const info = this.chain.chain(w.chainId);
    return { walletId: w.id, chainId: w.chainId, symbol: info.symbol, balance: await this.chain.balance(w.chainId, w.address) };
  }
}
