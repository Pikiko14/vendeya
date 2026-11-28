import { Body, Controller, Delete, Get, HttpCode, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Put } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsIn, IsInt, IsOptional, IsString, Length, Matches, Max, MaxLength, Min, ValidateNested } from 'class-validator';
import { AuditService } from '../audit/audit.service';
import { ctx, requireMerchantId } from '../common/context';
import { RequireFeature, Roles } from '../common/decorators';
import { RedisService } from '../common/redis.service';
import { PrismaService } from '../prisma/prisma.service';
import { AssistantService } from './assistant.service';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

class BotHoursDto {
  @IsInt() @Min(0) @Max(1439) from: number;
  @IsInt() @Min(1) @Max(1440) to: number;
}

class BotSettingsDto {
  @IsOptional() @IsBoolean() enabled?: boolean;
  @IsOptional() @Transform(trim) @IsString() @Length(2, 30) name?: string;
  @IsOptional() @IsIn(['cercano', 'formal']) tone?: 'cercano' | 'formal';
  @IsOptional() @IsString() @MaxLength(500) greeting?: string;
  @IsOptional() @IsString() @MaxLength(500) offHoursMessage?: string;
  @IsOptional() @IsString() @MaxLength(500) orderConfirmation?: string;
  @IsOptional() @ValidateNested() @Type(() => BotHoursDto) botHours?: BotHoursDto | null;
  @IsOptional() @IsArray() @ArrayMaxSize(20) @IsString({ each: true }) @MaxLength(40, { each: true }) handoffKeywords?: string[];
  @IsOptional() @IsBoolean() aiEnabled?: boolean;
}

class FaqDto {
  @Transform(trim) @IsString() @Length(3, 200) question: string;
  @IsOptional() @IsArray() @ArrayMaxSize(20) @IsString({ each: true }) @MaxLength(200, { each: true }) variants?: string[];
  @Transform(trim) @IsString() @Length(2, 1000) answer: string;
  @IsOptional() @IsBoolean() active?: boolean;
}

class SynonymDto {
  @Transform(trim) @IsString() @Length(2, 40) term: string;
  @IsArray() @ArrayMaxSize(30) @IsString({ each: true }) @Length(2, 40, { each: true }) synonyms: string[];
}

class SimulateDto {
  @IsString() @Length(1, 1000) text: string;
  @IsOptional() @IsString() @Matches(/^\+?[0-9 ()-]{7,20}$/) phone?: string;
  @IsOptional() @IsString() @Length(2, 60) name?: string;
  @IsOptional() @IsBoolean() reset?: boolean;
  @IsOptional() @IsIn(['WHATSAPP', 'WEBCHAT']) channel?: 'WHATSAPP' | 'WEBCHAT';
}

@ApiTags('assistant')
@Controller('assistant')
export class AssistantController {
  constructor(
    private readonly assistant: AssistantService,
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly redis: RedisService,
  ) {}

  @Get('settings')
  settings() {
    return this.assistant.settings();
  }

  @Roles('OWNER', 'ADMIN')
  @Put('settings')
  async setSettings(@Body() dto: BotSettingsDto) {
    const before = await this.assistant.settings();
    const next = { ...before, ...dto };
    await this.prisma.db.merchant.update({ where: { id: requireMerchantId() }, data: { botSettings: next as never } });
    await this.audit.log('assistant.settings', 'Merchant', requireMerchantId(), before, next);
    await this.redis.del(`store:${requireMerchantId()}:info`);
    return next;
  }

  @Get('faqs')
  faqs() {
    return this.prisma.db.botFaq.findMany({ orderBy: { createdAt: 'desc' }, take: 500 });
  }

  @Roles('OWNER', 'ADMIN', 'CHAT_AGENT')
  @Post('faqs')
  createFaq(@Body() dto: FaqDto) {
    return this.prisma.db.botFaq.create({ data: { ...dto, variants: dto.variants ?? [] } as never });
  }

  @Roles('OWNER', 'ADMIN', 'CHAT_AGENT')
  @Patch('faqs/:id')
  async updateFaq(@Param('id', ParseUUIDPipe) id: string, @Body() dto: FaqDto) {
    const r = await this.prisma.db.botFaq.updateMany({ where: { id }, data: dto });
    if (!r.count) throw new NotFoundException('Pregunta no encontrada');
    return this.prisma.db.botFaq.findFirst({ where: { id } });
  }

  @Roles('OWNER', 'ADMIN', 'CHAT_AGENT')
  @Delete('faqs/:id')
  @HttpCode(204)
  async deleteFaq(@Param('id', ParseUUIDPipe) id: string) {
    await this.prisma.db.botFaq.deleteMany({ where: { id } });
  }

  @Get('synonyms')
  synonyms() {
    return this.prisma.db.synonym.findMany({ orderBy: { term: 'asc' } });
  }

  @Roles('OWNER', 'ADMIN')
  @Post('synonyms')
  async createSynonym(@Body() dto: SynonymDto) {
    const s = await this.prisma.db.synonym.upsert({
      where: { merchantId_term: { merchantId: requireMerchantId(), term: dto.term.toLowerCase() } },
      create: { term: dto.term.toLowerCase(), synonyms: dto.synonyms.map((x) => x.toLowerCase()) } as never,
      update: { synonyms: dto.synonyms.map((x) => x.toLowerCase()) },
    });
    await this.redis.del(`store:${requireMerchantId()}:synonyms`);
    return s;
  }

  @Roles('OWNER', 'ADMIN')
  @Delete('synonyms/:id')
  @HttpCode(204)
  async deleteSynonym(@Param('id', ParseUUIDPipe) id: string) {
    await this.prisma.db.synonym.deleteMany({ where: { id } });
    await this.redis.del(`store:${requireMerchantId()}:synonyms`);
  }

  /** Simulador: prueba el bot sin teléfono (mismas reglas, herramientas y motor de inventario). */
  @RequireFeature('bot')
  @Roles('OWNER', 'ADMIN', 'CHAT_AGENT', 'SELLER')
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  @Post('simulate')
  simulate(@Body() dto: SimulateDto) {
    return this.assistant.simulate(ctx().userId!, dto.text, dto);
  }
}
