# Notiflow API

O Notiflow é uma API de notificações por e-mail. Aplicações autenticadas cadastram templates, solicitam envios e consultam o status e as tentativas. Um worker processa as solicitações de forma assíncrona usando Redis e BullMQ.

Este guia explica como instalar, executar e usar o projeto. Para entender as camadas, o fluxo de processamento e as limitações, consulte [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). Para contribuir, consulte [docs/CONTRIBUTING.md](docs/CONTRIBUTING.md).

## Pré-requisitos

- Node.js compatível com Prisma 7 (recomendado Node.js 22.12 ou superior) e npm.
- PostgreSQL e Redis acessíveis pela API e pelo worker.
- Um servidor SMTP para receber os e-mails ou o provedor simulado para testar sem envio real.
- Git. Docker é opcional e pode ser usado para executar os serviços de apoio.

## Instalação

### 1. Clone e instale as dependências

```bash
git clone https://github.com/EduardoAlmeida10/api-notiflow.git
cd api-notiflow
npm ci
```

### 2. Inicie PostgreSQL, Redis e SMTP de teste

Use serviços já instalados ou, por exemplo, inicie contêineres individuais com Docker:

```bash
docker run --name notiflow-postgres -e POSTGRES_USER=notiflow -e POSTGRES_PASSWORD=notiflow -e POSTGRES_DB=notiflow -p 5432:5432 -d postgres:16
docker run --name notiflow-redis -p 6379:6379 -d redis:7
docker run --name notiflow-mailpit -p 1025:1025 -p 8025:8025 -d axllent/mailpit
```

O Mailpit recebe os e-mails localmente; sua interface fica em `http://localhost:8025`. As senhas acima são apenas exemplos de desenvolvimento. Aguarde os serviços iniciarem antes de aplicar as migrations. O repositório ainda não possui arquivo Docker Compose; esses comandos são independentes.

### 3. Configure o ambiente

Se ainda não tiver um `.env`, crie-o a partir de `.env.example`. Se o arquivo já existir, preserve suas configurações e confira as variáveis necessárias. No Windows PowerShell:

```powershell
Copy-Item .env.example .env
```

No Linux ou macOS:

```bash
cp .env.example .env
```

Edite `.env` para apontar para seus serviços. Para os contêineres do exemplo anterior, use:

```env
PORT=3000
DATABASE_URL=postgresql://notiflow:notiflow@localhost:5432/notiflow
REDIS_HOST=localhost
REDIS_PORT=6379

EMAIL_PROVIDER=smtp
SMTP_HOST=localhost
SMTP_PORT=1025
SMTP_SECURE=false
SMTP_FROM=notiflow@example.com
SMTP_USER=
SMTP_PASSWORD=

NOTIFICATION_MAX_ATTEMPTS=3
NOTIFICATION_BACKOFF_MS=1000
```

O arquivo `.env` é ignorado pelo Git: não publique senhas, API keys nem credenciais SMTP. Para outro servidor SMTP, ajuste os dados de conexão; `SMTP_USER` e `SMTP_PASSWORD` devem ser informados juntos quando houver autenticação. `SMTP_SECURE=true` usa TLS desde a conexão; com `false`, o cliente pode negociar STARTTLS se o servidor oferecer suporte.

Para testar sem SMTP, configure `EMAIL_PROVIDER=simulated` e `SIMULATED_DELIVERY_MODE=success`, `temporary_failure` ou `permanent_failure`. Reinicie o worker após alterar a configuração. **No modo `success`, o status será `SENT`, mas nenhum e-mail será enviado.** Use a simulação em ambiente de teste.

### 4. Gere o cliente Prisma e aplique as migrations

Com PostgreSQL ativo e `DATABASE_URL` configurada:

```bash
npx prisma generate
npx prisma migrate deploy
```

### 5. Inicie a API e o worker

Em terminais separados, na pasta do projeto:

```bash
npm run start:dev
```

```bash
npm run start:worker:dev
```

A API usa a porta 3000 por padrão. Acesse `http://localhost:3000/api/health` para verificar a resposta da API e `http://localhost:3000/api/docs` para consultar e experimentar os endpoints no Swagger. O endpoint de saúde não confirma a entrega de mensagens nem o estado de todos os serviços.

## Autenticação: cadastrar uma aplicação de teste

Os endpoints de templates e notificações exigem uma aplicação ativa e uma API key no cabeçalho `X-API-Key`. Atualmente não há endpoint de cadastro de aplicações; o registro precisa ser feito no banco por um administrador.

Para desenvolvimento local, gere uma chave e seu hash SHA-256:

```bash
node -e "const c=require('node:crypto'); const key='nf_'+c.randomBytes(32).toString('hex'); console.log('API key:',key); console.log('SHA-256:',c.createHash('sha256').update(key).digest('hex'))"
```

Guarde a chave: somente o hash deve ser armazenado no banco. Conecte-se ao PostgreSQL, por exemplo com `psql`, e execute o SQL abaixo substituindo `<HASH_SHA256>` pelo hash gerado:

Se estiver usando o contêiner PostgreSQL do exemplo de instalação, abra o `psql` com:

```bash
docker exec -it notiflow-postgres psql -U notiflow -d notiflow
```

```sql
INSERT INTO applications (id, name, api_key_hash, is_active, created_at, updated_at)
VALUES (gen_random_uuid(), 'Aplicacao de teste', '<HASH_SHA256>', true, NOW(), NOW());
```

A API key deve ter o prefixo `nf_` seguido por 64 caracteres hexadecimais minúsculos. Não compartilhe a chave nem use credenciais de produção em testes.

## Usando a API

Os exemplos abaixo usam `curl` com sintaxe de Bash (por exemplo, Git Bash no Windows) e uma chave de teste. Substitua os valores entre `<...>` pelos seus dados. Também é possível executar as requisições pelo Swagger, usando **Authorize** para informar a API key. Para PowerShell, há exemplos ao final desta seção.

### 1. Cadastre um template

```bash
curl -X POST http://localhost:3000/api/templates \
  -H 'Content-Type: application/json' \
  -H 'X-API-Key: <SUA_API_KEY>' \
  -d '{"name":"pedido_confirmado","subject":"Pedido {{numero}} confirmado","body":"Olá, {{nome}}! Seu pedido {{numero}} foi confirmado."}'
```

Uma resposta `201 Created` inclui o `id` do template. O nome deve ser único por aplicação e conter letras minúsculas, números ou `_`. O assunto pode ter até 200 caracteres e o corpo até 10.000.

As variáveis usam `{{nome}}` ou `{{ nome }}`; seus nomes podem conter letras, números e `_`. Os valores aceitos são texto, números finitos e booleanos; zero, `false` e texto vazio são válidos. O preenchimento é literal, sem escape de HTML. A ausência de dados é detectada pelo worker durante o processamento.

### 2. Solicite uma notificação

```bash
curl -X POST http://localhost:3000/api/notifications \
  -H 'Content-Type: application/json' \
  -H 'X-API-Key: <SUA_API_KEY>' \
  -H 'X-Idempotency-Key: pedido-123' \
  -d '{"templateId":"<ID_DO_TEMPLATE>","recipient":"cliente@example.com","data":{"nome":"Luis","numero":"123"}}'
```

A resposta `202 Accepted` inclui o `id` da notificação. Ela confirma a aceitação para processamento, não a entrega do e-mail. O cabeçalho `X-Idempotency-Key` é opcional e aceita de 1 a 128 letras, números, ponto, hífen ou `_`. Para a mesma aplicação, repetir a chave e o mesmo conteúdo retorna a notificação existente; usar a chave com conteúdo diferente retorna `409 Conflict`.

### 3. Consulte o status e as tentativas

```bash
curl -H 'X-API-Key: <SUA_API_KEY>' http://localhost:3000/api/notifications/<ID_DA_NOTIFICACAO>
curl -H 'X-API-Key: <SUA_API_KEY>' http://localhost:3000/api/notifications/<ID_DA_NOTIFICACAO>/attempts
```

As consultas retornam somente notificações da aplicação autenticada. Os estados são `PENDING`, `PROCESSING`, `SENT` e `FAILED`; `SENT` indica que o provedor aceitou o envio, não que a mensagem chegou à caixa de entrada. No provedor simulado, `SENT` não representa um envio real.

Falhas SMTP temporárias são repetidas conforme `NOTIFICATION_MAX_ATTEMPTS` e `NOTIFICATION_BACKOFF_MS`; falhas permanentes não são repetidas. Consulte os detalhes e as limitações em [Arquitetura](docs/ARCHITECTURE.md).

### Exemplo no PowerShell

Substitua a chave e, se desejar, o destinatário. Os comandos cadastram um template, enviam uma solicitação e consultam o resultado:

```powershell
$headers = @{ 'X-API-Key' = '<SUA_API_KEY>' }
$template = Invoke-RestMethod -Method Post -Uri 'http://localhost:3000/api/templates' -Headers $headers -ContentType 'application/json' -Body (@{ name = 'pedido_confirmado'; subject = 'Pedido {{numero}} confirmado'; body = 'Olá, {{nome}}! Pedido {{numero}} confirmado.' } | ConvertTo-Json)
$headers['X-Idempotency-Key'] = 'pedido-123'
$notification = Invoke-RestMethod -Method Post -Uri 'http://localhost:3000/api/notifications' -Headers $headers -ContentType 'application/json' -Body (@{ templateId = $template.id; recipient = 'cliente@example.com'; data = @{ nome = 'Luis'; numero = '123' } } | ConvertTo-Json)
Invoke-RestMethod -Uri "http://localhost:3000/api/notifications/$($notification.id)" -Headers $headers
Invoke-RestMethod -Uri "http://localhost:3000/api/notifications/$($notification.id)/attempts" -Headers $headers
```

O processamento é assíncrono: consulte novamente se a notificação ainda estiver pendente.

## Testes

Configure bancos e filas exclusivos de teste. Os comandos de integração gravam e removem dados e devem apontar para um PostgreSQL e um Redis que não contenham dados de produção. `test:e2e` necessita PostgreSQL e Redis; `test:delivery` e `test:simulated` usam ambos; `test:redis` usa Redis; `test:smtp` inicia seu próprio servidor SMTP local.

```bash
npm run build
npm run test -- --runInBand
npm run test:e2e -- --runInBand
npm run test:redis
npm run test:smtp
npm run test:delivery
npm run test:simulated
```

Para executar o teste de ponta a ponta com SMTP local, `test:delivery` cria seu próprio servidor e usa as variáveis de conexão de PostgreSQL e Redis. O comando `test:simulated` testa os três modos sem enviar e-mail real.
