import { EventsModule } from './common/events';
import { InventoryModule } from './inventory/inventory.module';
import { OrdersModule } from './orders/orders.module';
import { ProductsModule } from './products/products.module';
import { StorageModule } from './storage/storage.service';
import { StoreModule } from './store/store.module';

/** Módulos de negocio que se agregan por fases. */
export const FEATURE_MODULES: any[] = [EventsModule, StorageModule, ProductsModule, InventoryModule, StoreModule, OrdersModule];
