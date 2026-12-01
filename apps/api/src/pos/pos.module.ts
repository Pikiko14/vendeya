import { Module } from '@nestjs/common';
import { InventoryModule } from '../inventory/inventory.module';
import { OrdersModule } from '../orders/orders.module';
import { PosReportsService } from './pos-reports.service';
import { PosSalesService } from './pos-sales.service';
import { PosSessionsService } from './pos-sessions.service';
import { PosSupervisorService } from './pos-supervisor.service';
import { PosSyncService } from './pos-sync.service';
import { PosController } from './pos.controller';
import { PosService } from './pos.service';

/** Punto de venta (POS): cajas, turnos, ventas rápidas, documentos DIAN, sincronización offline y reportes. */
@Module({
  imports: [InventoryModule, OrdersModule],
  controllers: [PosController],
  providers: [PosService, PosSessionsService, PosSalesService, PosSupervisorService, PosSyncService, PosReportsService],
  exports: [PosService],
})
export class PosModule {}
