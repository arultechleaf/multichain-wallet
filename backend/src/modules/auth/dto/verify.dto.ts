import { IsEthereumAddress, IsString, Matches } from 'class-validator';

export class VerifyDto {
  @IsEthereumAddress() address!: string;
  @IsString() @Matches(/^0x[0-9a-fA-F]{130}$/, { message: 'signature must be a 65-byte hex string' }) signature!: string;
}
