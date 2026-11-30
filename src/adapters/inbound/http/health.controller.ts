import { Controller, Get } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';

@ApiTags('Saúde da aplicação')
@Controller('health')
export class HealthController {
  @Get()
  @ApiOperation({
    summary: 'Verificar disponibilidade da API',
    description:
      'Verifica se a API Notiflow está respondendo. Não verifica dependências externas, como PostgreSQL, Redis ou SMTP.',
  })
  @ApiOkResponse({
    description: 'API respondendo normalmente.',
    schema: {
      example: {
        status: 'ok',
        service: 'notiflow',
      },
    },
  })
  check() {
    return {
      status: 'ok',
      service: 'notiflow',
    };
  }
}
