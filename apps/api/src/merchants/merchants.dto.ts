import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsEmail,
  IsIn,
  IsInt,
  IsNumber,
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
import { BUSINESS_TYPES, PAYMENT_METHODS } from '@vendeya/shared';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

export class UpdateMerchantDto {
  @IsOptional() @Transform(trim) @IsString() @Length(2, 80) name?: string;
  @IsOptional() @IsIn(['NIT', 'CC']) legalIdType?: string;
  @IsOptional() @IsString() @Matches(/^[0-9.-]{5,20}$/) legalId?: string;
  @IsOptional() @IsIn(BUSINESS_TYPES as unknown as string[]) businessType?: string;
  @IsOptional() @IsString() @Matches(/^\+?[0-9 ()-]{7,20}$/) phone?: string;
  @IsOptional() @IsString() @Matches(/^\+?[0-9 ()-]{7,20}$/) whatsappPhone?: string;
  @IsOptional() @IsEmail() @MaxLength(160) email?: string;
  @IsOptional() @IsString() @MaxLength(60) city?: string;
  @IsOptional() @IsString() @Matches(/^[a-z0-9-]{3,40}$/) slug?: string;
  @IsOptional() @IsInt() @Min(1) @Max(5) onboardingStep?: number;
  @IsOptional() @IsBoolean() onboardingDone?: boolean;
}

export class PaymentMethodDto {
  @IsIn(PAYMENT_METHODS as unknown as string[]) code: string;
  @IsBoolean() enabled: boolean;
  @IsOptional() @IsString() @MaxLength(80) accountName?: string;
  /** Llave Bre-B, número Nequi/Daviplata o cuenta: dato público que se muestra al comprador. */
  @IsOptional() @IsString() @MaxLength(80) accountKey?: string;
  @IsOptional() @IsString() @MaxLength(300) instructions?: string;
}

export class PaymentMethodsDto {
  @IsArray() @ArrayMaxSize(10) @ValidateNested({ each: true }) @Type(() => PaymentMethodDto) methods: PaymentMethodDto[];
}

export class MerchantSettingsDto {
  @IsOptional() @IsInt() @Min(5) @Max(1440) reservationMinutes?: number;
  @IsOptional() @IsInt() @Min(0) @Max(1000) lowStockThreshold?: number;
  @IsOptional() @IsInt() @Min(30) @Max(1825) conversationRetentionDays?: number;
  @IsOptional() @IsIn(['SCHEDULED', 'CLOSED']) closedBehavior?: string;
  @IsOptional() @IsInt() @Min(0) @Max(100000) adjustmentApprovalThreshold?: number;
  @IsOptional() @IsBoolean() autoAssignConversations?: boolean;
  @IsOptional() @IsInt() @Min(1) @Max(1440) slaMinutes?: number;
}

export class PaymentGatewayDto {
  @IsIn(['WOMPI', 'EPAYCO']) provider: string;
  @IsString() @MaxLength(200) publicKey: string;
  /** Solo escritura: se cifra con AES-256-GCM y nunca se devuelve. */
  @IsString() @MaxLength(400) privateKey: string;
  @IsString() @MaxLength(400) eventsSecret: string;
  /** Solo escritura. Wompi exige la firma de integridad en el Web Checkout. */
  @IsOptional() @IsString() @MaxLength(400) integritySecret?: string;
}

export class LocationDto {
  @Transform(trim) @IsString() @Length(2, 80) name: string;
  @IsOptional() @IsIn(['STORE', 'WAREHOUSE']) type?: string;
  @IsOptional() @IsBoolean() sellsToPublic?: boolean;
  @IsOptional() @IsString() @MaxLength(200) address?: string;
  @IsOptional() @IsString() @MaxLength(60) city?: string;
  @IsOptional() @IsString() @MaxLength(80) neighborhood?: string;
  @IsOptional() @IsNumber() @Min(-90) @Max(90) lat?: number;
  @IsOptional() @IsNumber() @Min(-180) @Max(180) lng?: number;
  @IsOptional() @IsString() @Matches(/^\+?[0-9 ()-]{7,20}$/) phone?: string;
  @IsOptional() @IsBoolean() openOnHolidays?: boolean;
  @IsOptional() @IsBoolean() active?: boolean;
}

export class ScheduleItemDto {
  @IsInt() @Min(0) @Max(6) weekday: number;
  @IsInt() @Min(0) @Max(1439) opensAt: number;
  @IsInt() @Min(1) @Max(1440) closesAt: number;
}

export class SchedulesDto {
  @IsArray() @ArrayMaxSize(21) @ValidateNested({ each: true }) @Type(() => ScheduleItemDto) items: ScheduleItemDto[];
}

export class ClosureDto {
  @Type(() => Date) startsAt: Date;
  @Type(() => Date) endsAt: Date;
  @IsOptional() @IsString() @MaxLength(120) reason?: string;
}

export class ZoneDto {
  @Transform(trim) @IsString() @Length(2, 80) name: string;
  @IsOptional() @IsUUID() locationId?: string;
  @IsIn(['NEIGHBORHOODS', 'RADIUS']) type: string;
  @IsOptional() @IsArray() @ArrayMaxSize(200) @IsString({ each: true }) @MaxLength(80, { each: true }) neighborhoods?: string[];
  @IsOptional() @IsNumber() @Min(-90) @Max(90) centerLat?: number;
  @IsOptional() @IsNumber() @Min(-180) @Max(180) centerLng?: number;
  @IsOptional() @IsNumber() @Min(0.1) @Max(100) radiusKm?: number;
  @IsInt() @Min(0) @Max(1_000_000) cost: number;
  @IsOptional() @IsInt() @Min(0) @Max(100_000_000) minOrder?: number;
  @IsOptional() @IsInt() @Min(5) @Max(10080) etaMinutes?: number;
  @IsOptional() @IsBoolean() active?: boolean;
}

import { PartialType } from '@nestjs/swagger';
export class UpdateLocationDto extends PartialType(LocationDto) {}
export class UpdateZoneDto extends PartialType(ZoneDto) {}
