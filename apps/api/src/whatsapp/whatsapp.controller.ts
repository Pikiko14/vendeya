import { BadRequestException, Body, Controller, Delete, ForbiddenException, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query, Req, Res } from '@nestjs/common';
import { ApiExcludeEndpoint, ApiTags } from '@nestjs/swagger';
import { SkipThrottle, Throttle } from '@nestjs/throttler';
import { Transform } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsIn, IsOptional, IsString, IsUUID, Length, Matches, MaxLength, ValidateIf } from 'class-validator';
import type { Request, Response } from 'express';
import { Public, RequireFeature, RequireVerifiedEmail, Roles } from '../common/decorators';
import { QUEUES, QueueService } from '../common/queues';
import { env } from '../config/env';
import { RedisService } from '../common/redis.service';
import { normalizeColombianPhone } from '@vendeya/shared';
import { ChatService } from '../chat/chat.service';
import { MetaWebhookService } from './meta-webhook.service';
import { WaUsageService } from './wa-usage.service';
import { BAILEYS_RISK_TEXT, WhatsappService } from './whatsapp.service';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

class BaileysDto {
  @Transform(trim) @IsString() @Length(2, 60) name: string;
  @IsOptional() @IsUUID() locationId?: string;
  @IsBoolean() acceptRisk: boolean;
}

class EmbeddedSignupDto {
  @IsString() @Length(4, 2000) code: string;
  @IsString() @Matches(/^\d{5,25}$/) phoneNumberId: string;
  @IsString() @Matches(/^\d{5,25}$/) wabaId: string;
  @IsOptional() @IsString() @Matches(/^\+?[0-9 ()-]{7,20}$/) phoneNumber?: string;
  @IsOptional() @IsString() @Length(2, 60) name?: string;
  @IsOptional() @IsUUID() locationId?: string;
}

class UpdateChannelDto {
  @IsOptional() @IsString() @Length(2, 60) name?: string;
  /** null = todas las sedes. */
  @IsOptional() @ValidateIf((_o, v) => v !== null) @IsUUID() locationId?: string | null;
}

class ManualCloudDto {
  @IsString() @Matches(/^\d{5,25}$/) phoneNumberId: string;
  @IsString() @Matches(/^\d{5,25}$/) wabaId: string;
  /** Solo escritura: se cifra con AES-256-GCM y nunca se devuelve. */
  @IsString() @Length(20, 1000) accessToken: string;
  @IsOptional() @IsString() @Matches(/^\+?[0-9 ()-]{7,20}$/) phoneNumber?: string;
  @IsOptional() @IsString() @Length(2, 60) name?: string;
  @IsOptional() @IsUUID() locationId?: string;
}

class TemplateDto {
  @IsString() @Matches(/^[a-z0-9_]{3,60}$/, { message: 'Nombre: minúsculas, números y guion bajo' }) name: string;
  @IsIn(['UTILITY', 'MARKETING']) category: string;
  @IsOptional() @IsIn(['es', 'es_CO', 'es_ES', 'en_US']) language?: string;
  @IsString() @Length(5, 1024) body: string;
  @IsOptional() @IsArray() @ArrayMaxSize(3) buttons?: Array<Record<string, unknown>>;
  @IsOptional() @IsUUID() channelId?: string;
}

class SimulateInboundDto {
  @IsString() @Matches(/^\+?[0-9 ()-]{7,20}$/) from: string;
  @IsOptional() @IsString() @MaxLength(80) name?: string;
  @IsString() @Length(1, 2000) text: string;
}

@ApiTags('whatsapp')
@Controller('whatsapp')
export class WhatsappController {
  constructor(
    private readonly wa: WhatsappService,
    private readonly usage: WaUsageService,
    private readonly chat: ChatService,
    private readonly redis: RedisService,
  ) {}

  @Get('channels')
  channels() {
    return this.wa.channels();
  }

  @Get('risk-notice')
  risk() {
    return { text: BAILEYS_RISK_TEXT };
  }

  @Roles('OWNER', 'ADMIN')
  @RequireVerifiedEmail()
  @RequireFeature('whatsappBaileys')
  @Post('channels/baileys')
  createBaileys(@Body() dto: BaileysDto) {
    return this.wa.createBaileys(dto);
  }

  @Roles('OWNER', 'ADMIN')
  @RequireVerifiedEmail()
  @Throttle({ default: { limit: 10, ttl: 600_000 } })
  @Post('channels/:id/connect')
  connect(@Param('id', ParseUUIDPipe) id: string) {
    return this.wa.connect(id);
  }

  @Roles('OWNER', 'ADMIN')
  @Post('channels/:id/disconnect')
  disconnect(@Param('id', ParseUUIDPipe) id: string, @Query('logout') logout?: string) {
    return this.wa.disconnect(id, logout === 'true');
  }

  /** Editar la conexión sin eliminarla (nombre y sede). El token de Meta se actualiza con cloud/manual. */
  @Roles('OWNER', 'ADMIN')
  @Patch('channels/:id')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateChannelDto) {
    return this.wa.updateChannel(id, dto);
  }

  @Roles('OWNER')
  @Delete('channels/:id')
  @HttpCode(204)
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.wa.remove(id);
  }

  @Roles('OWNER', 'ADMIN')
  @RequireVerifiedEmail()
  @RequireFeature('whatsappCloud')
  @Post('cloud/embedded-signup')
  embedded(@Body() dto: EmbeddedSignupDto) {
    return this.wa.embeddedSignup(dto);
  }

  @Roles('OWNER')
  @RequireVerifiedEmail()
  @RequireFeature('whatsappCloud')
  @Post('cloud/manual')
  manual(@Body() dto: ManualCloudDto) {
    return this.wa.manualCloud(dto);
  }

  @Get('cloud/config')
  cloudConfig() {
    // Datos públicos para lanzar Embedded Signup desde el panel (nunca secretos).
    return { appId: env().META_APP_ID ?? null, configId: env().META_CONFIG_ID ?? null, mode: env().META_MODE, graphVersion: env().META_GRAPH_VERSION };
  }

  @RequireFeature('whatsappCloud')
  @Get('templates')
  templates() {
    return this.wa.templates();
  }

  @Roles('OWNER', 'ADMIN')
  @RequireFeature('whatsappCloud')
  @Post('templates')
  createTemplate(@Body() dto: TemplateDto) {
    return this.wa.createTemplate(dto);
  }

  @Roles('OWNER', 'ADMIN')
  @RequireFeature('whatsappCloud')
  @Post('templates/:id/submit')
  submit(@Param('id', ParseUUIDPipe) id: string) {
    return this.wa.submitTemplate(id);
  }

  @Roles('OWNER', 'ADMIN')
  @RequireFeature('whatsappCloud')
  @Post('templates/:id/sync')
  sync(@Param('id', ParseUUIDPipe) id: string) {
    return this.wa.syncTemplate(id);
  }

  @Roles('OWNER', 'ADMIN')
  @Delete('templates/:id')
  @HttpCode(204)
  deleteTemplate(@Param('id', ParseUUIDPipe) id: string) {
    return this.wa.deleteTemplate(id);
  }

  @Get('usage')
  usageSummary() {
    return this.usage.summary();
  }

  /** Solo en modo simulado: inyecta un mensaje entrante para probar el Chat Center sin teléfono. */
  @Roles('OWNER', 'ADMIN')
  @Post('channels/:id/simulate-inbound')
  async simulate(@Param('id', ParseUUIDPipe) id: string, @Body() dto: SimulateInboundDto) {
    const channel = await this.wa.channel(id);
    const simulated = channel.provider === 'CLOUD' ? env().META_MODE === 'simulated' : env().WA_GATEWAY_MODE === 'simulated';
    if (!simulated || env().NODE_ENV === 'production') throw new ForbiddenException('Solo disponible en modo simulado');
    if (channel.type !== 'WHATSAPP') throw new BadRequestException('Canal inválido');
    // Igual que el gateway con mensajes reales: el contacto queda registrado como "escribió primero".
    const phone = normalizeColombianPhone(dto.from);
    if (channel.provider === 'BAILEYS' && phone) await this.redis.client.sadd(`wa:inbound:${channel.id}`, phone);
    return this.chat.ingest(channel, { from: dto.from, name: dto.name, text: dto.text, externalId: `sim-${Date.now()}-${Math.random().toString(36).slice(2)}` });
  }
}

/** Webhook único de la app de Meta (enruta por phone_number_id al comercio). */
@ApiTags('webhooks')
@Public()
@SkipThrottle()
@Controller('webhooks/meta')
export class MetaWebhookController {
  constructor(
    private readonly hooks: MetaWebhookService,
    private readonly queues: QueueService,
  ) {}

  @ApiExcludeEndpoint()
  @Get()
  verify(@Query('hub.mode') mode: string, @Query('hub.verify_token') token: string, @Query('hub.challenge') challenge: string, @Res() res: Response) {
    if (this.hooks.verifyChallenge(mode, token) && /^[A-Za-z0-9_-]{1,100}$/.test(challenge ?? '')) return res.status(200).type('text/plain').send(challenge);
    return res.status(403).send('Forbidden');
  }

  @ApiExcludeEndpoint()
  @Post()
  @HttpCode(200)
  async receive(@Req() req: Request & { rawBody?: Buffer }, @Res() res: Response) {
    if (!this.hooks.validSignature(req.rawBody, req.headers['x-hub-signature-256'] as string | undefined)) {
      return res.status(403).json({ statusCode: 403, message: 'Firma inválida' });
    }
    // Meta exige 200 rápido: el procesamiento (idempotente) ocurre en la cola del worker.
    if (env().NODE_ENV === 'test' || process.env.PROCESS_WEBHOOKS_INLINE === 'true') await this.hooks.process(req.body);
    else await this.queues.add(QUEUES.metaWebhooks, 'meta', req.body, { attempts: 5 });
    return res.status(200).send('EVENT_RECEIVED');
  }
}
