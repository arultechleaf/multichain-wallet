import { IsOptional, IsString, Matches, MaxLength } from 'class-validator';

export class CreateProofDto {
  @Matches(/^0x[0-9a-fA-F]{64}$/, { message: 'hash must be a bytes32 hex string' }) hash!: string;
  @IsOptional() @IsString() @MaxLength(100) label?: string;
  @IsOptional() @Matches(/^0x[0-9a-fA-F]{64}$/) txHash?: string;
}
