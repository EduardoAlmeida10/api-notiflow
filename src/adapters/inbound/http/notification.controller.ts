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

import {
  ApiAcceptedResponse,
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiHeader,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiSecurity,
  ApiServiceUnavailableResponse,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';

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

@ApiTags('Notificações')
@ApiSecurity('api-key')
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
  @ApiOperation({
    summary: 'Solicitar envio de notificação',
    description:
      'Recebe uma solicitação de envio de e-mail, utilizando um template ' +
      'cadastrado na aplicação autenticada. A notificação é registrada ' +
      'e encaminhada para processamento assíncrono. ' +
      'O envio não precisa estar concluído quando a API retorna 202. ' +
      'O cabeçalho opcional X-Idempotency-Key permite evitar ' +
      'solicitações duplicadas dentro da mesma aplicação.',
  })
  @ApiHeader({
    name: 'X-Idempotency-Key',
    description:
      'Chave opcional de idempotência. Deve conter de 1 a 128 ' +
      'caracteres: letras, números, ponto, hífen ou underline. ' +
      'Repetir a mesma chave com o mesmo conteúdo retorna a ' +
      'notificação existente; com conteúdo diferente, retorna 409.',
    required: false,
    schema: {
      type: 'string',
      minLength: 1,
      maxLength: 128,
      pattern: '^[a-zA-Z0-9._-]+$',
      example: 'pedido-123',
    },
  })
  @ApiAcceptedResponse({
    description:
      'Solicitação aceita para processamento. O envio poderá ocorrer posteriormente.',
    schema: {
      example: {
        id: 'bff403de-6033-4a11-8003-9a2c132f74eb',
        status: 'PENDING',
        createdAt: '2026-11-30T12:00:00.000Z',
      },
    },
  })
  @ApiBadRequestResponse({
    description: 'Dados da notificação ou chave de idempotência inválidos.',
  })
  @ApiUnauthorizedResponse({
    description:
      'API Key ausente, inválida ou pertencente a uma aplicação inativa.',
  })
  @ApiNotFoundResponse({
    description: 'Template não encontrado para a aplicação autenticada.',
  })
  @ApiConflictResponse({
    description: 'A chave de idempotência já foi utilizada com outro conteúdo.',
  })
  @ApiServiceUnavailableResponse({
    description:
      'Não foi possível encaminhar a notificação para processamento.',
  })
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
  @ApiOperation({
    summary: 'Consultar notificação',
    description:
      'Consulta os dados e o status de uma notificação pertencente ' +
      'à aplicação autenticada. Os estados possíveis são ' +
      'PENDING, PROCESSING, SENT e FAILED.',
  })
  @ApiParam({
    name: 'id',
    description: 'Identificador UUID v4 da notificação.',
    type: String,
    format: 'uuid',
    example: 'bff403de-6033-4a11-8003-9a2c132f74eb',
  })
  @ApiOkResponse({
    description: 'Notificação encontrada.',
    schema: {
      example: {
        id: 'bff403de-6033-4a11-8003-9a2c132f74eb',
        templateId: '853d0f48-2337-44a0-804c-1a7be7c44454',
        recipient: 'cliente@example.com',
        status: 'SENT',
        createdAt: '2026-11-30T12:00:00.000Z',
        updatedAt: '2026-11-30T12:00:02.000Z',
        sentAt: '2026-11-30T12:00:02.000Z',
      },
    },
  })
  @ApiBadRequestResponse({
    description: 'O identificador informado não é um UUID v4 válido.',
  })
  @ApiUnauthorizedResponse({
    description: 'API Key ausente ou inválida.',
  })
  @ApiNotFoundResponse({
    description:
      'Notificação inexistente ou não pertencente à aplicação autenticada.',
  })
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
  @ApiOperation({
    summary: 'Consultar tentativas de envio',
    description:
      'Retorna o histórico de tentativas de envio de uma notificação ' +
      'pertencente à aplicação autenticada. Cada tentativa possui ' +
      'um número sequencial, status, data e informações de erro ' +
      'quando aplicável.',
  })
  @ApiParam({
    name: 'id',
    description: 'Identificador UUID v4 da notificação.',
    type: String,
    format: 'uuid',
    example: 'bff403de-6033-4a11-8003-9a2c132f74eb',
  })
  @ApiOkResponse({
    description:
      'Histórico de tentativas retornado. Pode ser uma lista vazia ' +
      'caso a notificação ainda não tenha sido processada.',
    schema: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: {
            type: 'string',
            format: 'uuid',
          },
          notificationId: {
            type: 'string',
            format: 'uuid',
          },
          attemptNumber: {
            type: 'integer',
          },
          status: {
            type: 'string',
            enum: ['SUCCESS', 'TEMPORARY_FAILURE', 'PERMANENT_FAILURE'],
          },
          errorCode: {
            type: 'string',
            nullable: true,
          },
          errorMessage: {
            type: 'string',
            nullable: true,
          },
          attemptedAt: {
            type: 'string',
            format: 'date-time',
          },
        },
      },
      example: [
        {
          id: '4b86508d-8d8c-48ac-ae83-731dd780c5fa',
          notificationId: 'bff403de-6033-4a11-8003-9a2c132f74eb',
          attemptNumber: 1,
          status: 'SUCCESS',
          errorCode: null,
          errorMessage: null,
          attemptedAt: '2026-11-30T12:00:02.000Z',
        },
      ],
    },
  })
  @ApiBadRequestResponse({
    description: 'O identificador informado não é um UUID v4 válido.',
  })
  @ApiUnauthorizedResponse({
    description: 'API Key ausente ou inválida.',
  })
  @ApiNotFoundResponse({
    description:
      'Notificação inexistente ou não pertencente à aplicação autenticada.',
  })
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
