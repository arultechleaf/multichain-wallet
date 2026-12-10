import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { BlockchainService } from '../../blockchain/blockchain.service';
import { Proof } from './proof.entity';
import { CreateProofDto } from './dto/create-proof.dto';

@Injectable()
export class ProofsService {
  constructor(
    @InjectRepository(Proof) private readonly repo: Repository<Proof>,
    private readonly chain: BlockchainService,
  ) {}

  list(userId: string) {
    return this.repo.find({ where: { userId }, order: { createdAt: 'DESC' } });
  }

  create(userId: string, dto: CreateProofDto) {
    return this.repo.save(this.repo.create({ userId, hash: dto.hash.toLowerCase(), label: dto.label ?? null, txHash: dto.txHash ?? null }));
  }

  async get(userId: string, id: string) {
    const p = await this.repo.findOne({ where: { id, userId } });
    if (!p) throw new NotFoundException('Proof not found');
    return p;
  }

  /** Public: anyone can check whether a hash is anchored on-chain. */
  verify(hash: string) {
    return this.chain.verifyProof(hash);
  }
}
