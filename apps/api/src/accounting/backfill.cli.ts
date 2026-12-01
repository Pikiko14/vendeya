/* eslint-disable no-console */
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../app.module';
import { runAsMerchant } from '../common/context';
import { AccountingPostingService } from './accounting-posting.service';

/**
 * Contabilización retroactiva desde la línea de comandos (idempotente: no duplica comprobantes).
 *   node dist/src/accounting/backfill.cli.js <merchantId> <AAAA-MM-DD>
 */
async function main() {
  const [merchantId, from] = process.argv.slice(2);
  if (!merchantId || !/^[0-9a-f-]{36}$/i.test(merchantId) || !from || !/^\d{4}-\d{2}-\d{2}$/.test(from)) {
    console.error('Uso: node dist/src/accounting/backfill.cli.js <merchantId> <AAAA-MM-DD>');
    process.exit(2);
  }
  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error', 'warn'] });
  try {
    const posting = app.get(AccountingPostingService);
    if (!(await posting.isActive(merchantId))) throw new Error('El comercio no tiene la contabilidad activa (plan o configuración)');
    const out = await runAsMerchant(merchantId, () => posting.backfillNow(from), { role: 'OWNER' });
    console.log(`✔ Procesados ${out.processed}: ${out.posted} contabilizados, ${out.pending} pendientes`);
  } finally {
    await app.close();
  }
}

main().catch((e) => {
  console.error('✖', e instanceof Error ? e.message : e);
  process.exit(1);
});
