import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';

/** A user is identified by the wallet address they signed in with. */
@Entity('users')
export class User {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column({ unique: true }) address!: string;
  @Column({ type: 'varchar', nullable: true }) nonce!: string | null;
  @Column({ type: 'varchar', nullable: true }) displayName!: string | null;
  @CreateDateColumn() createdAt!: Date;
}
