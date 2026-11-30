import { ApiProperty } from '@nestjs/swagger';
import {
  IsDefined,
  IsEmail,
  IsObject,
  IsString,
  IsUUID,
  MaxLength,
} from 'class-validator';

export class RequestNotificationDto {
  @ApiProperty({
    description:
      'Identificador UUID do template previamente cadastrado na aplicação autenticada.',
    example: '853d0f48-2337-44a0-804c-1a7be7c44454',
    format: 'uuid',
  })
  @IsUUID()
  @IsDefined()
  templateId!: string;

  @ApiProperty({
    description: 'Endereço de e-mail do destinatário da notificação.',
    example: 'cliente@example.com',
    format: 'email',
    maxLength: 254,
  })
  @IsString()
  @IsEmail()
  @MaxLength(254)
  @IsDefined()
  recipient!: string;

  @ApiProperty({
    description:
      'Objeto com os valores das variáveis utilizadas no template. As propriedades dependem do template escolhido.',
    type: 'object',
    additionalProperties: true,
    example: {
      nome: 'Eduardo',
      numero: '123',
    },
  })
  @IsDefined()
  @IsObject()
  data!: Record<string, unknown>;
}
