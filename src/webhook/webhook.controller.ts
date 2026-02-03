import { Controller, Post, Body, Headers, HttpCode, HttpStatus, Logger } from '@nestjs/common';
import { WebhookService } from './webhook.service';

@Controller('webhook')
export class WebhookController {
    private readonly logger = new Logger(WebhookController.name);

    constructor(private readonly webhookService: WebhookService) { }

    @Post()
    @HttpCode(HttpStatus.OK)
    async handleWebhook(@Body() body: any, @Headers() headers: any) {
        this.logger.log(`Received webhook`);
        return this.webhookService.handleWebhook(body, headers);
    }
}
