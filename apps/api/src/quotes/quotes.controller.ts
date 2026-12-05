import { Body, Controller, Get, HttpCode, NotFoundException, Param, ParseUUIDPipe, Post, Query, Res, StreamableFile } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { runAsMerchant } from '../common/context';
import { Public, Roles } from '../common/decorators';
import { ConvertQuoteDto, CreateQuoteDto, QuoteQueryDto, QuoteStatusDto, SendQuoteEmailDto, SendQuoteWhatsappDto } from './quotes.dto';
import { QuotesService } from './quotes.service';

/** Mismos roles que crean pedidos. Ver: cualquier miembro (como los pedidos). */
const SELL = ['OWNER', 'ADMIN', 'SELLER', 'CHAT_AGENT'] as const;

@ApiTags('quotes')
@Controller('quotes')
export class QuotesController {
  constructor(private readonly quotes: QuotesService) {}

  @Get()
  list(@Query() q: QuoteQueryDto) {
    return this.quotes.list(q);
  }

  @Roles(...SELL)
  @Post()
  create(@Body() dto: CreateQuoteDto) {
    return this.quotes.create(dto);
  }

  @Get(':id')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.quotes.get(id);
  }

  @Get(':id/pdf')
  async pdf(@Param('id', ParseUUIDPipe) id: string, @Res({ passthrough: true }) res: Response) {
    const { pdf, filename } = await this.quotes.renderPdf(id);
    res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `inline; filename="${filename}"`, 'Cache-Control': 'no-store' });
    return new StreamableFile(pdf);
  }

  @Roles(...SELL)
  @Get(':id/share')
  share(@Param('id', ParseUUIDPipe) id: string) {
    return this.quotes.share(id);
  }

  @Roles(...SELL)
  @Post(':id/status')
  @HttpCode(200)
  status(@Param('id', ParseUUIDPipe) id: string, @Body() dto: QuoteStatusDto) {
    return this.quotes.setStatus(id, dto.status);
  }

  @Roles(...SELL)
  @Post(':id/void')
  @HttpCode(200)
  void(@Param('id', ParseUUIDPipe) id: string) {
    return this.quotes.void(id);
  }

  @Roles(...SELL)
  @Post(':id/duplicate')
  duplicate(@Param('id', ParseUUIDPipe) id: string) {
    return this.quotes.duplicate(id);
  }

  @Roles(...SELL)
  @Post(':id/convert')
  @HttpCode(200)
  convert(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ConvertQuoteDto) {
    return this.quotes.convert(id, dto);
  }

  @Roles(...SELL)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post(':id/send-email')
  @HttpCode(200)
  sendEmail(@Param('id', ParseUUIDPipe) id: string, @Body() dto: SendQuoteEmailDto) {
    return this.quotes.sendEmail(id, dto);
  }

  @Roles(...SELL)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post(':id/send-whatsapp')
  @HttpCode(200)
  sendWhatsapp(@Param('id', ParseUUIDPipe) id: string, @Body() dto: SendQuoteWhatsappDto) {
    return this.quotes.sendWhatsapp(id, dto);
  }
}

/** Enlace firmado (sin sesión) para que el cliente abra el PDF desde WhatsApp o donde se comparta. */
@ApiTags('public')
@Public()
@Controller('public/quotes')
export class PublicQuoteLinkController {
  constructor(private readonly quotes: QuotesService) {}

  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Get(':token')
  async open(@Param('token') token: string, @Res({ passthrough: true }) res: Response) {
    const ref = this.quotes.verifyLink(token);
    if (!ref) throw new NotFoundException('Enlace inválido o vencido');
    const { pdf, filename } = await runAsMerchant(ref.merchantId, () => this.quotes.renderPdf(ref.quoteId));
    res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `inline; filename="${filename}"`, 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex' });
    return new StreamableFile(pdf);
  }
}
