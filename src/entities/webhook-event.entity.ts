import { Entity, Column, PrimaryGeneratedColumn, CreateDateColumn, Index } from 'typeorm';

export enum WebhookStatus {
    RECEIVED = 'received',
    PROCESSING = 'processing',
    PROCESSED = 'processed',
    FAILED = 'failed',
}

@Entity('webhook_events')
export class WebhookEvent {
    @PrimaryGeneratedColumn('uuid')
    id: string;

    @Column({ unique: true })
    @Index() // Critical for deduplication
    external_event_id: string;

    @Column('simple-json', { nullable: true }) // 'simple-json' checks basic JSON support, 'jsonb' for postgres
    payload: any;

    @Column({
        type: 'simple-enum',
        enum: WebhookStatus,
        default: WebhookStatus.RECEIVED
    })
    status: WebhookStatus;

    @Column({ type: 'text', nullable: true })
    error_log: string;

    @CreateDateColumn()
    created_at: Date;
}
