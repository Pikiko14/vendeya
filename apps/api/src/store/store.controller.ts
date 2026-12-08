import { BadRequestException, Body, Controller, Delete, Get, Header, HttpCode, NotFoundException, Param, Post, Put, Query, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiTags } from '@nestjs/swagger';
import { SkipThrottle, Throttle } from '@nestjs/throttler';
import { Transform, Type } from 'class-transformer';
import { IsBoolean, IsIn, IsInt, IsNumber, IsOptional, IsString, IsUUID, Length, Matches, Max, MaxLength, Min } from 'class-validator';
import { Public, RequireFeature, Roles } from '../common/decorators';
import { AvailabilityService } from '../availability/availability.service';
import { uploadOptions } from '../products/products.controller';
import { PublicCatalogService } from './public-catalog.service';
import { StoreService } from './store.service';

class DomainDto {
  @IsOptional() @IsString() @MaxLength(253) domain: string | null;
}

class CheckDto {
  @IsUUID() variantId: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100000) quantity?: number;
  @IsIn(['CATALOG', 'BOT', 'B2B']) channel: 'CATALOG' | 'BOT' | 'B2B';
  @IsOptional() @IsUUID() locationId?: string;
  @IsOptional() @IsUUID() zoneId?: string;
  @IsOptional() @IsString() @MaxLength(80) neighborhood?: string;
}

class PublicProductsQuery {
  @IsOptional() @IsString() @MaxLength(80) q?: string;
  @IsOptional() @IsString() @Matches(/^[a-z0-9-]{1,60}$/) category?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(500) page?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(60) pageSize?: number;
  @IsOptional() @Transform(({ value }) => value === 'true' || value === true) @IsBoolean() featured?: boolean;
  @IsOptional() @Transform(({ value }) => value === 'true' || value === true) @IsBoolean() offers?: boolean;
  /** Productos elegidos de una sección (ids separados por coma, en orden). */
  @IsOptional() @IsString() @Matches(/^[0-9a-f-]{36}(,[0-9a-f-]{36}){0,23}$/i) ids?: string;
}

class EventDto {
  @IsIn(['VISIT', 'ADD_TO_CART', 'CHECKOUT']) type: 'VISIT' | 'ADD_TO_CART' | 'CHECKOUT';
}

class WaitlistDto {
  @IsUUID() productId: string;
  @IsOptional() @IsUUID() variantId?: string;
  @IsString() @Matches(/^\+?[0-9 ()-]{7,20}$/) phone: string;
  @IsOptional() @IsString() @Length(2, 80) name?: string;
  @IsIn([true], { message: 'Debes aceptar la política de datos' }) dataPolicy: boolean;
}

@ApiTags('store')
@Controller()
export class StoreController {
  constructor(
    private readonly store: StoreService,
    private readonly availability: AvailabilityService,
  ) {}

  @Get('store/theme')
  theme() {
    return this.store.getTheme();
  }

  @Roles('OWNER', 'ADMIN')
  @Put('store/theme')
  setTheme(@Body() body: Record<string, unknown>) {
    return this.store.setTheme(body);
  }

  @Get('store/page')
  page() {
    return this.store.getPage();
  }

  @Roles('OWNER', 'ADMIN')
  @Put('store/page')
  setPage(@Body() body: Record<string, unknown>) {
    return this.store.setPage(body);
  }

  // ── Editor visual: borrador (autoguardado) → publicar. Validación completa con Zod en el servicio. ──

  @Roles('OWNER', 'ADMIN')
  @Get('store/design')
  design() {
    return this.store.getDesign();
  }

  @Roles('OWNER', 'ADMIN')
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  @Put('store/design/draft')
  saveDraft(@Body() body: Record<string, unknown>) {
    return this.store.saveDraft(body);
  }

  @Roles('OWNER', 'ADMIN')
  @Delete('store/design/draft')
  discardDraft() {
    return this.store.discardDraft();
  }

  /** Valida el CSS personalizado (errores por línea). Pro y Distribuidor. */
  @Roles('OWNER', 'ADMIN')
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  @Post('store/custom-css/validate')
  @HttpCode(200)
  validateCss(@Body() body: Record<string, unknown>) {
    return this.store.checkCss(body?.source);
  }

  /** Interruptor rápido del CSS publicado (desactivar no requiere plan). */
  @Roles('OWNER', 'ADMIN')
  @Put('store/custom-css/enabled')
  setCssEnabled(@Body() body: Record<string, unknown>) {
    if (typeof body?.enabled !== 'boolean') throw new BadRequestException('enabled debe ser true o false');
    return this.store.setCssEnabled(body.enabled);
  }

  @Roles('OWNER', 'ADMIN')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Post('store/design/publish')
  @HttpCode(200)
  publish(@Body() body: Record<string, unknown>) {
    return this.store.publish(body);
  }

  @Roles('OWNER', 'ADMIN')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Post('store/media')
  @UseInterceptors(FileInterceptor('file', uploadOptions(5 * 1024 * 1024)))
  media(@UploadedFile() file?: Express.Multer.File) {
    if (!file) throw new BadRequestException('Adjunta una imagen');
    return this.store.uploadMedia(file.buffer);
  }

  @Roles('OWNER', 'ADMIN')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('store/logo')
  @UseInterceptors(FileInterceptor('file', uploadOptions(5 * 1024 * 1024)))
  logo(@UploadedFile() file?: Express.Multer.File) {
    if (!file) throw new BadRequestException('Adjunta una imagen');
    return this.store.uploadLogo(file.buffer);
  }

  @RequireFeature('customDomain')
  @Get('store/domain')
  domain() {
    return this.store.domainStatus();
  }

  @Roles('OWNER')
  @RequireFeature('customDomain')
  @Put('store/domain')
  setDomain(@Body() dto: DomainDto) {
    return this.store.setDomain(dto.domain);
  }

  @Roles('OWNER', 'ADMIN')
  @RequireFeature('customDomain')
  @Throttle({ default: { limit: 10, ttl: 600_000 } })
  @Post('store/domain/verify')
  verify() {
    return this.store.verifyDomain();
  }

  /** "¿Se puede vender X, aquí y ahora?" (panel, bot, preventa). */
  @Get('availability/check')
  check(@Query() q: CheckDto) {
    return this.availability.canSell(q);
  }
}

/** API pública del catálogo (sin login). Rate limit estricto por IP. */
@ApiTags('public')
@Public()
@Throttle({ default: { limit: 180, ttl: 60_000 } })
@Controller('public')
export class PublicStoreController {
  constructor(private readonly catalog: PublicCatalogService) {}

  /** Tiendas públicas para el sitemap del dominio principal (solo slug y fecha). */
  @Get('stores-sitemap')
  storesSitemap() {
    return this.catalog.storesSitemap();
  }

  @Get('stores/:slug')
  info(@Param('slug') slug: string) {
    return this.catalog.info(slug);
  }

  @Get('stores/:slug/products')
  products(@Param('slug') slug: string, @Query() q: PublicProductsQuery) {
    return this.catalog.products(slug, q);
  }

  @Get('stores/:slug/products/:productSlug')
  product(@Param('slug') slug: string, @Param('productSlug') productSlug: string) {
    return this.catalog.product(slug, productSlug);
  }

  @Get('stores/:slug/sitemap')
  sitemap(@Param('slug') slug: string) {
    return this.catalog.sitemap(slug);
  }

  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Post('stores/:slug/events')
  @HttpCode(204)
  event(@Param('slug') slug: string, @Body() dto: EventDto) {
    return this.catalog.track(slug, dto.type);
  }

  @Throttle({ default: { limit: 5, ttl: 600_000 } })
  @Post('stores/:slug/waitlist')
  waitlist(@Param('slug') slug: string, @Body() dto: WaitlistDto) {
    return this.catalog.waitlist(slug, dto);
  }

  @Get('resolve')
  async resolve(@Query('host') host: string) {
    if (!host || host.length > 253) throw new NotFoundException();
    const ref = await this.catalog.resolveHost(host);
    return { slug: ref.slug };
  }

  /** Caddy on_demand_tls ask: 200 solo si el dominio está verificado en la base. */
  @SkipThrottle()
  @Get('domains/ask')
  @Header('Cache-Control', 'no-store')
  async ask(@Query('domain') domain: string) {
    if (!domain || !(await this.catalog.domainAllowed(domain))) throw new NotFoundException();
    return 'ok';
  }
}
