import { IsEthereumAddress, IsIn, IsNumberString, Matches } from 'class-validator';
import { CHAINS } from '../../../blockchain/chains';

export class CreateTransactionDto {
  @IsIn(CHAINS.map((c) => c.id)) chainId!: string;
  @Matches(/^0x[0-9a-fA-F]{64}$/, { message: 'hash must be a 32-byte hex string' }) hash!: string;
  @IsEthereumAddress() from!: string;
  @IsEthereumAddress() to!: string;
  @IsNumberString() value!: string;
}
