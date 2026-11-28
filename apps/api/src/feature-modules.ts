import { ProductsModule } from './products/products.module';
import { StorageModule } from './storage/storage.service';

/** Módulos de negocio que se agregan por fases. */
export const FEATURE_MODULES: any[] = [StorageModule, ProductsModule];
