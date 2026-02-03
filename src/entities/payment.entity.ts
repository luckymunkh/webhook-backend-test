import { Entity, Column, PrimaryGeneratedColumn, CreateDateColumn, ManyToOne, JoinColumn, Index } from 'typeorm';
import { User } from './user.entity';

export enum PaymentStatus {
    PENDING = 'pending',
    SUCCEEDED = 'succeeded',
    FAILED = 'failed',
    REFUNDED = 'refunded',
}

@Entity('payments')
export class Payment {
    @PrimaryGeneratedColumn('uuid')
    id: string;

    @Column({ unique: true })
    @Index() // Critical for uniqueness
    external_payment_id: string;

    @ManyToOne(() => User)
    @JoinColumn({ name: 'user_id' })
    user: User;

    @Column({ name: 'user_id' })
    user_id: string;

    @Column('decimal')
    amount: number;

    @Column()
    currency: string;

    @Column({
        type: 'simple-enum',
        enum: PaymentStatus
    })
    status: PaymentStatus;

    @CreateDateColumn()
    created_at: Date;
}
