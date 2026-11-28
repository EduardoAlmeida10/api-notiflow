import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Inject,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  ServiceUnavailableException,
  UseGuards,
  ValidationPipe,
} from '@nestjs/common';

import type { Application } from '../../../domain/application';

import {
  NotificationEnqueueError,
  NotificationIdempotencyConflictError,
  NotificationNotFoundError,
  TemplateNotFoundError,
} from '../../../application/errors/notification.errors';

import {
  GET_NOTIFICATION,
  GET_NOTIFICATION_ATTEMPTS,
  REQUEST_NOTIFICATION,
} from '../../../application/tokens/notification.tokens';

import { GetNotification } from '../../../application/use-cases/get-notification';

import { GetNotificationAttempts } from '../../../application/use-cases/get-notification-attempts';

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

    @Inject(GET_NOTIFICATION)
    private readonly getNotification: GetNotification,

    @Inject(GET_NOTIFICATION_ATTEMPTS)
    private readonly getNotificationAttempts: GetNotificationAttempts,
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

  @Get(':id')
  async findById(
    @Param('id', new ParseUUIDPipe({ version: '4' }))
    id: string,

    @CurrentApplication() application: Application,
  ) {
    try {
      const notification = await this.getNotification.execute({
        id,
        applicationId: application.id,
      });

      return {
        id: notification.id,
        templateId: notification.templateId,
        recipient: notification.recipient,
        status: notification.status,
        createdAt: notification.createdAt,
        updatedAt: notification.updatedAt,
        sentAt: notification.sentAt,
      };
    } catch (error) {
      if (error instanceof NotificationNotFoundError) {
        throw new NotFoundException(error.message);
      }

      throw error;
    }
  }

  @Get(':id/attempts')
  async findAttempts(
    @Param('id', new ParseUUIDPipe({ version: '4' }))
    id: string,

    @CurrentApplication() application: Application,
  ) {
    try {
      const attempts = await this.getNotificationAttempts.execute({
        notificationId: id,
        applicationId: application.id,
      });

      return attempts.map((attempt) => ({
        id: attempt.id,
        notificationId: attempt.notificationId,
        attemptNumber: attempt.attemptNumber,
        status: attempt.status,
        errorCode: attempt.errorCode,
        errorMessage: attempt.errorMessage,
        attemptedAt: attempt.attemptedAt,
      }));
    } catch (error) {
      if (error instanceof NotificationNotFoundError) {
        throw new NotFoundException(error.message);
      }

      throw error;
    }
  }
}
