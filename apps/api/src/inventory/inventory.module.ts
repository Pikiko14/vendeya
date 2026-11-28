import { Global, Module } from '@nestjs/common';
import { InventoryController } from './inventory.controller';
import { InventoryService } from './inventory.service';
import { StockEngine } from './stock.engine';

@Global()
@Module({ controllers: [InventoryController], providers: [InventoryService, StockEngine], exports: [InventoryService, StockEngine] })
export class InventoryModule {}
