import { generateNotificationPayloadHash } from './notification-payload-hash';

describe('generateNotificationPayloadHash', () => {
  const payload = {
    templateId: 'template-123',
    recipient: 'cliente@exemplo.com',
    data: {
      nome: 'Eduardo',
      pedido: '1234',
    },
  };

  it('gera o mesmo hash para conteúdos iguais', () => {
    const first = generateNotificationPayloadHash(payload);
    const second = generateNotificationPayloadHash(payload);

    expect(first).toBe(second);
  });

  it('ignora a ordem das propriedades dos objetos', () => {
    const first = generateNotificationPayloadHash(payload);

    const second = generateNotificationPayloadHash({
      ...payload,
      data: {
        pedido: '1234',
        nome: 'Eduardo',
      },
    });

    expect(first).toBe(second);
  });

  it('gera hashes diferentes para destinatários diferentes', () => {
    const first = generateNotificationPayloadHash(payload);

    const second = generateNotificationPayloadHash({
      ...payload,
      recipient: 'outro@exemplo.com',
    });

    expect(first).not.toBe(second);
  });

  it('gera hashes diferentes para dados diferentes', () => {
    const first = generateNotificationPayloadHash(payload);

    const second = generateNotificationPayloadHash({
      ...payload,
      data: {
        nome: 'Eduardo',
        pedido: '9999',
      },
    });

    expect(first).not.toBe(second);
  });

  it('gera hashes diferentes para templates diferentes', () => {
    const first = generateNotificationPayloadHash(payload);

    const second = generateNotificationPayloadHash({
      ...payload,
      templateId: 'outro-template',
    });

    expect(first).not.toBe(second);
  });
});
