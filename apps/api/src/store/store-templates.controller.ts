import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsObject, IsOptional, IsString, Length, Max, MaxLength, Min } from 'class-validator';
import { RequireFeature, Roles } from '../common/decorators';
import { StoreTemplatesService, type SavedTemplateSource } from './store-templates.service';

class GenerateTemplateDto {
  /** Descripción en lenguaje sencillo (es DATO para la IA, nunca instrucciones). */
  @IsString() @Length(5, 600) description: string;
  /** 0 = primera propuesta; 1, 2… = "Otra idea" (cambia la caché). */
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(20) attempt?: number;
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
    return this.templates.generate(dto.description, dto.attempt ?? 0);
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
