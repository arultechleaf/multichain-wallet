import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { User } from './user.entity';
import { UpdateUserDto } from './dto/update-user.dto';

@Injectable()
export class UsersService {
  constructor(@InjectRepository(User) private readonly repo: Repository<User>) {}

  findByAddress(address: string) {
    return this.repo.findOne({ where: { address: address.toLowerCase() } });
  }

  async findOrCreate(address: string) {
    return (await this.findByAddress(address)) ?? this.repo.save(this.repo.create({ address: address.toLowerCase(), nonce: null, displayName: null }));
  }

  async findById(id: string) {
    const user = await this.repo.findOne({ where: { id } });
    if (!user) throw new NotFoundException('User not found');
    return user;
  }

  setNonce(id: string, nonce: string | null) {
    return this.repo.update(id, { nonce });
  }

  async update(id: string, dto: UpdateUserDto) {
    await this.repo.update(id, dto);
    return this.findById(id);
  }
}
