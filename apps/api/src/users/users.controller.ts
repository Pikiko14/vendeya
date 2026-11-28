import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query, Req, Res } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { Public, RequireVerifiedEmail, Roles } from '../common/decorators';
import { PageQueryDto, pageArgs, paged } from '../common/pagination';
import { PrismaService } from '../prisma/prisma.service';
import { REFRESH_COOKIE } from '../auth/auth.controller';
import { env } from '../config/env';
import { AcceptInvitationDto, InviteDto, UpdateMemberDto, UsersService } from './users.service';

@ApiTags('users')
@Controller()
export class UsersController {
  constructor(
    private readonly users: UsersService,
    private readonly prisma: PrismaService,
  ) {}

  @Roles('OWNER', 'ADMIN')
  @Get('users')
  list() {
    return this.users.list();
  }

  @Roles('OWNER', 'ADMIN')
  @RequireVerifiedEmail()
  @Throttle({ default: { limit: 20, ttl: 3_600_000 } })
  @Post('users/invitations')
  invite(@Body() dto: InviteDto) {
    return this.users.invite(dto);
  }

  @Roles('OWNER', 'ADMIN')
  @Delete('users/invitations/:id')
  @HttpCode(204)
  revoke(@Param('id', ParseUUIDPipe) id: string) {
    return this.users.revokeInvitation(id);
  }

  @Roles('OWNER', 'ADMIN')
  @Patch('users/:id')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateMemberDto) {
    return this.users.updateMember(id, dto);
  }

  @Roles('OWNER', 'ADMIN')
  @Delete('users/:id')
  @HttpCode(204)
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.users.removeMember(id);
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 900_000 } })
  @Post('invitations/accept')
  async accept(@Body() dto: AcceptInvitationDto, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const tokens = await this.users.accept(dto, { ip: req.ip, userAgent: req.headers['user-agent'] });
    res.cookie(REFRESH_COOKIE, tokens.refreshToken, {
      httpOnly: true,
      secure: env().COOKIE_SECURE !== 'false',
      sameSite: 'strict',
      path: '/api/auth',
      maxAge: 14 * 86_400_000,
    });
    return { accessToken: tokens.accessToken, expiresIn: tokens.expiresIn };
  }

  /** Auditoría del comercio (solo lectura). */
  @Roles('OWNER', 'ADMIN')
  @Get('audit')
  async audit(@Query() q: PageQueryDto) {
    const { skip, take, page, pageSize } = pageArgs(q);
    const where = q.q ? { OR: [{ action: { contains: q.q } }, { entity: { contains: q.q } }] } : {};
    const [items, total] = await Promise.all([
      this.prisma.db.auditLog.findMany({ where, orderBy: { createdAt: 'desc' }, skip, take }),
      this.prisma.db.auditLog.count({ where }),
    ]);
    return paged(items, total, page, pageSize);
  }
}
