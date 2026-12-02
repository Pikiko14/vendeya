import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsDate,
  IsEmail,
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
  NotEquals,
  ValidateNested,
} from 'class-validator';
import { PageQueryDto } from '../common/pagination';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const MAX_QTY = 1_000_000;

export class StockQueryDto extends PageQueryDto {
  @IsOptional() @IsUUID() locationId?: string;
  @IsOptional() @IsIn(['true', 'false']) lowOnly?: string;
}

export class MovementQueryDto extends PageQueryDto {
  @IsOptional() @IsUUID() variantId?: string;
  @IsOptional() @IsUUID() locationId?: string;
  @IsOptional() @IsString() @MaxLength(20) type?: string;
  @IsOptional() @Type(() => Date) @IsDate() from?: Date;
  @IsOptional() @Type(() => Date) @IsDate() to?: Date;
}

export class MinStockDto {
  @IsInt() @Min(0) @Max(MAX_QTY) minStock: number;
}

export class SupplierDto {
  @Transform(trim) @IsString() @Length(2, 80) name: string;
  @IsOptional() @IsString() @Matches(/^[0-9.-]{5,20}$/) nit?: string;
  @IsOptional() @IsString() @Matches(/^\+?[0-9 ()-]{7,20}$/) phone?: string;
  @IsOptional() @IsEmail() @MaxLength(160) email?: string;
}

export class EntryItemDto {
  @IsUUID() variantId: string;
  @IsInt() @Min(1) @Max(MAX_QTY) quantity: number;
  @IsInt() @Min(0) @Max(100_000_000) unitCost: number;
  @IsOptional() @IsString() @MaxLength(40) lot?: string;
  @IsOptional() @Type(() => Date) @IsDate() expiresAt?: Date;
}

export class EntryDto {
  @IsUUID() locationId: string;
  @IsOptional() @IsUUID() supplierId?: string;
  @IsOptional() @IsString() @MaxLength(60) reference?: string;
  @IsOptional() @IsString() @MaxLength(300) notes?: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(500) @ValidateNested({ each: true }) @Type(() => EntryItemDto) items: EntryItemDto[];
}

export class AdjustmentDto {
  @IsUUID() locationId: string;
  @IsUUID() variantId: string;
  /** Delta con signo (+ entra, − sale). */
  @IsInt() @NotEquals(0) @Min(-MAX_QTY) @Max(MAX_QTY) quantity: number;
  /** ADJUSTMENT (conteo o corrección) | WASTE (merma) | INITIAL (inventario inicial: saldos con los que empiezas). */
  @IsIn(['ADJUSTMENT', 'WASTE', 'INITIAL']) type: string;
  @Transform(trim) @IsString() @Length(3, 200) reason: string;
  /** Costo por unidad de lo que entra (inventario inicial o sobrante). Si no viene, el del producto. */
  @IsOptional() @IsInt() @Min(0) @Max(1_000_000_000) unitCost?: number;
}

export class TransferItemDto {
  @IsUUID() variantId: string;
  @IsInt() @Min(1) @Max(MAX_QTY) quantity: number;
}

export class TransferDto {
  @IsUUID() fromLocationId: string;
  @IsUUID() toLocationId: string;
  @IsOptional() @IsString() @MaxLength(300) notes?: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(500) @ValidateNested({ each: true }) @Type(() => TransferItemDto) items: TransferItemDto[];
}

export class CountCreateDto {
  @IsUUID() locationId: string;
  @IsOptional() @IsArray() @ArrayMaxSize(5000) @IsUUID('4', { each: true }) variantIds?: string[];
  @IsOptional() @IsString() @MaxLength(300) notes?: string;
}

export class CountItemDto {
  @IsUUID() variantId: string;
  @IsInt() @Min(0) @Max(MAX_QTY) counted: number;
}

export class CountItemsDto {
  @IsArray() @ArrayMaxSize(5000) @ValidateNested({ each: true }) @Type(() => CountItemDto) items: CountItemDto[];
}
