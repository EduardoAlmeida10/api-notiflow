# Arquitetura do Notiflow

O Notiflow é um serviço de notificações por e-mail organizado em arquitetura hexagonal (ports and adapters). A API recebe solicitações HTTP; um worker independente processa as tarefas de envio. Casos de uso dependem de contratos da aplicação, enquanto os adaptadores conectam esses contratos a PostgreSQL, Redis e SMTP.

## Visão geral

```text
Aplicação consumidora
        │ HTTP + X-API-Key
        ▼
API NestJS ──► casos de uso ──► repositórios ──► Prisma ──► PostgreSQL
                       │
                       └──► NotificationQueue ──► BullMQ / Redis
                                                       │ notificationId
                                                       ▼
                                              Worker NestJS
                                                       │
                     PostgreSQL ◄── repositórios ◄── SendNotification
                                                       │
                                               TemplateRenderer
                                                       │
                                              NotificationSender
                                                ├── Nodemailer / SMTP
                                                └── provedor simulado
```

A API é iniciada por `src/main.ts` com `AppModule`. O worker usa `src/worker.ts` e `WorkerModule`; ambos são processos independentes e compartilham PostgreSQL e Redis. O Swagger é disponibilizado pela API em `/api/docs`.

## Organização do código

| Diretório                              | Responsabilidade                                                                   |
| -------------------------------------- | ---------------------------------------------------------------------------------- |
| `src/domain/`                          | Entidades e estados de aplicações, templates, notificações e tentativas.           |
| `src/application/use-cases/`           | Autenticação, cadastro de template, solicitação, consulta e envio de notificações. |
| `src/application/ports/`               | Contratos de persistência, fila, envio e hash de API key.                          |
| `src/application/services/` e `utils/` | Preenchimento de templates e cálculo de hash do conteúdo.                          |
| `src/adapters/inbound/http/`           | Controllers, validação HTTP, guarda de autenticação e DTOs.                        |
| `src/adapters/inbound/queue/`          | Processadores BullMQ, incluindo o processador de notificações.                     |
| `src/adapters/outbound/`               | Adaptadores Prisma, BullMQ, SMTP, provedor simulado e hash de API key.             |
| `src/infrastructure/`                  | Configuração de Redis, SMTP, provedor de envio e Prisma.                           |
| `src/composition/`                     | Módulos NestJS e composição dos contratos com seus adaptadores.                    |
| `prisma/`                              | Schema e migrations do PostgreSQL.                                                 |
| `test/`                                | Testes HTTP, persistência, fila, SMTP e fluxo completo.                            |

## Autenticação e isolamento

O `ApiKeyGuard` lê `X-API-Key` e chama `AuthenticateApplication`. A chave tem formato `nf_` seguido de 64 caracteres hexadecimais minúsculos. Seu hash SHA-256 identifica uma aplicação ativa; a chave em texto puro não é armazenada pela aplicação.

Templates e notificações pertencem a uma aplicação. Os casos de uso de consulta e os repositórios recebem o ID da aplicação autenticada; uma notificação de outra aplicação é tratada como não encontrada. O worker usa uma reserva interna pelo ID da notificação, recuperando depois os dados da aplicação para consultar o template.

## Fluxo de solicitação

1. `POST /api/notifications` valida o DTO e o cabeçalho opcional `X-Idempotency-Key`.
2. `RequestNotification` procura o template na aplicação autenticada.
3. Se houver chave de idempotência, calcula um hash canônico de `templateId`, `recipient` e `data` e procura uma notificação existente para a mesma aplicação e chave.
4. Conteúdo igual retorna o registro existente; conteúdo diferente gera conflito. A restrição única no banco e o tratamento de concorrência protegem a criação simultânea.
5. Uma nova notificação é persistida como `PENDING`. O adaptador `BullmqNotificationQueue` publica uma tarefa `send-notification` na fila `notifications`, com o ID como identificador e conteúdo da tarefa.
6. A API retorna `202 Accepted` após o enfileiramento ser solicitado. A entrega ocorre posteriormente.

A chave de idempotência é opcional e tem escopo por aplicação. A validação de variáveis do template acontece no worker, não na aceitação HTTP. A idempotência da solicitação não garante entrega exatamente uma vez.

## Fluxo de envio e tentativas

1. `NotificationProcessor` recebe a tarefa e chama `SendNotification`.
2. O repositório reserva a notificação com uma atualização condicional de `PENDING` para `PROCESSING`; apenas uma reserva concorrente tem sucesso.
3. O caso de uso consulta as tentativas existentes e o template pertencente à aplicação. `TemplateRenderer` preenche assunto e corpo.
4. `NotificationSender` envia por SMTP ou usa o provedor simulado configurado no worker.
5. Em caso de sucesso, uma tentativa `SUCCESS` é registrada e a notificação passa para `SENT` com `sentAt`.
6. Em caso de falha, a tentativa registra `TEMPORARY_FAILURE` ou `PERMANENT_FAILURE`. Uma falha temporária com tentativas restantes retorna a notificação para `PENDING`; uma falha permanente ou o esgotamento do limite resulta em `FAILED`.

Os estados de notificação são `PENDING`, `PROCESSING`, `SENT` e `FAILED`. A API oferece `GET /api/notifications/:id` e `GET /api/notifications/:id/attempts`; o histórico pode estar vazio antes do processamento.

### Retry e backoff

O produtor configura no BullMQ o número total de tentativas e um backoff exponencial. Os padrões são três tentativas e 1.000 ms de espera inicial, configuráveis por `NOTIFICATION_MAX_ATTEMPTS` (1 a 20) e `NOTIFICATION_BACKOFF_MS` (1 a 3.600.000 ms). O worker recebe o limite da própria tarefa.

O adaptador SMTP classifica respostas 4xx e determinados erros de conexão como temporários. Respostas 5xx, falhas de template e erros não classificados são tratados como permanentes. O processador informa ao BullMQ que uma falha permanente não deve ser repetida.

### Provedores de envio

`EMAIL_PROVIDER=smtp` é o padrão: `NodemailerEmailSender` envia assunto e corpo como texto simples. Com `EMAIL_PROVIDER=simulated`, o modo explícito `SIMULATED_DELIVERY_MODE` define `success`, `temporary_failure` ou `permanent_failure`. O modo simulado não acessa SMTP nem entrega e-mails; em `success`, o fluxo registra `SENT` como resultado da simulação.

## Dados persistidos

O schema Prisma define quatro modelos principais:

- **Application:** nome, hash da API key e indicador de atividade.
- **Template:** assunto e corpo, vinculados à aplicação; o nome é único dentro da aplicação.
- **Notification:** destinatário, dados, status, datas e informações opcionais de idempotência; a combinação de aplicação e chave de idempotência é única.
- **DeliveryAttempt:** número sequencial, resultado, data e dados de erro de cada tentativa; o número é único por notificação.

As alterações de estrutura do banco são versionadas em `prisma/migrations`. As instruções de criação e execução estão no [README](../README.md).

## Limitações e cuidados operacionais

- A gravação da notificação e sua publicação no Redis são operações separadas, sem outbox transacional. Uma falha de conexão pode deixar o resultado da publicação incerto. Se a notificação foi gravada e a publicação falhou, repetir a mesma chave de idempotência retorna o registro existente e não garante novo enfileiramento.
- Uma interrupção após a reserva ou uma falha ao persistir o resultado pode deixar uma notificação em `PROCESSING`; não há recuperação automática implementada para esse estado.
- O SMTP pode aceitar uma mensagem antes de a confirmação chegar ao worker. Uma nova tentativa em caso de falha de conexão pode gerar duplicidade; `SENT` não confirma a entrega na caixa de entrada.
- O provedor simulado registra os mesmos estados de processamento, mas não envia mensagens. Mantenha-o restrito a ambientes de teste.
- O corpo é enviado como texto simples. O preenchimento das variáveis é literal e não realiza escape de HTML.
