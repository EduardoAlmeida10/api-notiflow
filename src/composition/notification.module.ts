import { Module } from '@nestjs/common';

import {
  TEMPLATE_REPOSITORY,
  type TemplateRepository,
} from '../application/ports/template.repository';

import {
  NOTIFICATION_REPOSITORY,
  type NotificationRepository,
} from '../application/ports/notification.repository';

import {
  DELIVERY_ATTEMPT_REPOSITORY,
  type DeliveryAttemptRepository,
} from '../application/ports/delivery-attempt.repository';

import {
  NOTIFICATION_QUEUE,
  type NotificationQueue,
} from '../application/ports/notification-queue';

import {
  REQUEST_NOTIFICATION,
  GET_NOTIFICATION,
  GET_NOTIFICATION_ATTEMPTS,
} from '../application/tokens/notification.tokens';

import { RequestNotification } from '../application/use-cases/request-notification';
import { GetNotification } from '../application/use-cases/get-notification';
import { GetNotificationAttempts } from '../application/use-cases/get-notification-attempts';

import { NotificationController } from '../adapters/inbound/http/notification.controller';

import { AuthenticationModule } from './authentication.module';
import { PersistenceModule } from './persistence.module';
import { NotificationQueueModule } from './notification-queue.module';

@Module({
  imports: [AuthenticationModule, PersistenceModule, NotificationQueueModule],
  controllers: [NotificationController],
  providers: [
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
export class NotificationModule {}
