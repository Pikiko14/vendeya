import { AiModule } from './ai/ai.module';
import { Phase8Module } from './phase8.module';
import { AssistantModule } from './assistant/assistant.module';
import { ChatModule } from './chat/chat.module';
import { EInvoicingModule } from './einvoicing/einvoicing.module';
import { EventsModule } from './common/events';
import { QueuesModule } from './common/queues';
import { InventoryModule } from './inventory/inventory.module';
import { OrdersModule } from './orders/orders.module';
import { QuotesModule } from './quotes/quotes.module';
import { ProductsModule } from './products/products.module';
import { StorageModule } from './storage/storage.service';
import { StoreModule } from './store/store.module';
import { PosModule } from './pos/pos.module';
import { AccountingModule } from './accounting/accounting.module';
import { PurchasesModule } from './purchases/purchases.module';
import { TaxesModule } from './taxes/taxes.module';
import { FiscalModule } from './fiscal/fiscal.module';

/** Módulos de negocio que se agregan por fases. */
export const FEATURE_MODULES: any[] = [EventsModule, QueuesModule, StorageModule, ProductsModule, InventoryModule, StoreModule, OrdersModule, QuotesModule, AiModule, AssistantModule, ChatModule, Phase8Module, FiscalModule, EInvoicingModule, PosModule, AccountingModule, PurchasesModule, TaxesModule];
