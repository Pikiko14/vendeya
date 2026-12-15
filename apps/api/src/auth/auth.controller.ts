import { Body, Controller, Delete, ForbiddenException, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Req, Res } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { CookieOptions, Request, Response } from 'express';
import { ctx } from '../common/context';
import { NoMerchant, Public } from '../common/decorators';
import { env } from '../config/env';
import {
  ChangePasswordDto,
  EmailDto,
  LoginDto,
  MfaCodeDto,
  MfaDisableDto,
  MfaVerifyDto,
  RegisterDto,
  ResetPasswordDto,
  SwitchMerchantDto,
  TokenDto,
  TourStatusDto,
  UpdateMeDto,
} from './auth.dto';
import { AuthService, Tokens } from './auth.service';

export const REFRESH_COOKIE = 'vy_rt';

function cookieOptions(): CookieOptions {
  return {
    httpOnly: true,
    secure: env().COOKIE_SECURE !== 'false',
    sameSite: 'strict',
    path: '/api/auth',
    maxAge: 14 * 86_400_000,
  };
}

/**
 * Protección CSRF para endpoints que usan la cookie de refresh: SameSite=Strict + cabecera
 * personalizada (exige preflight CORS) + verificación de Origin contra la lista blanca.
 */
function assertCsrf(req: Request) {
  if (req.headers['x-vendeya-csrf'] !== '1') throw new ForbiddenException('Solicitud no permitida');
  const origin = req.headers.origin;
  if (origin && !env().CORS_ORIGINS.split(',').map((o) => o.trim()).includes(origin)) {
    throw new ForbiddenException('Origen no permitido');
  }
}

const meta = (req: Request) => ({ ip: req.ip, userAgent: req.headers['user-agent'] });

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  private send(res: Response, tokens: Tokens, extra: Record<string, unknown> = {}) {
    res.cookie(REFRESH_COOKIE, tokens.refreshToken, cookieOptions());
    return { accessToken: tokens.accessToken, expiresIn: tokens.expiresIn, ...extra };
  }

  @Public()
  @Throttle({ default: { limit: 5, ttl: 3_600_000 } })
  @Post('register')
  async register(@Body() dto: RegisterDto, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const { tokens, merchantId } = await this.auth.register(dto, meta(req));
    return this.send(res, tokens, { merchantId });
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @HttpCode(200)
  @Post('login')
  async login(@Body() dto: LoginDto, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const result = await this.auth.login(dto.email, dto.password, meta(req));
    if (result.mfaRequired) return { mfaRequired: true, mfaToken: result.mfaToken };
    return this.send(res, result.tokens);
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @HttpCode(200)
  @Post('mfa/verify')
  async mfaVerify(@Body() dto: MfaVerifyDto, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return this.send(res, await this.auth.verifyMfaLogin(dto.mfaToken, dto.code, meta(req)));
  }

  @Public()
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @HttpCode(200)
  @Post('refresh')
  async refresh(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    assertCsrf(req);
    try {
      return this.send(res, await this.auth.refresh(req.cookies?.[REFRESH_COOKIE]));
    } catch (e) {
      res.clearCookie(REFRESH_COOKIE, { path: '/api/auth' });
      throw e;
    }
  }

  @Public()
  @HttpCode(204)
  @Post('logout')
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    assertCsrf(req);
    await this.auth.logoutByRefresh(req.cookies?.[REFRESH_COOKIE]);
    res.clearCookie(REFRESH_COOKIE, { path: '/api/auth' });
  }

  @NoMerchant()
  @Get('me')
  me() {
    return this.auth.me(ctx().userId!);
  }

  /** Cambiar el nombre propio (cualquier usuario, sobre su propia cuenta). */
  @NoMerchant()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Patch('me')
  updateMe(@Body() dto: UpdateMeDto) {
    return this.auth.updateName(ctx().userId!, dto.name);
  }

  @NoMerchant()
  @Post('me/tour')
  @HttpCode(200)
  tour(@Body() dto: TourStatusDto) {
    return this.auth.setTourStatus(ctx().userId!, dto.status);
  }

  @NoMerchant()
  @Post('switch-merchant')
  @HttpCode(200)
  switchMerchant(@Body() dto: SwitchMerchantDto) {
    const c = ctx();
    return this.auth.switchMerchant(c.userId!, c.sessionId!, dto.merchantId);
  }

  @NoMerchant()
  @Get('sessions')
  sessions() {
    return this.auth.listSessions(ctx().userId!);
  }

  @NoMerchant()
  @Delete('sessions/:id')
  @HttpCode(204)
  revokeSession(@Param('id', ParseUUIDPipe) id: string) {
    return this.auth.revokeOwnSession(ctx().userId!, id);
  }

  @NoMerchant()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('change-password')
  @HttpCode(204)
  changePassword(@Body() dto: ChangePasswordDto) {
    const c = ctx();
    return this.auth.changePassword(c.userId!, c.sessionId, dto.currentPassword, dto.newPassword);
  }

  @NoMerchant()
  @Post('mfa/setup')
  mfaSetup() {
    return this.auth.mfaSetup(ctx().userId!);
  }

  @NoMerchant()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('mfa/enable')
  @HttpCode(204)
  mfaEnable(@Body() dto: MfaCodeDto) {
    return this.auth.mfaEnable(ctx().userId!, dto.code);
  }

  @NoMerchant()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('mfa/disable')
  @HttpCode(204)
  mfaDisable(@Body() dto: MfaDisableDto) {
    return this.auth.mfaDisable(ctx().userId!, dto.code, dto.password);
  }

  @NoMerchant()
  @Throttle({ default: { limit: 3, ttl: 60_000 } })
  @Post('verify-email/resend')
  @HttpCode(204)
  resend() {
    return this.auth.resendVerification(ctx().userId!);
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('verify-email')
  @HttpCode(204)
  verifyEmail(@Body() dto: TokenDto) {
    return this.auth.verifyEmail(dto.token);
  }

  @Public()
  @Throttle({ default: { limit: 5, ttl: 900_000 } })
  @Post('forgot-password')
  @HttpCode(202)
  async forgot(@Body() dto: EmailDto) {
    await this.auth.forgotPassword(dto.email);
    return { message: 'Si el correo existe, enviaremos instrucciones para recuperar la contraseña.' };
  }

  @Public()
  @Throttle({ default: { limit: 5, ttl: 900_000 } })
  @Post('reset-password')
  @HttpCode(204)
  reset(@Body() dto: ResetPasswordDto) {
    return this.auth.resetPassword(dto.token, dto.password);
  }
}
