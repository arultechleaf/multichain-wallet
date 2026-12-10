import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

/** Public address a user watches. Private keys are never stored here. */
@Entity('wallets')
@Index(['userId', 'address', 'chainId'], { unique: true })
export class Wallet {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column() userId!: string;
  @Column() address!: string;
  @Column() chainId!: string;
  @Column({ type: 'varchar', nullable: true }) label!: string | null;
  @CreateDateColumn() createdAt!: Date;
}
