import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

export type TxStatus = 'pending' | 'confirmed' | 'failed' | 'not_found';

/** A transaction the app broadcast (signed on-device) and reported here for history. */
@Entity('transactions')
@Index(['chainId', 'hash'], { unique: true })
export class Transaction {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column() userId!: string;
  @Column() chainId!: string;
  @Column() hash!: string;
  @Column() from!: string;
  @Column() to!: string;
  @Column() value!: string;
  @Column({ type: 'varchar', default: 'pending' }) status!: TxStatus;
  @CreateDateColumn() createdAt!: Date;
  @UpdateDateColumn() updatedAt!: Date;
}
