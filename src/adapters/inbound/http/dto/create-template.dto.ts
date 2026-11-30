import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString, Matches, MaxLength } from 'class-validator';

export class CreateTemplateDto {
  @ApiProperty({
    description:
      'Nome único do template dentro da aplicação. Aceita apenas letras minúsculas, números e underscore.',
    example: 'pedido_confirmado',
    maxLength: 100,
    pattern: '^[a-z0-9_]+$',
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  @Matches(/^[a-z0-9_]+$/, {
    message:
      'O nome deve conter apenas letras minúsculas, números e underscore',
  })
  name!: string;

  @ApiProperty({
    description:
      'Assunto do e-mail. Pode conter variáveis dinâmicas no formato {{variavel}}.',
    example: 'Pedido {{numero}} confirmado!',
    maxLength: 200,
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  @Matches(/\S/, {
    message: 'O assunto não pode conter apenas espaços',
  })
  subject!: string;

  @ApiProperty({
    description:
      'Corpo do e-mail. Pode conter variáveis dinâmicas que serão preenchidas com os dados da notificação.',
    example: 'Olá, {{nome}}! Seu pedido {{numero}} foi confirmado.',
    maxLength: 10000,
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(10000)
  @Matches(/\S/, {
    message: 'O corpo não pode conter apenas espaços',
  })
  body!: string;
}
