import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Headers,
  HttpCode,
  HttpStatus,
  Inject,
  NotFoundException,
  Post,
  ServiceUnavailableException,
  UseGuards,
  ValidationPipe,
} from '@nestjs/common';

import type { Application } from '../../../domain/application';

import {
  NotificationEnqueueError,
  NotificationIdempotencyConflictError,
  TemplateNotFoundError,
} from '../../../application/errors/notification.errors';

import { REQUEST_NOTIFICATION } from '../../../application/tokens/notification.tokens';
import { RequestNotification } from '../../../application/use-cases/request-notification';

import { ApiKeyGuard } from './api-key.guard';
import { CurrentApplication } from './decorators/current-application.decorator';
import { RequestNotificationDto } from './dto/request-notification.dto';

@Controller('notifications')
@UseGuards(ApiKeyGuard)
export class NotificationController {
  constructor(
    @Inject(REQUEST_NOTIFICATION)
    private readonly requestNotification: RequestNotification,
  ) {}

  @Post()
  @HttpCode(HttpStatus.ACCEPTED)
  async create(
    @Body(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    )
    dto: RequestNotificationDto,
    @CurrentApplication() application: Application,
    @Headers('x-idempotency-key')
    idempotencyKey?: string,
  ) {
    if (idempotencyKey !== undefined) {
      const validKey = /^[a-zA-Z0-9._-]{1,128}$/.test(idempotencyKey);

      if (!validKey) {
        throw new BadRequestException(
          'X-Idempotency-Key deve conter de 1 a 128 caracteres: letras, números, ponto, hífen ou underline',
        );
      }
    }

    try {
      const notification = await this.requestNotification.execute({
        applicationId: application.id,
        templateId: dto.templateId,
        recipient: dto.recipient,
        data: dto.data,
        idempotencyKey,
      });

      return {
        id: notification.id,
        status: notification.status,
        createdAt: notification.createdAt,
      };
    } catch (error) {
      if (error instanceof TemplateNotFoundError) {
        throw new NotFoundException(error.message);
      }

      if (error instanceof NotificationIdempotencyConflictError) {
        throw new ConflictException(error.message);
      }

      if (error instanceof NotificationEnqueueError) {
        throw new ServiceUnavailableException(error.message);
      }

      throw error;
    }
  }
}
