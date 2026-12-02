import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsDate,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { LIMITS, ORDER_CHANNELS, ORDER_STATUSES, PAYMENT_METHODS } from '@vendeya/shared';
import { PageQueryDto } from '../common/pagination';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const PHONE = /^\+?[0-9 ()-]{7,20}$/;

export class OrderItemDto {
  @IsUUID() variantId: string;
  @IsOptional() @IsUUID() saleUnitId?: string;
  @IsInt() @Min(1) @Max(LIMITS.maxQtyPerItem) quantity: number;
}

export class DeliveryDto {
  @IsIn(['DELIVERY', 'PICKUP']) type: 'DELIVERY' | 'PICKUP';
  @IsOptional() @IsUUID() zoneId?: string;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(200) address?: string;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(80) neighborhood?: string;
  @IsOptional() @IsUUID() locationId?: string;
  @IsOptional() @Type(() => Date) @IsDate() scheduledFor?: Date;
}

export class CustomerRefDto {
  @Transform(trim) @IsString() @Length(2, 80) name: string;
  @IsString() @Matches(PHONE, { message: 'Celular inválido' }) phone: string;
}

export class ConsentsDto {
  @IsIn([true], { message: 'Debes aceptar la política de tratamiento de datos' }) dataPolicy: boolean;
  @IsOptional() @IsBoolean() marketing?: boolean;
}

export class QuoteDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(LIMITS.maxItemsPerOrder) @ValidateNested({ each: true }) @Type(() => OrderItemDto) items: OrderItemDto[];
  @IsOptional() @ValidateNested() @Type(() => DeliveryDto) delivery?: DeliveryDto;
  @IsOptional() @IsString() @Matches(PHONE) phone?: string;
}

/** Cotización desde el panel/app operativa: puede usar la lista de precios del cliente. */
export class PanelQuoteDto extends QuoteDto {
  @IsOptional() @IsUUID() priceListId?: string;
  @IsOptional() @IsUUID() customerId?: string;
}

/** Pedido desde el catálogo público: el cliente NUNCA envía precios ni totales. */
export class PublicOrderDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(LIMITS.maxItemsPerOrder) @ValidateNested({ each: true }) @Type(() => OrderItemDto) items: OrderItemDto[];
  @ValidateNested() @Type(() => CustomerRefDto) customer: CustomerRefDto;
  @ValidateNested() @Type(() => DeliveryDto) delivery: DeliveryDto;
  @IsIn(PAYMENT_METHODS as unknown as string[]) paymentMethod: string;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(300) notes?: string;
  @ValidateNested() @Type(() => ConsentsDto) consents: ConsentsDto;
  @IsOptional() @IsString() @MaxLength(4096) captchaToken?: string;
}

/** Pedido creado por el comercio (mostrador, chat, preventa, WhatsApp). */
export class CreateOrderDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(200) @ValidateNested({ each: true }) @Type(() => OrderItemDto) items: OrderItemDto[];
  @IsOptional() @IsUUID() customerId?: string;
  @IsOptional() @ValidateNested() @Type(() => CustomerRefDto) customer?: CustomerRefDto;
  @ValidateNested() @Type(() => DeliveryDto) delivery: DeliveryDto;
  @IsIn(ORDER_CHANNELS as unknown as string[]) channel: string;
  @IsOptional() @IsIn(PAYMENT_METHODS as unknown as string[]) paymentMethod?: string;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(300) notes?: string;
  @IsOptional() @IsUUID() conversationId?: string;
  @IsOptional() @IsUUID() priceListId?: string;
  /** Mostrador: confirma y descuenta de inmediato. */
  @IsOptional() @IsBoolean() confirmNow?: boolean;
  /** Bolsas plásticas entregadas (opcional): el impuesto (bolsas × tarifa del año) se separa del ingreso al contabilizar. */
  @IsOptional() @IsInt() @Min(0) @Max(500) plasticBags?: number;
}

export class OrderQueryDto extends PageQueryDto {
  @IsOptional() @IsIn(ORDER_STATUSES as unknown as string[]) status?: string;
  @IsOptional() @IsIn(ORDER_CHANNELS as unknown as string[]) channel?: string;
  @IsOptional() @IsUUID() locationId?: string;
  @IsOptional() @IsUUID() customerId?: string;
  @IsOptional() @Type(() => Date) @IsDate() from?: Date;
  @IsOptional() @Type(() => Date) @IsDate() to?: Date;
}

export class TransitionDto {
  @IsIn(ORDER_STATUSES as unknown as string[]) status: string;
  @IsOptional() @IsString() @MaxLength(300) note?: string;
}

export class PaymentDto {
  @IsIn(PAYMENT_METHODS as unknown as string[]) method: string;
  @Type(() => Number) @IsInt() @Min(1) @Max(LIMITS.maxOrderTotalCOP) amount: number;
  @IsOptional() @IsString() @MaxLength(80) reference?: string;
}
