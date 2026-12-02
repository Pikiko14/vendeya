import type { Worker } from 'bullmq';
import type { redisConnection } from '../common/queues';

/** Extensiones del worker que agregan las fases posteriores (campañas, reportes, IA). */
export interface WorkerExtension {
  workers(connection: ReturnType<typeof redisConnection>): Worker[];
  nightly?(): Promise<void>;
  every5min?(): Promise<void>;
  monthly?(): Promise<void>;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
import { AccountingWorkerExtension } from '../accounting/accounting.controller';
import { AiWorkerExtension } from '../ai/ai.controller';
import { CampaignsWorkerExtension } from '../campaigns/campaigns.controller';
import { EInvoicingWorkerExtension } from '../einvoicing/einvoicing.controller';
import { ReportsWorkerExtension } from '../reports/reports.controller';
import { TaxesWorkerExtension } from '../taxes/taxes-calendar.service';

export const WORKER_EXTENSIONS: any[] = [AiWorkerExtension, CampaignsWorkerExtension, ReportsWorkerExtension, EInvoicingWorkerExtension, AccountingWorkerExtension, TaxesWorkerExtension];
