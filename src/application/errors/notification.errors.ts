export class TemplateNotFoundError extends Error {
  constructor() {
    super('Template não encontrado para esta aplicação');
    this.name = 'TemplateNotFoundError';
  }
}

export class NotificationEnqueueError extends Error {
  constructor() {
    super('Não foi possível confirmar o enfileiramento da notificação');
    this.name = 'NotificationEnqueueError';
  }
}

export class NotificationIdempotencyConflictError extends Error {
  constructor() {
    super('A chave de idempotência já foi utilizada com outro conteúdo');
    this.name = 'NotificationIdempotencyConflictError';
  }
}

export class NotificationIdempotencyRaceError extends Error {
  constructor() {
    super(
      'A chave de idempotência foi utilizada por uma solicitação concorrente',
    );

    this.name = 'NotificationIdempotencyRaceError';
  }
}

export class NotificationNotFoundError extends Error {
  constructor() {
    super('Notificação não encontrada para esta aplicação');
    this.name = 'NotificationNotFoundError';
  }
}
