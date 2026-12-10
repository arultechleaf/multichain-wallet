import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';

/**
 * A document hash the user wants to prove existed. The app anchors it on-chain
 * (ProofChainRegistry.anchor) and reports the tx here.
 */
@Entity('proofs')
export class Proof {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column() userId!: string;
  @Column() hash!: string;
  @Column({ type: 'varchar', nullable: true }) label!: string | null;
  @Column({ type: 'varchar', nullable: true }) txHash!: string | null;
  @CreateDateColumn() createdAt!: Date;
}
