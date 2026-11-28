import { Body, Controller, ForbiddenException, Get, HttpCode, Param, Post, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { SkipThrottle, Throttle } from '@nestjs/throttler';
import { IsIn, IsString, Matches } from 'class-validator';
import type { Request } from 'express';
import { PLAN_CODES } from '@vendeya/shared';
import { Public, Roles } from '../common/decorators';
import { BillingService } from './billing.service';

class CheckoutDto {
  @IsIn(PLAN_CODES as unknown as string[]) planCode: string;
  @IsIn(['MONTHLY', 'YEARLY']) cycle: 'MONTHLY' | 'YEARLY';
}

class RefDto {
  @IsString() @Matches(/^VYSUB-[a-z0-9-]{4,40}$/) reference: string;
}

@ApiTags('billing')
@Controller('billing')
export class BillingController {
  constructor(private readonly billing: BillingService) {}

  @Public()
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Get('plans')
  plans() {
    return this.billing.publicPlans();
  }

  @Roles('OWNER', 'ADMIN')
  @Get('subscription')
  current() {
    return this.billing.current();
  }

  @Roles('OWNER')
  @Throttle({ default: { limit: 10, ttl: 3_600_000 } })
  @Post('checkout')
  checkout(@Body() dto: CheckoutDto) {
    return this.billing.checkout(dto.planCode, dto.cycle);
  }

  /** Solo en modo simulado: simula la aprobación del pago. */
  @Roles('OWNER')
  @Post('simulate-payment')
  simulate(@Body() dto: RefDto) {
    return this.billing.simulatePayment(dto.reference);
  }

  @Public()
  @SkipThrottle()
  @HttpCode(200)
  @Post('webhook/:provider')
  async webhook(@Param('provider') _provider: string, @Req() req: Request & { rawBody?: Buffer }) {
    const r = await this.billing.webhook(req.rawBody, req.headers['x-signature'] as string | undefined);
    if (r.invalid) throw new ForbiddenException('Firma inválida');
    return { received: true };
  }
}
