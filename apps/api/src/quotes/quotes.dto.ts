import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsEmail, IsIn, IsOptional, IsString, IsUUID, Length, Matches, MaxLength, ValidateNested } from 'class-validator';
import { PageQueryDto } from '../common/pagination';
import { DeliveryDto, OrderItemDto } from '../orders/orders.dto';
import { QUOTE_STATUSES } from './quote-rules';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const PHONE = /^\+?[0-9 ()-]{7,20}$/;

export class QuoteCustomerDto {
  @Transform(trim) @IsString() @Length(2, 80) name: string;
  @IsString() @Matches(PHONE, { message: 'Celular inválido' }) phone: string;
  @IsOptional() @Transform(trim) @IsEmail({}, { message: 'Correo inválido' }) @MaxLength(120) email?: string;
}

/** Cotización creada por el comercio: el cliente NUNCA envía precios ni totales (los calcula el servidor). */
export class CreateQuoteDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(200) @ValidateNested({ each: true }) @Type(() => OrderItemDto) items: OrderItemDto[];
  @IsOptional() @IsUUID() customerId?: string;
  @IsOptional() @ValidateNested() @Type(() => QuoteCustomerDto) customer?: QuoteCustomerDto;
  @IsOptional() @ValidateNested() @Type(() => DeliveryDto) delivery?: DeliveryDto;
  /** Fecha de vencimiento AAAA-MM-DD (hora de Colombia). Por defecto, 15 días. */
  @IsOptional() @IsString() @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'Fecha de vencimiento inválida' }) validUntil?: string;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(1000) notes?: string;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(2000) terms?: string;
  @IsOptional() @IsUUID() conversationId?: string;
  @IsOptional() @IsUUID() priceListId?: string;
}

export class QuoteQueryDto extends PageQueryDto {
  @IsOptional() @IsIn(QUOTE_STATUSES as unknown as string[]) status?: string;
  @IsOptional() @IsUUID() customerId?: string;
}

export class QuoteStatusDto {
  @IsIn(['SENT', 'ACCEPTED', 'REJECTED']) status: 'SENT' | 'ACCEPTED' | 'REJECTED';
}

export class ConvertQuoteDto {
  /** Si los precios cambiaron desde la cotización, el comercio confirma crear el pedido con los de hoy. */
  @IsOptional() @IsBoolean() acceptNewPrices?: boolean;
}

export class SendQuoteEmailDto {
  @IsOptional() @Transform(trim) @IsEmail({}, { message: 'Correo inválido' }) @MaxLength(120) email?: string;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(500) message?: string;
}

export class SendQuoteWhatsappDto {
  @IsOptional() @Transform(trim) @IsString() @MaxLength(500) message?: string;
}
