import { Body, Controller, Get, Injectable, Param, ParseUUIDPipe, Post, Res } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Worker } from 'bullmq';
import type { Response } from 'express';
import { Public, RequireFeature, RequireVerifiedEmail, Roles } from '../common/decorators';
import { QUEUES, QueueService, redisConnection } from '../common/queues';
import { env } from '../config/env';
import { WorkerExtension } from '../worker/worker-extensions';
import { CampaignDto, CampaignsService, ConfirmDto, SegmentDto } from './campaigns.service';

@ApiTags('campaigns')
@RequireFeature('campaigns')
@Controller('campaigns')
export class CampaignsController {
  constructor(private readonly svc: CampaignsService) {}

  @Get()
  list() {
    return this.svc.list();
  }

  @Roles('OWNER', 'ADMIN')
  @Post('preview')
  preview(@Body() dto: SegmentDto) {
    return this.svc.preview(dto);
  }

  @Roles('OWNER', 'ADMIN')
  @Post()
  create(@Body() dto: CampaignDto) {
    return this.svc.create(dto);
  }

  @Get(':id')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.svc.get(id);
  }

  @Get(':id/results')
  results(@Param('id', ParseUUIDPipe) id: string) {
    return this.svc.results(id);
  }

  @Roles('OWNER', 'ADMIN')
  @RequireVerifiedEmail()
  @Throttle({ default: { limit: 10, ttl: 3_600_000 } })
  @Post(':id/confirm')
  confirm(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ConfirmDto) {
    return this.svc.confirm(id, dto);
  }

  @Roles('OWNER', 'ADMIN')
  @Post(':id/cancel')
  cancel(@Param('id', ParseUUIDPipe) id: string) {
    return this.svc.cancel(id);
  }
}

/** Redirección de clic de campaña: destino construido en el servidor (sin open redirect). */
@ApiTags('public')
@Public()
@Controller('public/c')
export class CampaignClickController {
  constructor(private readonly svc: CampaignsService) {}

  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Get(':recipientId')
  async click(@Param('recipientId', ParseUUIDPipe) id: string, @Res() res: Response) {
    const url = (await this.svc.trackClick(id)) ?? env().STOREFRONT_URL;
    res.redirect(302, url);
  }
}

/** Worker: envío escalonado con límite de velocidad (lotes de 40 cada ~3 s). */
@Injectable()
export class CampaignsWorkerExtension implements WorkerExtension {
  constructor(
    private readonly svc: CampaignsService,
    private readonly queues: QueueService,
  ) {}

  workers(connection: ReturnType<typeof redisConnection>) {
    return [
      new Worker(
        QUEUES.campaigns,
        async (job) => {
          const { merchantId, campaignId } = job.data as { merchantId: string; campaignId: string };
          const more = await this.svc.sendBatch(merchantId, campaignId);
          if (more) await this.queues.add(QUEUES.campaigns, 'send', { merchantId, campaignId }, { delay: 3000, attempts: 1, jobId: `campaign-${campaignId}-${Date.now()}` });
        },
        { connection, concurrency: 2 },
      ),
    ];
  }
}
