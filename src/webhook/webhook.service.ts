import { Injectable, Logger, BadRequestException, InternalServerErrorException } from '@nestjs/common';
import { InjectRepository, InjectDataSource } from '@nestjs/typeorm';
import { Repository, DataSource } from 'typeorm';
import { WebhookEvent, WebhookStatus } from '../entities/webhook-event.entity';
import { User } from '../entities/user.entity';
import { Payment, PaymentStatus } from '../entities/payment.entity';
import { Subscription, SubscriptionStatus } from '../entities/subscription.entity';

@Injectable()
export class WebhookService {
    private readonly logger = new Logger(WebhookService.name);

    constructor(
        @InjectRepository(WebhookEvent)
        private webhookEventRepo: Repository<WebhookEvent>,
        @InjectDataSource()
        private dataSource: DataSource,
    ) { }

    async handleWebhook(body: any, headers: any): Promise<void> {
        // 1. Signature Verification (Mock)
        // In real world: verify(headers['x-signature'], body, secret)
        const signature = headers['x-signature'];
        // if (!signature) this.logger.warn('Mock: Missing signature');

        const eventId = body.id || body.data?.id || body.external_id;
        if (!eventId) {
            throw new BadRequestException('Invalid payload: missing ID');
        }

        // 2. Deduplication (fast check)
        // Try to insert the event. If it exists, check status.
        let eventRecord: WebhookEvent | null = null;
        try {
            eventRecord = this.webhookEventRepo.create({
                external_event_id: eventId,
                payload: body,
                status: WebhookStatus.PROCESSING
            });
            await this.webhookEventRepo.save(eventRecord);
        } catch (error: any) {
            // If duplicate key error (Postgres code 23505)
            if (error.code === '23505' || error.message.includes('unique')) {
                const existing = await this.webhookEventRepo.findOneBy({ external_event_id: eventId });
                if (existing && existing.status === WebhookStatus.PROCESSED) {
                    this.logger.log(`Event ${eventId} already processed.`);
                    return;
                }
                if (existing && existing.status === WebhookStatus.PROCESSING) {
                    this.logger.log(`Event ${eventId} is currently processing.`);
                    return;
                }
                // If failed previously, we retry.
                eventRecord = existing;
            } else {
                throw error;
            }
        }

        if (!eventRecord) {
            // Should not happen unless logic above is flawed
            return;
        }

        // 3. Process with Transaction
        try {
            await this.dataSource.transaction(async (manager) => {
                const paymentData = body.data?.object || body; // Simplified parsing
                const email = paymentData.email || paymentData.customer_email;
                const externalUserId = paymentData.customer;
                const externalPaymentId = paymentData.id;
                const amount = paymentData.amount;

                if (!externalPaymentId) {
                    // Not a payment event?
                    this.logger.warn('No payment ID found, skipping logic');
                    return;
                }

                // 3.1 Find or Create User
                let user = await manager.findOne(User, { where: { email } });
                if (!user) {
                    if (email) {
                        user = manager.create(User, { email, external_id: externalUserId });
                        await manager.save(user);
                        this.logger.log(`[User] Created new user: { id: ${user.id}, email: ${user.email} }`);
                    } else {
                        this.logger.error(`Event ${eventId}: No email provided in webhook`);
                        throw new Error('No email provided');
                    }
                } else {
                    this.logger.log(`[User] Found existing user: { id: ${user.id}, email: ${user.email} }`);
                }

                // 3.2 Check Payment Deduplication (at business logic level)
                const existingPayment = await manager.findOne(Payment, {
                    where: { external_payment_id: externalPaymentId },
                    lock: { mode: 'pessimistic_write' }
                });

                if (existingPayment) {
                    this.logger.log(`[Payment] Payment ${externalPaymentId} already recorded. Skipping.`);
                    return;
                }

                // 3.3 Create Payment
                const payment = manager.create(Payment, {
                    user_id: user.id,
                    external_payment_id: externalPaymentId,
                    amount: amount || 0,
                    currency: paymentData.currency || 'usd',
                    status: PaymentStatus.SUCCEEDED
                });
                await manager.save(payment);
                this.logger.log(`[Payment] Inserted payment: { id: ${payment.id}, external_id: ${externalPaymentId}, amount: ${payment.amount} }`);

                // 3.4 Update Subscription
                const subscriptionParams: any = { user_id: user.id };
                let subscription = await manager.findOne(Subscription, {
                    where: subscriptionParams,
                    lock: { mode: 'pessimistic_write' }
                });

                const planId = paymentData.metadata?.plan_id || 'default_plan';
                const newExpiresAt = new Date();
                newExpiresAt.setMonth(newExpiresAt.getMonth() + 1);

                if (subscription) {
                    const oldExpiresAt = subscription.expires_at;
                    if (subscription.expires_at > new Date()) {
                        const current = new Date(subscription.expires_at);
                        current.setMonth(current.getMonth() + 1);
                        subscription.expires_at = current;
                    } else {
                        subscription.expires_at = newExpiresAt;
                    }
                    subscription.status = SubscriptionStatus.ACTIVE;
                    await manager.save(subscription);
                    this.logger.log(`[Subscription] Updated subscription: { id: ${subscription.id}, old_expires: ${oldExpiresAt}, new_expires: ${subscription.expires_at} }`);
                } else {
                    subscription = manager.create(Subscription, {
                        user_id: user.id,
                        plan_id: planId,
                        expires_at: newExpiresAt,
                        status: SubscriptionStatus.ACTIVE
                    });
                    await manager.save(subscription);
                    this.logger.log(`[Subscription] Created subscription: { id: ${subscription.id}, user_id: ${user.id}, expires_at: ${newExpiresAt} }`);
                }
            });

            // 4. Mark Event as Processed
            await this.webhookEventRepo.update({ external_event_id: eventId }, { status: WebhookStatus.PROCESSED });
            this.logger.log(`Successfully processed event ${eventId}`);

        } catch (error: any) {
            this.logger.error(`Failed to process event ${eventId}`, error.stack);
            await this.webhookEventRepo.update({ external_event_id: eventId }, {
                status: WebhookStatus.FAILED,
                error_log: error.message
            });
            throw new InternalServerErrorException('Processing failed');
        }
    }
}
