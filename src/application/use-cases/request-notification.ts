import type { Notification } from '../../domain/notification';

import type { TemplateRepository } from '../ports/template.repository';
import type { NotificationRepository } from '../ports/notification.repository';
import type { NotificationQueue } from '../ports/notification-queue';

import {
  NotificationEnqueueError,
  NotificationIdempotencyConflictError,
  NotificationIdempotencyRaceError,
  TemplateNotFoundError,
} from '../errors/notification.errors';

import { generateNotificationPayloadHash } from '../utils/notification-payload-hash';

export interface RequestNotificationInput {
  applicationId: string;
  templateId: string;
  recipient: string;
  data: Record<string, unknown>;
  idempotencyKey?: string;
}

export class RequestNotification {
  constructor(
    private readonly templateRepository: TemplateRepository,
    private readonly notificationRepository: NotificationRepository,
    private readonly notificationQueue: NotificationQueue,
  ) {}

  async execute(input: RequestNotificationInput): Promise<Notification> {
    const template = await this.templateRepository.findById(
      input.templateId,
      input.applicationId,
    );

    if (!template) {
      throw new TemplateNotFoundError();
    }

    const idempotencyKey = input.idempotencyKey ?? null;

    const payloadHash = idempotencyKey
      ? generateNotificationPayloadHash({
          templateId: input.templateId,
          recipient: input.recipient,
          data: input.data,
        })
      : null;

    if (idempotencyKey) {
      const existing = await this.notificationRepository.findByIdempotencyKey(
        input.applicationId,
        idempotencyKey,
      );

      if (existing) {
        if (existing.payloadHash !== payloadHash) {
          throw new NotificationIdempotencyConflictError();
        }

        return existing;
      }
    }

    let notification: Notification;

    try {
      notification = await this.notificationRepository.create({
        applicationId: input.applicationId,
        templateId: template.id,
        recipient: input.recipient,
        data: input.data,
        idempotencyKey,
        payloadHash,
      });
    } catch (error) {
      if (error instanceof NotificationIdempotencyRaceError && idempotencyKey) {
        const existing = await this.notificationRepository.findByIdempotencyKey(
          input.applicationId,
          idempotencyKey,
        );

        if (!existing) {
          throw error;
        }

        if (existing.payloadHash !== payloadHash) {
          throw new NotificationIdempotencyConflictError();
        }

        return existing;
      }

      throw error;
    }

    try {
      await this.notificationQueue.enqueue(notification.id);
    } catch {
      throw new NotificationEnqueueError();
    }

    return notification;
  }
}
