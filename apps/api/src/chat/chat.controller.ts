import { BadRequestException, Body, Controller, Delete, Get, Headers, HttpCode, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Put, Query, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsDate, IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Matches, Max, MaxLength, Min } from 'class-validator';
import { runAsMerchant } from '../common/context';
import { Public, Roles } from '../common/decorators';
import { CryptoService } from '../common/crypto.service';
import { RedisService } from '../common/redis.service';
import { PageQueryDto } from '../common/pagination';
import { PrismaService } from '../prisma/prisma.service';
import { PublicCatalogService } from '../store/public-catalog.service';
import { ChatService } from './chat.service';
import { ChatOrderDraftService } from '../assistant/chat-order-draft.service';

const AGENTS = ['OWNER', 'ADMIN', 'CHAT_AGENT', 'SELLER'] as const;
const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

class ConversationQuery extends PageQueryDto {
  @IsOptional() @IsUUID() channelId?: string;
  @IsOptional() @IsUUID() locationId?: string;
  @IsOptional() @IsIn(['OPEN', 'PENDING', 'RESOLVED']) status?: string;
  @IsOptional() @IsIn(['me', 'unassigned']) assigned?: 'me' | 'unassigned';
  @IsOptional() @IsIn(['bot', 'human']) mode?: 'bot' | 'human';
  @IsOptional() @IsString() @MaxLength(30) tag?: string;
  @IsOptional() @Transform(({ value }) => value === 'true') @IsBoolean() unread?: boolean;
}

class MessagesQuery {
  @IsOptional() @Type(() => Date) @IsDate() before?: Date;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit?: number;
}

class TextDto {
  @Transform(trim) @IsString() @Length(1, 4096) text: string;
  /** Mensaje que se responde (cita). */
  @IsOptional() @IsUUID() replyToId?: string;
}

class TemplateSendDto {
  @IsUUID() templateId: string;
  @IsArray() @ArrayMaxSize(10) @IsString({ each: true }) @MaxLength(200, { each: true }) variables: string[];
}

class AssignDto {
  @IsOptional() @IsUUID() userId: string | null;
}

class BotDto {
  @IsBoolean() active: boolean;
}

class StatusDto {
  @IsIn(['OPEN', 'PENDING', 'RESOLVED']) status: 'OPEN' | 'PENDING' | 'RESOLVED';
}

class TagsDto {
  @IsArray() @ArrayMaxSize(20) @IsString({ each: true }) @MaxLength(30, { each: true }) tags: string[];
}

class QuickReplyDto {
  @IsString() @Matches(/^\/?[a-z0-9_-]{1,30}$/) shortcut: string;
  @Transform(trim) @IsString() @Length(1, 1000) content: string;
}

class TagDto {
  @Transform(trim) @IsString() @Length(1, 30) name: string;
  @IsOptional() @IsString() @Matches(/^#[0-9a-fA-F]{6}$/) color?: string;
}

@ApiTags('chat')
@Controller('chat')
export class ChatController {
  constructor(
    private readonly chat: ChatService,
    private readonly orderDraftSvc: ChatOrderDraftService,
  ) {}

  @Roles(...AGENTS, 'READONLY')
  @Get('conversations')
  list(@Query() q: ConversationQuery) {
    return this.chat.list(q);
  }

  @Roles(...AGENTS, 'READONLY')
  @Get('conversations/:id')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.chat.getVisible(id);
  }

  @Roles(...AGENTS, 'READONLY')
  @Get('conversations/:id/messages')
  messages(@Param('id', ParseUUIDPipe) id: string, @Query() q: MessagesQuery) {
    return this.chat.messages(id, q);
  }

  @Roles(...AGENTS)
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Post('conversations/:id/messages')
  send(@Param('id', ParseUUIDPipe) id: string, @Body() dto: TextDto) {
    return this.chat.sendAgentMessage(id, dto.text, dto.replyToId);
  }

  /** Foto o audio del asesor (solo WhatsApp: QR o Cloud API). Campo "file" y "caption" opcional. */
  @Roles(...AGENTS)
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Post('conversations/:id/media')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 16 * 1024 * 1024, files: 1 } }))
  sendMedia(@Param('id', ParseUUIDPipe) id: string, @UploadedFile() file?: Express.Multer.File, @Body('caption') caption?: string) {
    if (!file?.buffer?.length) throw new BadRequestException('Adjunta una foto o un audio');
    return this.chat.sendAgentMedia(id, file.buffer, typeof caption === 'string' ? caption : undefined);
  }

  /**
   * Arma un borrador de pedido leyendo la conversación: "auto" (carrito del bot o productos que el
   * cliente nombró; todos los planes) o "ai" (la IA lee el chat; plan Distribuidor). No crea el pedido.
   */
  @Roles(...AGENTS)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Post('conversations/:id/order-draft')
  async orderDraft(@Param('id', ParseUUIDPipe) id: string, @Body('mode') mode?: string) {
    const conv = await this.chat.getVisible(id);
    return this.orderDraftSvc.build(conv, mode === 'ai' ? 'ai' : 'auto');
  }

  /** Reenvía un mensaje que quedó con error. */
  @Roles(...AGENTS)
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Post('conversations/:id/messages/:messageId/retry')
  retry(@Param('id', ParseUUIDPipe) id: string, @Param('messageId', ParseUUIDPipe) messageId: string) {
    return this.chat.retryMessage(id, messageId);
  }

  @Roles(...AGENTS)
  @Post('conversations/:id/template')
  template(@Param('id', ParseUUIDPipe) id: string, @Body() dto: TemplateSendDto) {
    return this.chat.sendTemplate(id, dto.templateId, dto.variables);
  }

  @Roles(...AGENTS)
  @Post('conversations/:id/notes')
  note(@Param('id', ParseUUIDPipe) id: string, @Body() dto: TextDto) {
    return this.chat.addNote(id, dto.text);
  }

  @Roles(...AGENTS)
  @Post('conversations/:id/read')
  @HttpCode(204)
  read(@Param('id', ParseUUIDPipe) id: string) {
    return this.chat.markRead(id);
  }

  @Roles(...AGENTS)
  @Put('conversations/:id/assign')
  assign(@Param('id', ParseUUIDPipe) id: string, @Body() dto: AssignDto) {
    return this.chat.assign(id, dto.userId ?? null);
  }

  @Roles(...AGENTS)
  @Put('conversations/:id/bot')
  bot(@Param('id', ParseUUIDPipe) id: string, @Body() dto: BotDto) {
    return this.chat.setBot(id, dto.active);
  }

  @Roles(...AGENTS)
  @Put('conversations/:id/status')
  status(@Param('id', ParseUUIDPipe) id: string, @Body() dto: StatusDto) {
    return this.chat.setStatus(id, dto.status);
  }

  @Roles(...AGENTS)
  @Put('conversations/:id/tags')
  tags(@Param('id', ParseUUIDPipe) id: string, @Body() dto: TagsDto) {
    return this.chat.setTags(id, dto.tags);
  }

  @Roles(...AGENTS, 'READONLY')
  @Get('conversations/:id/messages/:messageId/attachment')
  attachment(@Param('id', ParseUUIDPipe) id: string, @Param('messageId', ParseUUIDPipe) messageId: string) {
    return this.chat.attachmentUrl(id, messageId);
  }

  @Roles(...AGENTS, 'READONLY')
  @Get('quick-replies')
  quickReplies() {
    return this.chat.quickReplies();
  }

  @Roles('OWNER', 'ADMIN', 'CHAT_AGENT')
  @Post('quick-replies')
  createQuickReply(@Body() dto: QuickReplyDto) {
    return this.chat.createQuickReply(dto.shortcut.replace(/^\//, ''), dto.content);
  }

  @Roles('OWNER', 'ADMIN', 'CHAT_AGENT')
  @Patch('quick-replies/:id')
  @HttpCode(204)
  updateQuickReply(@Param('id', ParseUUIDPipe) id: string, @Body() dto: QuickReplyDto) {
    return this.chat.updateQuickReply(id, { shortcut: dto.shortcut.replace(/^\//, ''), content: dto.content });
  }

  @Roles('OWNER', 'ADMIN', 'CHAT_AGENT')
  @Delete('quick-replies/:id')
  @HttpCode(204)
  deleteQuickReply(@Param('id', ParseUUIDPipe) id: string) {
    return this.chat.deleteQuickReply(id);
  }

  @Get('tags')
  tagsList() {
    return this.chat.tags();
  }

  @Roles('OWNER', 'ADMIN', 'CHAT_AGENT')
  @Post('tags')
  createTag(@Body() dto: TagDto) {
    return this.chat.createTag(dto.name, dto.color ?? '#6366f1');
  }

  @Roles('OWNER', 'ADMIN')
  @Delete('tags/:id')
  @HttpCode(204)
  deleteTag(@Param('id', ParseUUIDPipe) id: string) {
    return this.chat.deleteTag(id);
  }

  @Roles('OWNER', 'ADMIN', 'CHAT_AGENT')
  @Get('metrics')
  metrics(@Query('days') days?: string) {
    return this.chat.metrics(Math.min(Math.max(Number(days) || 30, 1), 365));
  }
}

// ───────────── Chat web del catálogo (widget público) ─────────────

class WebSessionDto {
  @IsOptional() @Transform(trim) @IsString() @Length(2, 80) name?: string;
  @IsIn([true], { message: 'Debes aceptar la política de datos' }) consent: boolean;
}

class WebMessageDto {
  @Transform(trim) @IsString() @Length(1, 1000) content: string;
}

class WebPollQuery {
  @IsOptional() @Type(() => Date) @IsDate() after?: Date;
}

@ApiTags('public')
@Public()
@Controller('public')
export class WebChatController {
  constructor(
    private readonly chat: ChatService,
    private readonly catalog: PublicCatalogService,
    private readonly prisma: PrismaService,
    private readonly crypto: CryptoService,
    private readonly redis: RedisService,
  ) {}

  @Throttle({ default: { limit: 5, ttl: 600_000 } })
  @Post('stores/:slug/chat/sessions')
  start(@Param('slug') slug: string, @Body() dto: WebSessionDto) {
    return this.catalog.withStore(slug, async () => {
      const channel = await this.prisma.db.channel.findFirst({ where: { type: 'WEBCHAT', deletedAt: null } });
      if (!channel) throw new NotFoundException('Chat no disponible');
      const token = this.crypto.randomToken(32);
      const conv = await this.prisma.db.conversation.create({
        data: { channelId: channel.id, contactName: dto.name ?? 'Visitante web', webTokenHash: this.crypto.sha256(token), botActive: true, locationId: channel.locationId } as never,
      });
      return { sessionToken: token, conversationId: conv.id };
    });
  }

  private async session(token?: string) {
    if (!token || token.length > 100) throw new NotFoundException('Sesión inválida');
    const conv = await this.prisma.system.conversation.findUnique({ where: { webTokenHash: this.crypto.sha256(token) }, select: { id: true, merchantId: true, channelId: true } });
    if (!conv) throw new NotFoundException('Sesión inválida');
    return conv;
  }

  @Throttle({ default: { limit: 40, ttl: 60_000 } })
  @Get('chat/messages')
  poll(@Headers('x-chat-token') token: string, @Query() q: WebPollQuery) {
    return this.session(token).then((s) =>
      runAsMerchant(s.merchantId, async () => {
        const rows = await this.prisma.db.message.findMany({
          where: { conversationId: s.id, direction: { in: ['IN', 'OUT'] }, ...(q.after ? { createdAt: { gt: q.after } } : {}) },
          orderBy: { createdAt: 'asc' },
          take: 100,
          select: { id: true, direction: true, content: true, senderType: true, createdAt: true, interactive: true },
        });
        return { messages: rows.map(({ interactive, ...m }) => ({ ...m, actions: Array.isArray(interactive) ? interactive : undefined })) };
      }),
    );
  }

  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Post('chat/messages')
  async post(@Headers('x-chat-token') token: string, @Body() dto: WebMessageDto) {
    const s = await this.session(token);
    const n = await this.redis.hit(`webchat:${s.id}`, 3600);
    if (n > 120) throw new BadRequestException('Has enviado muchos mensajes. Intenta más tarde.');
    return runAsMerchant(s.merchantId, async () => {
      const channel = await this.prisma.db.channel.findFirstOrThrow({ where: { id: s.channelId } });
      const r = await this.chat.ingest(channel, { from: s.id, text: dto.content });
      return { message: r ? await this.prisma.db.message.findFirst({ where: { id: r.messageId }, select: { id: true, direction: true, content: true, senderType: true, createdAt: true } }) : null };
    });
  }
}
