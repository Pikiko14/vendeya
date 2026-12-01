import { PartialType } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsDate,
  IsIn,
  IsInt,
  IsObject,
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
import { PRODUCT_STATUSES, SALE_CHANNELS, TAX_CODE_KEYS } from '@vendeya/shared';
import { PageQueryDto } from '../common/pagination';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const MAX_PRICE = 100_000_000;

export class AttributeDto {
  @Transform(trim) @IsString() @Length(1, 30) name: string;
  @IsArray() @ArrayMaxSize(30) @IsString({ each: true }) @Length(1, 30, { each: true }) values: string[];
}

export class VariantDto {
  @IsOptional() @IsUUID() id?: string;
  @IsOptional() @IsObject() attributes?: Record<string, string>;
  @IsOptional() @IsString() @Matches(/^[A-Za-z0-9._-]{1,40}$/) sku?: string;
  @IsOptional() @IsString() @Matches(/^[0-9A-Za-z-]{4,30}$/) barcode?: string;
  @IsInt() @Min(0) @Max(MAX_PRICE) price: number;
  @IsOptional() @IsInt() @Min(0) @Max(MAX_PRICE) salePrice?: number | null;
  @IsOptional() @Type(() => Date) @IsDate() saleStartsAt?: Date | null;
  @IsOptional() @Type(() => Date) @IsDate() saleEndsAt?: Date | null;
  @IsOptional() @IsInt() @Min(0) @Max(MAX_PRICE) cost?: number | null;
  @IsOptional() @IsBoolean() active?: boolean;
}

export class SaleUnitDto {
  @IsOptional() @IsUUID() id?: string;
  @Transform(trim) @IsString() @Length(1, 30) name: string;
  @IsInt() @Min(1) @Max(10_000) factor: number;
  @IsOptional() @IsInt() @Min(0) @Max(MAX_PRICE) price?: number | null;
  @IsOptional() @IsString() @Matches(/^[0-9A-Za-z-]{4,30}$/) barcode?: string;
  @IsOptional() @IsBoolean() isDefault?: boolean;
}

export class ProductDto {
  @Transform(trim) @IsString() @Length(2, 120) name: string;
  @IsOptional() @IsUUID() categoryId?: string | null;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(60) brand?: string;
  @IsOptional() @IsString() @MaxLength(4000) description?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(20) @IsString({ each: true }) @MaxLength(30, { each: true }) tags?: string[];
  @IsOptional() @IsIn(PRODUCT_STATUSES as unknown as string[]) status?: string;
  @IsOptional() @IsInt() @Min(1) @Max(365) onDemandDays?: number | null;
  @IsOptional() @Type(() => Date) @IsDate() presaleUntil?: Date | null;
  @IsOptional() @IsIn([0, 5, 8, 19]) taxRate?: number;
  /** Tratamiento tributario DIAN. Si llega, manda sobre taxRate (que se ajusta a su tarifa). */
  @IsOptional() @IsIn(TAX_CODE_KEYS as unknown as string[]) taxCode?: string;
  @IsOptional() @IsIn(['HIDE', 'SHOW', 'WAITLIST']) soldOutBehavior?: string;
  @IsOptional() @IsInt() @Min(0) @Max(10_000) lowStockThreshold?: number | null;
  @IsOptional() @IsBoolean() trackLots?: boolean;
  @IsOptional() @IsArray() @IsIn(SALE_CHANNELS as unknown as string[], { each: true }) channels?: string[];
  @IsOptional() @IsArray() @ArrayMaxSize(7) @IsInt({ each: true }) @Min(0, { each: true }) @Max(6, { each: true }) availableDays?: number[];
  @IsOptional() @IsInt() @Min(0) @Max(1439) availableFrom?: number | null;
  @IsOptional() @IsInt() @Min(1) @Max(1440) availableTo?: number | null;
  @IsOptional() @IsArray() @ArrayMaxSize(50) @IsUUID('4', { each: true }) locationIds?: string[];
  @IsOptional() @IsBoolean() featured?: boolean;
  @IsOptional() @IsArray() @ArrayMaxSize(3) @ValidateNested({ each: true }) @Type(() => AttributeDto) attributes?: AttributeDto[];
  /** Precio base para generar automáticamente las variantes de la matriz. */
  @IsOptional() @IsInt() @Min(0) @Max(MAX_PRICE) basePrice?: number;
  @IsOptional() @IsInt() @Min(0) @Max(MAX_PRICE) baseCost?: number;
  @IsOptional() @IsArray() @ArrayMaxSize(100) @ValidateNested({ each: true }) @Type(() => VariantDto) variants?: VariantDto[];
  @IsOptional() @IsArray() @ArrayMaxSize(10) @ValidateNested({ each: true }) @Type(() => SaleUnitDto) saleUnits?: SaleUnitDto[];
  /** false = crear solo las variantes enviadas (sin completar la matriz). */
  @IsOptional() @IsBoolean() generateMatrix?: boolean;
}

export class UpdateProductDto extends PartialType(ProductDto) {}

export class ProductQueryDto extends PageQueryDto {
  @IsOptional() @IsUUID() categoryId?: string;
  @IsOptional() @IsIn(PRODUCT_STATUSES as unknown as string[]) status?: string;
  @IsOptional() @IsString() @MaxLength(40) barcode?: string;
  @IsOptional() @IsIn(['name', 'createdAt', 'updatedAt']) sort?: string;
}

export class CategoryDto {
  @Transform(trim) @IsString() @Length(1, 60) name: string;
  @IsOptional() @IsUUID() parentId?: string | null;
  @IsOptional() @IsInt() @Min(0) @Max(10_000) sortOrder?: number;
}

export class PriceListDto {
  @Transform(trim) @IsString() @Length(2, 40) name: string;
  @IsString() @Matches(/^[A-Z0-9_]{2,20}$/) code: string;
}

export class PriceItemDto {
  @IsUUID() variantId: string;
  @IsInt() @Min(0) @Max(MAX_PRICE) price: number;
}

export class PricesDto {
  @IsArray() @ArrayMaxSize(1000) @ValidateNested({ each: true }) @Type(() => PriceItemDto) items: PriceItemDto[];
}

export class ReorderImagesDto {
  @IsArray() @ArrayMaxSize(20) @IsUUID('4', { each: true }) ids: string[];
}
