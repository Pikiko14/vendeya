import { ProductsModule } from './products/products.module';
import { StorageModule } from './storage/storage.service';
import { InventoryModule } from './inventory/inventory.module';
import { StoreModule } from './store/store.module';

/** Módulos de negocio que se agregan por fases. */
export const FEATURE_MODULES: any[] = [StorageModule, ProductsModule, InventoryModule, StoreModule];
