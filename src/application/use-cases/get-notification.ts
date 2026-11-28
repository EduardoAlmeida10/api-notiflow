import type { Notification } from '../../domain/notification';

import { NotificationNotFoundError } from '../errors/notification.errors';
import type { NotificationRepository } from '../ports/notification.repository';

export interface GetNotificationInput {
  id: string;
  applicationId: string;
}

export class GetNotification {
  constructor(
    private readonly notificationRepository: NotificationRepository,
  ) {}

  async execute(input: GetNotificationInput): Promise<Notification> {
    const notification = await this.notificationRepository.findById(
      input.id,
      input.applicationId,
    );

    if (!notification) {
      throw new NotificationNotFoundError();
    }

    return notification;
  }
}
