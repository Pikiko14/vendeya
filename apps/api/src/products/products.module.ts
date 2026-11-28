import { Module } from '@nestjs/common';
import { CatalogAdminService } from './catalog-admin.service';
import { ImportExportService } from './import-export.service';
import { ProductsController } from './products.controller';
import { ProductsService } from './products.service';

@Module({
  controllers: [ProductsController],
  providers: [ProductsService, CatalogAdminService, ImportExportService],
  exports: [ProductsService, CatalogAdminService],
})
export class ProductsModule {}
