import type { DeliveryAttempt } from '../../domain/delivery-attempt';

import { NotificationNotFoundError } from '../errors/notification.errors';
import type { DeliveryAttemptRepository } from '../ports/delivery-attempt.repository';
import type { NotificationRepository } from '../ports/notification.repository';

export interface GetNotificationAttemptsInput {
  notificationId: string;
  applicationId: string;
}

export class GetNotificationAttempts {
  constructor(
    private readonly notificationRepository: NotificationRepository,
    private readonly deliveryAttemptRepository: DeliveryAttemptRepository,
  ) {}

  async execute(
    input: GetNotificationAttemptsInput,
  ): Promise<DeliveryAttempt[]> {
    const notification = await this.notificationRepository.findById(
      input.notificationId,
      input.applicationId,
    );

    if (!notification) {
      throw new NotificationNotFoundError();
    }

    return this.deliveryAttemptRepository.findByNotificationId(
      notification.id,
      input.applicationId,
    );
  }
}
