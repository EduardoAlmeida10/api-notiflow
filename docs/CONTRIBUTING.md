# Contribuindo com o Notiflow

Obrigado por contribuir! Consulte o [README](../README.md) para instalar, configurar e executar o projeto e a [arquitetura](ARCHITECTURE.md) para entender as camadas e os fluxos.

## Fluxo de desenvolvimento

1. Atualize sua branch principal e crie uma branch para a tarefa:

   ```bash
   git switch main
   git pull origin main
   git switch -c feat/nome-da-funcionalidade
   ```

2. Implemente a alteração respeitando os contratos existentes. Os casos de uso devem depender das portas da aplicação, não diretamente de NestJS, Prisma, Redis, BullMQ ou SMTP.
3. Execute as verificações relevantes, faça commits pequenos e abra um Pull Request para `main`.
4. Solicite revisão e avise o outro responsável quando alterar contratos compartilhados.

Não faça push diretamente na `main`. Evite incluir alterações não relacionadas, arquivos temporários ou credenciais. O `.env` é local e não deve ser commitado.

### Nomes de branches

- `feat/descricao`: funcionalidade;
- `fix/descricao`: correção;
- `test/descricao`: testes;
- `docs/descricao`: documentação;
- `refactor/descricao`: refatoração sem mudança de comportamento.

### Mensagens de commit

Use mensagens curtas em português, preferencialmente seguindo Conventional Commits:

```text
feat: implementa adaptador de fila com BullMQ
fix: corrige tratamento de falha no envio
test: adiciona testes de processamento de notificacoes
docs: atualiza instrucoes de execucao
```

## Testes e qualidade

Antes de abrir um PR com alterações de código, execute pelo menos:

```bash
npm run build
npm run test -- --runInBand
npm run test:e2e -- --runInBand
```

Os testes de integração precisam de PostgreSQL e Redis configurados. Use serviços **exclusivos para testes**, nunca dados de produção. Execute também os testes de Redis, SMTP, fluxo completo ou provedor simulado quando forem relevantes para a alteração; os comandos e pré-requisitos estão no [README](../README.md#testes).

Ao alterar processamento assíncrono, cubra cenários de falha, reprocessamento e possíveis duplicidades. Considere os limites de confiabilidade descritos em [Arquitetura](ARCHITECTURE.md#limitações-e-cuidados-operacionais).

## Pull Requests

A descrição deve incluir:

- **Objetivo:** problema ou funcionalidade abordada;
- **Alterações:** principais mudanças;
- **Como testar:** comandos, cenários e resultados;
- **Limitações:** riscos ou verificações pendentes relevantes.

Antes de solicitar revisão, confirme que o diff contém somente o trabalho pretendido, que nenhum segredo foi incluído e que as verificações apropriadas passaram. Informe claramente qualquer teste que não tenha sido executado.
