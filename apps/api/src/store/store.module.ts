import { Global, Module } from '@nestjs/common';
import { AvailabilityService } from '../availability/availability.service';
import { SearchService } from '../products/search.service';
import { PublicCatalogService } from './public-catalog.service';
import { PublicStoreController, StoreController } from './store.controller';
import { StoreService } from './store.service';
import { StoreTemplatesController } from './store-templates.controller';
import { StoreTemplatesService } from './store-templates.service';

@Global()
@Module({
  controllers: [StoreController, PublicStoreController, StoreTemplatesController],
  providers: [StoreService, StoreTemplatesService, PublicCatalogService, AvailabilityService, SearchService],
  exports: [StoreService, PublicCatalogService, AvailabilityService, SearchService],
})
export class StoreModule {}
