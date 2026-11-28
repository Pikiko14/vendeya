import { Controller, Get } from '@nestjs/common';
import { HealthCheck, HealthCheckService, HealthIndicatorService } from '@nestjs/terminus';
import { SkipThrottle } from '@nestjs/throttler';
import { Public } from '../common/decorators';
import { RedisService } from '../common/redis.service';
import { PrismaService } from '../prisma/prisma.service';

@Controller('health')
export class HealthController {
  constructor(
    private readonly health: HealthCheckService,
    private readonly indicator: HealthIndicatorService,
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
  ) {}

  @Public()
  @SkipThrottle()
  @Get()
  @HealthCheck()
  check() {
    return this.health.check([
      async () => {
        const i = this.indicator.check('database');
        try {
          await this.prisma.system.$queryRaw`SELECT 1`;
          return i.up();
        } catch {
          return i.down();
        }
      },
      async () => {
        const i = this.indicator.check('redis');
        try {
          await this.redis.client.ping();
          return i.up();
        } catch {
          return i.down();
        }
      },
    ]);
  }
}
