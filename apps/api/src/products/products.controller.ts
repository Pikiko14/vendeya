import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  Res,
  StreamableFile,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { Roles } from '../common/decorators';
import { CatalogAdminService } from './catalog-admin.service';
import { ImportExportService } from './import-export.service';
import {
  CategoryDto,
  PriceListDto,
  PricesDto,
  ProductDto,
  ProductQueryDto,
  ReorderImagesDto,
  UpdateProductDto,
} from './products.dto';
import { ProductsService } from './products.service';

/** Subidas en memoria con límite estricto; el tipo real se valida por magic bytes. */
export const uploadOptions = (maxBytes: number) => ({
  limits: { fileSize: maxBytes, files: 1, fields: 5, parts: 6 },
});

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const EDIT = ['OWNER', 'ADMIN', 'WAREHOUSE'] as const;

@ApiTags('products')
@Controller()
export class ProductsController {
  constructor(
    private readonly products: ProductsService,
    private readonly admin: CatalogAdminService,
    private readonly io: ImportExportService,
  ) {}

  @Get('products')
  list(@Query() q: ProductQueryDto) {
    return this.products.list(q);
  }

  @Roles(...EDIT)
  @Get('products/import/template')
  async template(@Res({ passthrough: true }) res: Response) {
    res.set({ 'Content-Type': XLSX, 'Content-Disposition': 'attachment; filename="plantilla-productos.xlsx"' });
    return new StreamableFile(await this.io.template());
  }

  @Roles('OWNER', 'ADMIN')
  @Throttle({ default: { limit: 10, ttl: 3_600_000 } })
  @Get('products/export')
  async export(@Res({ passthrough: true }) res: Response) {
    res.set({ 'Content-Type': XLSX, 'Content-Disposition': 'attachment; filename="productos.xlsx"' });
    return new StreamableFile(await this.io.export());
  }

  @Roles(...EDIT)
  @Throttle({ default: { limit: 20, ttl: 3_600_000 } })
  @Post('products/import')
  @UseInterceptors(FileInterceptor('file', uploadOptions(5 * 1024 * 1024)))
  import(@UploadedFile() file: Express.Multer.File | undefined, @Query('dryRun') dryRun?: string) {
    if (!file) throw new BadRequestException('Adjunta el archivo Excel');
    return this.io.import(file.buffer, dryRun !== 'false');
  }

  @Get('library/:barcode')
  library(@Param('barcode') barcode: string) {
    if (!/^[0-9A-Za-z-]{4,30}$/.test(barcode)) throw new BadRequestException('Código inválido');
    return this.products.libraryLookup(barcode);
  }

  /**
   * Unidades de venta de todos los productos en una sola respuesta (app operativa y POS sin conexión).
   * Evita pedir el detalle producto por producto (cientos de peticiones al sincronizar).
   */
  @Get('products/sale-units')
  saleUnits() {
    return this.products.allSaleUnits();
  }

  @Get('products/:id')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.products.get(id);
  }

  @Roles(...EDIT)
  @Post('products')
  create(@Body() dto: ProductDto) {
    return this.products.create(dto);
  }

  @Roles(...EDIT)
  @Patch('products/:id')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateProductDto) {
    return this.products.update(id, dto);
  }

  @Roles('OWNER', 'ADMIN')
  @Delete('products/:id')
  @HttpCode(204)
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.products.remove(id);
  }

  @Roles(...EDIT)
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Post('products/:id/images')
  @UseInterceptors(FileInterceptor('file', uploadOptions(5 * 1024 * 1024)))
  addImage(@Param('id', ParseUUIDPipe) id: string, @UploadedFile() file: Express.Multer.File | undefined) {
    if (!file) throw new BadRequestException('Adjunta una imagen');
    return this.products.addImage(id, file.buffer);
  }

  @Roles(...EDIT)
  @Delete('products/:id/images/:imageId')
  @HttpCode(204)
  removeImage(@Param('id', ParseUUIDPipe) id: string, @Param('imageId', ParseUUIDPipe) imageId: string) {
    return this.products.removeImage(id, imageId);
  }

  @Roles(...EDIT)
  @Put('products/:id/images/order')
  @HttpCode(204)
  reorder(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ReorderImagesDto) {
    return this.products.reorderImages(id, dto.ids);
  }

  // Categorías
  @Get('categories')
  categories() {
    return this.admin.categoriesTree();
  }

  @Roles(...EDIT)
  @Post('categories')
  createCategory(@Body() dto: CategoryDto) {
    return this.admin.createCategory(dto);
  }

  @Roles(...EDIT)
  @Patch('categories/:id')
  updateCategory(@Param('id', ParseUUIDPipe) id: string, @Body() dto: CategoryDto) {
    return this.admin.updateCategory(id, dto);
  }

  @Roles(...EDIT)
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Post('categories/:id/image')
  @UseInterceptors(FileInterceptor('file', uploadOptions(5 * 1024 * 1024)))
  setCategoryImage(@Param('id', ParseUUIDPipe) id: string, @UploadedFile() file?: Express.Multer.File) {
    return this.admin.setCategoryImage(id, file?.buffer);
  }

  @Roles(...EDIT)
  @Delete('categories/:id/image')
  @HttpCode(204)
  removeCategoryImage(@Param('id', ParseUUIDPipe) id: string) {
    return this.admin.removeCategoryImage(id);
  }

  @Roles('OWNER', 'ADMIN')
  @Delete('categories/:id')
  @HttpCode(204)
  deleteCategory(@Param('id', ParseUUIDPipe) id: string) {
    return this.admin.deleteCategory(id);
  }

  // Listas de precios
  @Get('price-lists')
  priceLists() {
    return this.admin.listPriceLists();
  }

  @Roles('OWNER', 'ADMIN')
  @Post('price-lists')
  createPriceList(@Body() dto: PriceListDto) {
    return this.admin.createPriceList(dto);
  }

  @Roles('OWNER', 'ADMIN')
  @Patch('price-lists/:id')
  updatePriceList(@Param('id', ParseUUIDPipe) id: string, @Body() dto: PriceListDto) {
    return this.admin.updatePriceList(id, dto);
  }

  @Roles('OWNER', 'ADMIN')
  @Delete('price-lists/:id')
  @HttpCode(204)
  deletePriceList(@Param('id', ParseUUIDPipe) id: string) {
    return this.admin.deletePriceList(id);
  }

  @Get('price-lists/:id/prices')
  prices(@Param('id', ParseUUIDPipe) id: string) {
    return this.admin.listPrices(id);
  }

  @Roles('OWNER', 'ADMIN')
  @Put('price-lists/:id/prices')
  setPrices(@Param('id', ParseUUIDPipe) id: string, @Body() dto: PricesDto) {
    return this.admin.setPrices(id, dto);
  }

  @Roles('OWNER', 'ADMIN')
  @Delete('price-lists/:id/prices/:variantId')
  @HttpCode(204)
  removePrice(@Param('id', ParseUUIDPipe) id: string, @Param('variantId', ParseUUIDPipe) variantId: string) {
    return this.admin.removePrice(id, variantId);
  }
}
