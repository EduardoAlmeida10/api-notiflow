import { createHash, randomBytes, randomUUID } from 'node:crypto';

import { Module, type INestApplication } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { Test, type TestingModule } from '@nestjs/testing';
import request from 'supertest';

import {
  TEMPLATE_REPOSITORY,
  type TemplateRepository,
} from '../src/application/ports/template.repository';

import {
  NOTIFICATION_REPOSITORY,
  type NotificationRepository,
} from '../src/application/ports/notification.repository';

import {
  NOTIFICATION_QUEUE,
  type NotificationQueue,
} from '../src/application/ports/notification-queue';

import {
  GET_NOTIFICATION,
  GET_NOTIFICATION_ATTEMPTS,
  REQUEST_NOTIFICATION,
} from '../src/application/tokens/notification.tokens';
import { RequestNotification } from '../src/application/use-cases/request-notification';

import { NotificationController } from '../src/adapters/inbound/http/notification.controller';

import { AuthenticationModule } from '../src/composition/authentication.module';
import { PersistenceModule } from '../src/composition/persistence.module';
import { PrismaService } from '../src/infrastructure/prisma/prisma.service';

import { InMemoryNotificationQueue } from './doubles/in-memory-notification-queue';
import { GetNotificationAttempts } from '../src/application/use-cases/get-notification-attempts';
import {
  DELIVERY_ATTEMPT_REPOSITORY,
  DeliveryAttemptRepository,
} from '../src/application/ports/delivery-attempt.repository';
import { GetNotification } from '../src/application/use-cases/get-notification';

@Module({
  imports: [AuthenticationModule, PersistenceModule],
  controllers: [NotificationController],
  providers: [
    {
      provide: NOTIFICATION_QUEUE,
      useClass: InMemoryNotificationQueue,
    },
    {
      provide: REQUEST_NOTIFICATION,
      useFactory: (
        templateRepository: TemplateRepository,
        notificationRepository: NotificationRepository,
        notificationQueue: NotificationQueue,
      ) =>
        new RequestNotification(
          templateRepository,
          notificationRepository,
          notificationQueue,
        ),
      inject: [
        TEMPLATE_REPOSITORY,
        NOTIFICATION_REPOSITORY,
        NOTIFICATION_QUEUE,
      ],
    },
    {
      provide: GET_NOTIFICATION,
      useFactory: (notificationRepository: NotificationRepository) =>
        new GetNotification(notificationRepository),
      inject: [NOTIFICATION_REPOSITORY],
    },
    {
      provide: GET_NOTIFICATION_ATTEMPTS,
      useFactory: (
        notificationRepository: NotificationRepository,
        deliveryAttemptRepository: DeliveryAttemptRepository,
      ) =>
        new GetNotificationAttempts(
          notificationRepository,
          deliveryAttemptRepository,
        ),
      inject: [NOTIFICATION_REPOSITORY, DELIVERY_ATTEMPT_REPOSITORY],
    },
  ],
})
class NotificationTestModule {}

describe('POST /api/notifications (integração)', () => {
  let app: INestApplication;
  let moduleRef: TestingModule;
  let prisma: PrismaService;
  let queue: InMemoryNotificationQueue;

  const applicationIds: string[] = [];

  function generateApiKey(): string {
    return `nf_${randomBytes(32).toString('hex')}`;
  }

  async function createApplication() {
    const apiKey = generateApiKey();

    const apiKeyHash = createHash('sha256')
      .update(apiKey, 'utf8')
      .digest('hex');

    const application = await prisma.application.create({
      data: {
        name: `Aplicação teste ${randomUUID()}`,
        apiKeyHash,
        isActive: true,
      },
    });

    applicationIds.push(application.id);

    return { application, apiKey };
  }

  async function createTemplate(applicationId: string) {
    return prisma.template.create({
      data: {
        applicationId,
        name: `template_${randomUUID().replaceAll('-', '')}`,
        subject: 'Pedido confirmado',
        body: 'Olá, {{nome}}!',
      },
    });
  }

  beforeAll(async () => {
    moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true }),
        NotificationTestModule,
      ],
    }).compile();

    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api');

    prisma = moduleRef.get(PrismaService);
    queue = moduleRef.get<InMemoryNotificationQueue>(NOTIFICATION_QUEUE);

    await app.init();
  });

  beforeEach(() => {
    queue.clear();
  });

  afterAll(async () => {
    try {
      if (prisma && applicationIds.length > 0) {
        await prisma.$transaction(async (tx) => {
          await tx.deliveryAttempt.deleteMany({
            where: {
              notification: {
                applicationId: { in: applicationIds },
              },
            },
          });

          await tx.notification.deleteMany({
            where: {
              applicationId: { in: applicationIds },
            },
          });

          await tx.template.deleteMany({
            where: {
              applicationId: { in: applicationIds },
            },
          });

          await tx.application.deleteMany({
            where: {
              id: { in: applicationIds },
            },
          });
        });
      }
    } finally {
      if (app) {
        await app.close();
      } else {
        await moduleRef?.close();
      }
    }
  });

  // =========================================================
  // E6 — TESTES ORIGINAIS
  // =========================================================

  it('registra e enfileira uma notificação válida', async () => {
    const { application, apiKey } = await createApplication();
    const template = await createTemplate(application.id);

    const response = await request(app.getHttpServer())
      .post('/api/notifications')
      .set('X-API-Key', apiKey)
      .send({
        templateId: template.id,
        recipient: 'cliente@exemplo.com',
        data: { nome: 'Eduardo' },
      })
      .expect(202);

    expect(response.body).toMatchObject({
      id: expect.any(String),
      status: 'PENDING',
      createdAt: expect.any(String),
    });

    const persisted = await prisma.notification.findUnique({
      where: { id: response.body.id },
    });

    expect(persisted).not.toBeNull();
    expect(persisted?.applicationId).toBe(application.id);
    expect(persisted?.templateId).toBe(template.id);
    expect(persisted?.data).toEqual({ nome: 'Eduardo' });

    expect(queue.jobs).toEqual([response.body.id]);
  });

  it('rejeita solicitações sem API Key', async () => {
    await request(app.getHttpServer())
      .post('/api/notifications')
      .send({
        templateId: randomUUID(),
        recipient: 'cliente@exemplo.com',
        data: {},
      })
      .expect(401);

    expect(queue.jobs).toHaveLength(0);
  });

  it('rejeita dados inválidos', async () => {
    const { apiKey } = await createApplication();

    await request(app.getHttpServer())
      .post('/api/notifications')
      .set('X-API-Key', apiKey)
      .send({
        templateId: 'id-invalido',
        recipient: 'email-invalido',
        data: [],
      })
      .expect(400);

    expect(queue.jobs).toHaveLength(0);
  });

  it('rejeita template inexistente', async () => {
    const { apiKey } = await createApplication();

    await request(app.getHttpServer())
      .post('/api/notifications')
      .set('X-API-Key', apiKey)
      .send({
        templateId: randomUUID(),
        recipient: 'cliente@exemplo.com',
        data: {},
      })
      .expect(404);

    expect(queue.jobs).toHaveLength(0);
  });

  it('impede utilizar template de outra aplicação', async () => {
    const applicationA = await createApplication();
    const applicationB = await createApplication();

    const template = await createTemplate(applicationA.application.id);

    await request(app.getHttpServer())
      .post('/api/notifications')
      .set('X-API-Key', applicationB.apiKey)
      .send({
        templateId: template.id,
        recipient: 'cliente@exemplo.com',
        data: {},
      })
      .expect(404);

    expect(queue.jobs).toHaveLength(0);
  });

  it('retorna 503 e preserva a notificação se a fila falhar', async () => {
    const { application, apiKey } = await createApplication();
    const template = await createTemplate(application.id);

    queue.shouldFail = true;

    const response = await request(app.getHttpServer())
      .post('/api/notifications')
      .set('X-API-Key', apiKey)
      .send({
        templateId: template.id,
        recipient: 'cliente@exemplo.com',
        data: { nome: 'Eduardo' },
      })
      .expect(503);

    expect(response.body.message).toContain('Não foi possível confirmar');

    const notifications = await prisma.notification.findMany({
      where: {
        applicationId: application.id,
        templateId: template.id,
      },
    });

    expect(notifications).toHaveLength(1);
    expect(notifications[0].status).toBe('PENDING');
    expect(queue.jobs).toHaveLength(0);
  });

  // =========================================================
  // E7 — TESTES DE IDEMPOTÊNCIA
  // =========================================================

  it('retorna a mesma notificação para chave e conteúdo iguais', async () => {
    const { application, apiKey } = await createApplication();
    const template = await createTemplate(application.id);

    const payload = {
      templateId: template.id,
      recipient: 'cliente@exemplo.com',
      data: {
        nome: 'Eduardo',
        pedido: '1234',
      },
    };

    const idempotencyKey = `pedido-${randomUUID()}`;

    const first = await request(app.getHttpServer())
      .post('/api/notifications')
      .set('X-API-Key', apiKey)
      .set('X-Idempotency-Key', idempotencyKey)
      .send(payload)
      .expect(202);

    const second = await request(app.getHttpServer())
      .post('/api/notifications')
      .set('X-API-Key', apiKey)
      .set('X-Idempotency-Key', idempotencyKey)
      .send({
        ...payload,
        data: {
          pedido: '1234',
          nome: 'Eduardo',
        },
      })
      .expect(202);

    expect(second.body.id).toBe(first.body.id);

    const notifications = await prisma.notification.findMany({
      where: {
        applicationId: application.id,
        idempotencyKey,
      },
    });

    expect(notifications).toHaveLength(1);
    expect(queue.jobs).toEqual([first.body.id]);
  });

  it('retorna 409 quando a chave possui conteúdo diferente', async () => {
    const { application, apiKey } = await createApplication();
    const template = await createTemplate(application.id);

    const idempotencyKey = `pedido-${randomUUID()}`;

    const payload = {
      templateId: template.id,
      recipient: 'cliente@exemplo.com',
      data: {
        pedido: '1234',
      },
    };

    const first = await request(app.getHttpServer())
      .post('/api/notifications')
      .set('X-API-Key', apiKey)
      .set('X-Idempotency-Key', idempotencyKey)
      .send(payload)
      .expect(202);

    const response = await request(app.getHttpServer())
      .post('/api/notifications')
      .set('X-API-Key', apiKey)
      .set('X-Idempotency-Key', idempotencyKey)
      .send({
        ...payload,
        data: {
          pedido: '9999',
        },
      })
      .expect(409);

    expect(response.body.message).toContain('chave de idempotência');

    const notifications = await prisma.notification.findMany({
      where: {
        applicationId: application.id,
        idempotencyKey,
      },
    });

    expect(notifications).toHaveLength(1);
    expect(queue.jobs).toEqual([first.body.id]);
  });

  it('permite a mesma chave em aplicações diferentes', async () => {
    const appA = await createApplication();
    const appB = await createApplication();

    const templateA = await createTemplate(appA.application.id);
    const templateB = await createTemplate(appB.application.id);

    const idempotencyKey = `pedido-${randomUUID()}`;

    const first = await request(app.getHttpServer())
      .post('/api/notifications')
      .set('X-API-Key', appA.apiKey)
      .set('X-Idempotency-Key', idempotencyKey)
      .send({
        templateId: templateA.id,
        recipient: 'cliente@exemplo.com',
        data: { pedido: '1234' },
      })
      .expect(202);

    const second = await request(app.getHttpServer())
      .post('/api/notifications')
      .set('X-API-Key', appB.apiKey)
      .set('X-Idempotency-Key', idempotencyKey)
      .send({
        templateId: templateB.id,
        recipient: 'cliente@exemplo.com',
        data: { pedido: '1234' },
      })
      .expect(202);

    expect(first.body.id).not.toBe(second.body.id);

    const notifications = await prisma.notification.findMany({
      where: {
        idempotencyKey,
        applicationId: {
          in: [appA.application.id, appB.application.id],
        },
      },
    });

    expect(notifications).toHaveLength(2);

    expect(
      notifications.map((notification) => notification.applicationId).sort(),
    ).toEqual([appA.application.id, appB.application.id].sort());

    expect(queue.jobs).toHaveLength(2);
  });

  it('mantém uma única notificação em requisições simultâneas iguais', async () => {
    const { application, apiKey } = await createApplication();
    const template = await createTemplate(application.id);

    const idempotencyKey = `concorrencia-${randomUUID()}`;

    const payload = {
      templateId: template.id,
      recipient: 'cliente@exemplo.com',
      data: {
        nome: 'Eduardo',
        pedido: '1234',
      },
    };

    const [first, second] = await Promise.all([
      request(app.getHttpServer())
        .post('/api/notifications')
        .set('X-API-Key', apiKey)
        .set('X-Idempotency-Key', idempotencyKey)
        .send(payload),

      request(app.getHttpServer())
        .post('/api/notifications')
        .set('X-API-Key', apiKey)
        .set('X-Idempotency-Key', idempotencyKey)
        .send(payload),
    ]);

    expect(first.status).toBe(202);
    expect(second.status).toBe(202);

    expect(first.body.id).toBe(second.body.id);

    const notifications = await prisma.notification.findMany({
      where: {
        applicationId: application.id,
        idempotencyKey,
      },
    });

    expect(notifications).toHaveLength(1);

    expect(queue.jobs).toEqual([notifications[0].id]);
  });

  it('retorna conflito em requisições simultâneas com conteúdos diferentes', async () => {
    const { application, apiKey } = await createApplication();
    const template = await createTemplate(application.id);

    const idempotencyKey = `concorrencia-${randomUUID()}`;

    const basePayload = {
      templateId: template.id,
      recipient: 'cliente@exemplo.com',
    };

    const responses = await Promise.all([
      request(app.getHttpServer())
        .post('/api/notifications')
        .set('X-API-Key', apiKey)
        .set('X-Idempotency-Key', idempotencyKey)
        .send({
          ...basePayload,
          data: { pedido: '1234' },
        }),

      request(app.getHttpServer())
        .post('/api/notifications')
        .set('X-API-Key', apiKey)
        .set('X-Idempotency-Key', idempotencyKey)
        .send({
          ...basePayload,
          data: { pedido: '9999' },
        }),
    ]);

    const statuses = responses.map((response) => response.status).sort();

    expect(statuses).toEqual([202, 409]);

    const notifications = await prisma.notification.findMany({
      where: {
        applicationId: application.id,
        idempotencyKey,
      },
    });

    expect(notifications).toHaveLength(1);

    const successfulResponse = responses.find(
      (response) => response.status === 202,
    );

    expect(successfulResponse).toBeDefined();

    expect(successfulResponse?.body.id).toBe(notifications[0].id);

    expect(queue.jobs).toEqual([notifications[0].id]);
  });

  it('consulta os dados e o status de uma notificação', async () => {
    const { application, apiKey } = await createApplication();
    const template = await createTemplate(application.id);

    const created = await request(app.getHttpServer())
      .post('/api/notifications')
      .set('X-API-Key', apiKey)
      .send({
        templateId: template.id,
        recipient: 'cliente@exemplo.com',
        data: { nome: 'Eduardo' },
      })
      .expect(202);

    const response = await request(app.getHttpServer())
      .get(`/api/notifications/${created.body.id}`)
      .set('X-API-Key', apiKey)
      .expect(200);

    expect(response.body).toMatchObject({
      id: created.body.id,
      templateId: template.id,
      recipient: 'cliente@exemplo.com',
      status: 'PENDING',
      createdAt: expect.any(String),
      updatedAt: expect.any(String),
      sentAt: null,
    });

    expect(response.body).not.toHaveProperty('payloadHash');
    expect(response.body).not.toHaveProperty('idempotencyKey');
    expect(response.body).not.toHaveProperty('applicationId');
  });

  it('retorna lista vazia quando a notificação não possui tentativas', async () => {
    const { application, apiKey } = await createApplication();
    const template = await createTemplate(application.id);

    const created = await request(app.getHttpServer())
      .post('/api/notifications')
      .set('X-API-Key', apiKey)
      .send({
        templateId: template.id,
        recipient: 'cliente@exemplo.com',
        data: { nome: 'Eduardo' },
      })
      .expect(202);

    const response = await request(app.getHttpServer())
      .get(`/api/notifications/${created.body.id}/attempts`)
      .set('X-API-Key', apiKey)
      .expect(200);

    expect(response.body).toEqual([]);
  });

  it('consulta o histórico de tentativas em ordem crescente', async () => {
    const { application, apiKey } = await createApplication();
    const template = await createTemplate(application.id);

    const created = await request(app.getHttpServer())
      .post('/api/notifications')
      .set('X-API-Key', apiKey)
      .send({
        templateId: template.id,
        recipient: 'cliente@exemplo.com',
        data: { nome: 'Eduardo' },
      })
      .expect(202);

    const notificationId = created.body.id as string;

    // Inserimos em ordem inversa para testar a ordenação da consulta.
    await prisma.deliveryAttempt.create({
      data: {
        notificationId,
        attemptNumber: 2,
        status: 'SUCCESS',
        errorCode: null,
        errorMessage: null,
      },
    });

    await prisma.deliveryAttempt.create({
      data: {
        notificationId,
        attemptNumber: 1,
        status: 'TEMPORARY_FAILURE',
        errorCode: 'SMTP_UNAVAILABLE',
        errorMessage: 'Servidor SMTP indisponível',
      },
    });

    const response = await request(app.getHttpServer())
      .get(`/api/notifications/${notificationId}/attempts`)
      .set('X-API-Key', apiKey)
      .expect(200);

    expect(response.body).toHaveLength(2);

    expect(response.body[0]).toMatchObject({
      id: expect.any(String),
      notificationId,
      attemptNumber: 1,
      status: 'TEMPORARY_FAILURE',
      errorCode: 'SMTP_UNAVAILABLE',
      errorMessage: 'Servidor SMTP indisponível',
      attemptedAt: expect.any(String),
    });

    expect(response.body[1]).toMatchObject({
      id: expect.any(String),
      notificationId,
      attemptNumber: 2,
      status: 'SUCCESS',
      errorCode: null,
      errorMessage: null,
      attemptedAt: expect.any(String),
    });
  });

  it('rejeita UUID inválido nos endpoints de consulta', async () => {
    const { apiKey } = await createApplication();

    const paths = [
      '/api/notifications/id-invalido',
      '/api/notifications/id-invalido/attempts',
    ];

    for (const path of paths) {
      await request(app.getHttpServer())
        .get(path)
        .set('X-API-Key', apiKey)
        .expect(400);
    }
  });

  it('retorna 404 para uma notificação inexistente', async () => {
    const { apiKey } = await createApplication();
    const notificationId = randomUUID();

    const paths = [
      `/api/notifications/${notificationId}`,
      `/api/notifications/${notificationId}/attempts`,
    ];

    for (const path of paths) {
      const response = await request(app.getHttpServer())
        .get(path)
        .set('X-API-Key', apiKey)
        .expect(404);

      expect(response.body.message).toContain('Notificação não encontrada');
    }
  });

  it('impede consultar notificações e tentativas de outra aplicação', async () => {
    const appA = await createApplication();
    const appB = await createApplication();

    const template = await createTemplate(appA.application.id);

    const created = await request(app.getHttpServer())
      .post('/api/notifications')
      .set('X-API-Key', appA.apiKey)
      .send({
        templateId: template.id,
        recipient: 'cliente@exemplo.com',
        data: { nome: 'Eduardo' },
      })
      .expect(202);

    const notificationId = created.body.id as string;

    await prisma.deliveryAttempt.create({
      data: {
        notificationId,
        attemptNumber: 1,
        status: 'SUCCESS',
        errorCode: null,
        errorMessage: null,
      },
    });

    const paths = [
      `/api/notifications/${notificationId}`,
      `/api/notifications/${notificationId}/attempts`,
    ];

    // A aplicação B não pode acessar os dados da aplicação A.
    for (const path of paths) {
      await request(app.getHttpServer())
        .get(path)
        .set('X-API-Key', appB.apiKey)
        .expect(404);
    }

    // A aplicação proprietária continua podendo consultar.
    await request(app.getHttpServer())
      .get(`/api/notifications/${notificationId}`)
      .set('X-API-Key', appA.apiKey)
      .expect(200);

    const history = await request(app.getHttpServer())
      .get(`/api/notifications/${notificationId}/attempts`)
      .set('X-API-Key', appA.apiKey)
      .expect(200);

    expect(history.body).toHaveLength(1);
  });

  it('exige API Key nos dois endpoints de consulta', async () => {
    const notificationId = randomUUID();

    await request(app.getHttpServer())
      .get(`/api/notifications/${notificationId}`)
      .expect(401);

    await request(app.getHttpServer())
      .get(`/api/notifications/${notificationId}/attempts`)
      .expect(401);
  });
});
