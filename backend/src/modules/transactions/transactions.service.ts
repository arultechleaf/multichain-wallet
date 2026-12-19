import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { BlockchainService } from '../../blockchain/blockchain.service';
import { Transaction } from './transaction.entity';
import { CreateTransactionDto } from './dto/create-transaction.dto';

@Injectable()
export class TransactionsService {
  constructor(
    @InjectRepository(Transaction) private readonly repo: Repository<Transaction>,
    private readonly chain: BlockchainService,
  ) {}

  list(userId: string) {
    return this.repo.find({ where: { userId }, order: { createdAt: 'DESC' }, take: 100 });
  }

  async create(userId: string, dto: CreateTransactionDto) {
    const hash = dto.hash.toLowerCase();
    const existing = await this.repo.findOne({ where: { chainId: dto.chainId, hash } });
    if (existing?.userId === userId) return existing; // a client retry: same answer, no duplicate
    if (existing) throw new ConflictException('Transaction already recorded');
    return this.repo.save(this.repo.create({ ...dto, hash, from: dto.from.toLowerCase(), to: dto.to.toLowerCase(), userId, status: 'pending' }));
  }

  /** Re-reads the status from the chain and stores it. */
  async refresh(userId: string, id: string) {
    const tx = await this.repo.findOne({ where: { id, userId } });
    if (!tx) throw new NotFoundException('Transaction not found');
    tx.status = await this.chain.txStatus(tx.chainId, tx.hash);
    return this.repo.save(tx);
  }
}
