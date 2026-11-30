import {
  Body,
  ConflictException,
  Controller,
  HttpCode,
  HttpStatus,
  Inject,
  Post,
  UseGuards,
  ValidationPipe,
} from '@nestjs/common';

import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiOperation,
  ApiSecurity,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';

import { Prisma } from '../../../generated/prisma/client';

import { ApiKeyGuard } from './api-key.guard';
import { CurrentApplication } from './decorators/current-application.decorator';
import { CreateTemplateDto } from './dto/create-template.dto';

import type { Application } from '../../../domain/application';

import { CREATE_TEMPLATE } from '../../../application/tokens/template.tokens';

import {
  CreateTemplate,
  TemplateAlreadyExistsError,
} from '../../../application/use-cases/create-template';

@ApiTags('Templates')
@ApiSecurity('api-key')
@Controller('templates')
@UseGuards(ApiKeyGuard)
export class TemplateController {
  constructor(
    @Inject(CREATE_TEMPLATE)
    private readonly createTemplate: CreateTemplate,
  ) {}

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary: 'Cadastrar um template',
    description:
      'Cadastra um template de e-mail para a aplicação autenticada. ' +
      'O template pode utilizar variáveis dinâmicas no formato {{variavel}}, ' +
      'que serão preenchidas durante o envio das notificações.',
  })
  @ApiCreatedResponse({
    description: 'Template cadastrado com sucesso.',
    schema: {
      example: {
        id: '853d0f48-2337-44a0-804c-1a7be7c44454',
        name: 'pedido_confirmado',
        subject: 'Pedido {{numero}} confirmado!',
        body: 'Olá, {{nome}}! Seu pedido {{numero}} foi confirmado.',
        createdAt: '2026-11-30T12:00:00.000Z',
      },
    },
  })
  @ApiBadRequestResponse({
    description: 'Os dados fornecidos são inválidos.',
  })
  @ApiUnauthorizedResponse({
    description: 'API Key ausente, inválida ou inativa.',
  })
  @ApiConflictResponse({
    description:
      'Já existe um template com esse nome na aplicação autenticada.',
  })
  async create(
    @Body(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    )
    dto: CreateTemplateDto,
    @CurrentApplication() application: Application,
  ) {
    try {
      const template = await this.createTemplate.execute({
        applicationId: application.id,
        name: dto.name,
        subject: dto.subject,
        body: dto.body,
      });

      return {
        id: template.id,
        name: template.name,
        subject: template.subject,
        body: template.body,
        createdAt: template.createdAt,
      };
    } catch (error) {
      if (error instanceof TemplateAlreadyExistsError) {
        throw new ConflictException(error.message);
      }

      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException(
          'Já existe um template com esse nome nesta aplicação',
        );
      }

      throw error;
    }
  }
}
