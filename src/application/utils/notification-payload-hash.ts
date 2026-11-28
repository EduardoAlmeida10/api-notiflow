import { createHash } from 'node:crypto';

export interface NotificationPayload {
  templateId: string;
  recipient: string;
  data: Record<string, unknown>;
}

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(canonicalize);
  }

  if (value !== null && typeof value === 'object') {
    const object = value as Record<string, unknown>;

    return Object.fromEntries(
      Object.keys(object)
        .sort()
        .map((key) => [key, canonicalize(object[key])]),
    );
  }

  return value;
}

export function generateNotificationPayloadHash(
  payload: NotificationPayload,
): string {
  const canonicalPayload = canonicalize({
    templateId: payload.templateId,
    recipient: payload.recipient,
    data: payload.data,
  });

  const serialized = JSON.stringify(canonicalPayload);

  return createHash('sha256').update(serialized).digest('hex');
}
