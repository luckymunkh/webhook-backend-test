import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { WebhookService } from './webhook.service';
import { WebhookController } from './webhook.controller';
import { WebhookEvent } from '../entities/webhook-event.entity';
import { User } from '../entities/user.entity';
import { Payment } from '../entities/payment.entity';
import { Subscription } from '../entities/subscription.entity';

@Module({
    imports: [TypeOrmModule.forFeature([WebhookEvent, User, Payment, Subscription])],
    providers: [WebhookService],
    controllers: [WebhookController],
})
export class WebhookModule { }
