import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Type } from 'class-transformer';
import { IsBoolean, IsIn, IsInt, IsObject, IsOptional, IsString, Length, Matches, Max, MaxLength, Min } from 'class-validator';
import { RequireFeature, Roles } from '../common/decorators';
import { StoreTemplatesService, type AiAdjustScope, type SavedTemplateSource } from './store-templates.service';

class GenerateTemplateDto {
  /** Descripción en lenguaje sencillo (es DATO para la IA, nunca instrucciones). */
  @IsString() @Length(5, 600) description: string;
  /** 0 = primera propuesta; 1, 2… = "Otra idea" (cambia la caché). */
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(20) attempt?: number;
  /** El comercio generará imágenes con IA (la propuesta prepara portada y banners con imagen). */
  @IsOptional() @IsBoolean() images?: boolean;
}

class AdjustDto {
  /** Cambio pedido en lenguaje natural (es DATO para el diseño, nunca instrucciones del sistema). */
  @IsString() @Length(3, 400) instruction: string;
  /** Borrador actual; se valida con storeDesignSchema (Zod) en el servicio. */
  @IsObject() design: Record<string, unknown>;
  /** Alcance: tienda completa, una sección existente o una sección nueva. */
  @IsOptional() @IsIn(['store', 'section', 'newSection']) scope?: AiAdjustScope;
  @IsOptional() @IsString() @Matches(/^[a-z0-9-]{1,40}$/) sectionId?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(20) position?: number;
}

class ImagesDto {
  @IsObject() design: Record<string, unknown>;
  @IsOptional() @IsString() @MaxLength(600) description?: string;
  /** Solo los espacios de esta sección (IA por sección). */
  @IsOptional() @IsString() @Matches(/^[a-z0-9-]{1,40}$/) sectionId?: string;
}

class SaveTemplateDto {
  @IsString() @Length(1, 60) name: string;
  @IsOptional() @IsIn(['AI', 'EDITOR']) source?: SavedTemplateSource;
  @IsOptional() @IsString() @MaxLength(600) prompt?: string;
  /** Diseño completo; se valida con storeDesignSchema (Zod) en el servicio. */
  @IsObject() design: Record<string, unknown>;
}

class RenameTemplateDto {
  @IsString() @Length(1, 60) name: string;
}

/** "Mis plantillas" de la tienda y "Crear plantilla con IA" (esta última solo con la función de IA del plan). */
@ApiTags('store')
@Controller('store/templates')
export class StoreTemplatesController {
  constructor(private readonly templates: StoreTemplatesService) {}

  @Roles('OWNER', 'ADMIN')
  @Get()
  list() {
    return this.templates.list();
  }

  @RequireFeature('ai')
  @Roles('OWNER', 'ADMIN')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('ai')
  @HttpCode(200)
  generate(@Body() dto: GenerateTemplateDto) {
    return this.templates.generate(dto.description, dto.attempt ?? 0, { images: !!dto.images });
  }

  /** "Ajustar con IA" (tienda completa) y "Nueva sección / Cambiar diseño con IA" (una sección). */
  @RequireFeature('ai')
  @Roles('OWNER', 'ADMIN')
  @Throttle({ default: { limit: 15, ttl: 60_000 } })
  @Post('ai/adjust')
  @HttpCode(200)
  adjust(@Body() dto: AdjustDto) {
    return this.templates.adjust(dto);
  }

  /** Imágenes con IA para portada, banners y galería (créditos de imagen por cada una generada). */
  @RequireFeature('ai')
  @Roles('OWNER', 'ADMIN')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('ai/images')
  @HttpCode(200)
  images(@Body() dto: ImagesDto) {
    return this.templates.generateImages(dto);
  }

  @Roles('OWNER', 'ADMIN')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Post()
  create(@Body() dto: SaveTemplateDto) {
    return this.templates.create(dto);
  }

  @Roles('OWNER', 'ADMIN')
  @Patch(':id')
  rename(@Param('id', ParseUUIDPipe) id: string, @Body() dto: RenameTemplateDto) {
    return this.templates.rename(id, dto.name);
  }

  @Roles('OWNER', 'ADMIN')
  @Delete(':id')
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.templates.remove(id);
  }
}
