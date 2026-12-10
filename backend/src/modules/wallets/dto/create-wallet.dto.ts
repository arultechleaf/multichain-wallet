import { IsEthereumAddress, IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import { CHAINS } from '../../../blockchain/chains';

export class CreateWalletDto {
  @IsEthereumAddress() address!: string;
  @IsIn(CHAINS.map((c) => c.id)) chainId!: string;
  @IsOptional() @IsString() @MaxLength(50) label?: string;
}
