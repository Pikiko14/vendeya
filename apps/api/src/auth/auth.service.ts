import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { initialDesign, slugify } from '@vendeya/shared';
import * as argon2 from 'argon2';
import { authenticator } from 'otplib';
import QRCode from 'qrcode';
import { principalCacheKey, revokedSessionKey } from '../common/access.guard';
import { AlertService, AuditService } from '../audit/audit.service';
import { ctx, runAsMerchant } from '../common/context';
import { CryptoService } from '../common/crypto.service';
import { RedisService } from '../common/redis.service';
import { env } from '../config/env';
import { MailService } from '../mail/mail.service';
import { PlansService } from '../plans/plans.service';
import { PrismaService } from '../prisma/prisma.service';
import { RegisterDto } from './auth.dto';

const ACCESS_TTL_SEC = 15 * 60;
const REFRESH_TTL_MS = 14 * 86_400_000;
const ARGON_OPTS = { type: argon2.argon2id, memoryCost: 19_456, timeCost: 2, parallelism: 1 } as const;

export type Tokens = { accessToken: string; refreshToken: string; expiresIn: number };

@Injectable()
export class AuthService {
  private dummyHash: Promise<string>;

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly crypto: CryptoService,
    private readonly redis: RedisService,
    private readonly mail: MailService,
    private readonly audit: AuditService,
    private readonly alerts: AlertService,
    private readonly plans: PlansService,
  ) {
    this.dummyHash = argon2.hash('dummy-password-for-timing', ARGON_OPTS);
    authenticator.options = { window: 1 };
  }

  hashPassword(password: string) {
    return argon2.hash(password, ARGON_OPTS);
  }

  // ───────────── Registro ─────────────

  async register(dto: RegisterDto, meta: { ip?: string; userAgent?: string }) {
    const sys = this.prisma.system;
    const exists = await sys.user.findUnique({ where: { email: dto.email }, select: { id: true } });
    if (exists) throw new ConflictException('Ya existe una cuenta con ese correo');
    const passwordHash = await this.hashPassword(dto.password);
    const slug = await this.uniqueSlug(dto.businessName);
    const free = await sys.plan.findUniqueOrThrow({ where: { code: 'FREE' } });

    const { user, merchant } = await sys.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: { email: dto.email, name: dto.name, passwordHash, phone: dto.phone },
      });
      const merchant = await tx.merchant.create({
        data: {
          name: dto.businessName,
          slug,
          businessType: dto.businessType ?? 'RETAIL',
          email: dto.email,
          phone: dto.phone,
          paymentMethods: [{ code: 'CASH_ON_DELIVERY', enabled: true }],
          settings: { reservationMinutes: 30, lowStockThreshold: 3, conversationRetentionDays: 365, closedBehavior: 'SCHEDULED' },
        },
      });
      await tx.membership.create({ data: { userId: user.id, merchantId: merchant.id, role: 'OWNER', allLocations: true } });
      await tx.subscription.create({
        data: { merchantId: merchant.id, planId: free.id, currentPeriodEnd: new Date(Date.now() + 3650 * 86_400_000) },
      });
      const location = await tx.location.create({ data: { merchantId: merchant.id, name: 'Sede principal' } });
      await tx.schedule.createMany({
        data: [1, 2, 3, 4, 5, 6].map((weekday) => ({
          merchantId: merchant.id,
          locationId: location.id,
          weekday,
          opensAt: 8 * 60,
          closesAt: 19 * 60,
        })),
      });
      await tx.merchantCounter.create({ data: { merchantId: merchant.id } });
      await tx.priceList.create({ data: { merchantId: merchant.id, name: 'Público', code: 'PUBLIC', isDefault: true } });
      // Diseño inicial: plantilla recomendada para su tipo de negocio (la puede cambiar en el panel).
      const design = initialDesign(merchant.businessType);
      await tx.storeTheme.create({ data: { merchantId: merchant.id, tokens: design.tokens } });
      await tx.storePage.create({ data: { merchantId: merchant.id, sections: design.sections } });
      await tx.channel.create({ data: { merchantId: merchant.id, type: 'WEBCHAT', provider: 'WEB', name: 'Chat web', status: 'CONNECTED' } });
      return { user, merchant };
    });

    await runAsMerchant(merchant.id, () =>
      this.audit.log('merchant.register', 'Merchant', merchant.id, null, { name: merchant.name, slug }),
    );
    await this.sendVerification(user.id, user.email);
    const tokens = await this.createSession(user.id, merchant.id, meta);
    return { tokens, merchantId: merchant.id };
  }

  private async uniqueSlug(name: string) {
    const base = slugify(name) || 'tienda';
    for (let i = 0; i < 20; i++) {
      const candidate = i === 0 ? base : `${base}-${Math.floor(Math.random() * 9000 + 1000)}`;
      const taken = await this.prisma.system.merchant.findUnique({ where: { slug: candidate }, select: { id: true } });
      if (!taken && !RESERVED_SLUGS.has(candidate)) return candidate;
    }
    return `${base}-${this.crypto.randomToken(4).toLowerCase()}`;
  }

  // ───────────── Login con bloqueo progresivo ─────────────

  async login(email: string, password: string, meta: { ip?: string; userAgent?: string }) {
    const user = await this.prisma.system.user.findUnique({ where: { email } });
    if (!user || user.deletedAt) {
      await argon2.verify(await this.dummyHash, password).catch(() => false); // tiempo constante
      await this.alerts.track('login.failed.ip', meta.ip ?? '-', 30, 600);
      throw new UnauthorizedException('Correo o contraseña incorrectos');
    }
    if (user.lockedUntil && user.lockedUntil > new Date()) {
      throw new ForbiddenException({ message: 'Cuenta bloqueada temporalmente por intentos fallidos. Intenta más tarde.', code: 'ACCOUNT_LOCKED' });
    }
    const ok = await argon2.verify(user.passwordHash, password).catch(() => false);
    if (!ok) {
      const fails = user.failedLogins + 1;
      // Bloqueo progresivo: desde el 5.º intento, 1, 2, 4, 8… minutos (máx. 24 h).
      const lockMinutes = fails >= 5 ? Math.min(2 ** (fails - 5), 1440) : 0;
      await this.prisma.system.user.update({
        where: { id: user.id },
        data: { failedLogins: fails, lockedUntil: lockMinutes ? new Date(Date.now() + lockMinutes * 60_000) : null },
      });
      await this.alerts.track('login.failed.user', user.id, 10, 3600);
      await this.alerts.track('login.failed.ip', meta.ip ?? '-', 30, 600);
      throw new UnauthorizedException('Correo o contraseña incorrectos');
    }
    if (argon2.needsRehash(user.passwordHash, ARGON_OPTS)) {
      await this.prisma.system.user.update({ where: { id: user.id }, data: { passwordHash: await this.hashPassword(password) } });
    }
    await this.prisma.system.user.update({
      where: { id: user.id },
      data: { failedLogins: 0, lockedUntil: null, lastLoginAt: new Date() },
    });

    if (user.mfaEnabled) {
      const mfaToken = await this.jwt.signAsync(
        { sub: user.id, typ: 'mfa' },
        { expiresIn: 300, issuer: 'vendeya', audience: 'vendeya-mfa' },
      );
      return { mfaRequired: true as const, mfaToken };
    }
    const merchantId = await this.defaultMerchant(user.id);
    return { mfaRequired: false as const, tokens: await this.createSession(user.id, merchantId, meta) };
  }

  async verifyMfaLogin(mfaToken: string, code: string, meta: { ip?: string; userAgent?: string }) {
    let payload: { sub: string; typ: string };
    try {
      payload = await this.jwt.verifyAsync(mfaToken, { algorithms: ['HS256'], issuer: 'vendeya', audience: 'vendeya-mfa' });
    } catch {
      throw new UnauthorizedException('El código expiró, inicia sesión de nuevo');
    }
    if (payload.typ !== 'mfa') throw new UnauthorizedException();
    // Límite de intentos del segundo factor por usuario.
    const attempts = await this.redis.hit(`mfa-attempts:${payload.sub}`, 900);
    if (attempts > 6) throw new ForbiddenException('Demasiados intentos. Espera 15 minutos.');
    const user = await this.prisma.system.user.findUniqueOrThrow({ where: { id: payload.sub } });
    const secret = this.crypto.decrypt(user.mfaSecretEnc);
    if (!secret || !(await this.checkTotpOnce(user.id, secret, code))) throw new UnauthorizedException('Código incorrecto');
    await this.redis.del(`mfa-attempts:${payload.sub}`);
    return this.createSession(user.id, await this.defaultMerchant(user.id), meta);
  }

  /** TOTP sin reutilización del mismo código dentro de su ventana. */
  private async checkTotpOnce(userId: string, secret: string, code: string) {
    if (!authenticator.check(code, secret)) return false;
    const fresh = await this.redis.client.set(`totp-used:${userId}:${code}`, '1', 'EX', 90, 'NX').catch(() => 'OK');
    return fresh === 'OK';
  }

  private async defaultMerchant(userId: string) {
    const m = await this.prisma.system.membership.findFirst({
      where: { userId, active: true, merchant: { deletedAt: null } },
      orderBy: { createdAt: 'asc' },
      select: { merchantId: true },
    });
    return m?.merchantId ?? null;
  }

  // ───────────── Sesiones y tokens ─────────────

  async createSession(userId: string, merchantId: string | null, meta: { ip?: string; userAgent?: string }): Promise<Tokens> {
    const session = await this.prisma.system.authSession.create({
      data: { userId, merchantId, ip: meta.ip, userAgent: meta.userAgent?.slice(0, 200) },
    });
    const refreshToken = this.crypto.randomToken(48);
    await this.prisma.system.refreshToken.create({
      data: { sessionId: session.id, tokenHash: this.crypto.sha256(refreshToken), expiresAt: new Date(Date.now() + REFRESH_TTL_MS) },
    });
    return { accessToken: await this.signAccess(userId, merchantId, session.id), refreshToken, expiresIn: ACCESS_TTL_SEC };
  }

  private signAccess(userId: string, merchantId: string | null, sessionId: string) {
    return this.jwt.signAsync(
      { sub: userId, mid: merchantId ?? undefined, sid: sessionId, typ: 'access' },
      { expiresIn: ACCESS_TTL_SEC, issuer: 'vendeya', audience: 'vendeya-api', algorithm: 'HS256' },
    );
  }

  /** Rotación del refresh token con detección de reutilización (revoca toda la sesión). */
  async refresh(refreshToken: string | undefined): Promise<Tokens> {
    if (!refreshToken || refreshToken.length > 200) throw new UnauthorizedException('Sesión expirada');
    const hash = this.crypto.sha256(refreshToken);
    const row = await this.prisma.system.refreshToken.findUnique({ where: { tokenHash: hash }, include: { session: true } });
    if (!row) throw new UnauthorizedException('Sesión expirada');
    if (row.usedAt) {
      // Carrera benigna: recargar la página (F5) mientras un refresh está en vuelo aborta la respuesta
      // y el navegador nunca guarda la cookie nueva, así que vuelve a enviar la anterior. Si eso pasa
      // dentro de la ventana de gracia y el token sucesor NUNCA se usó, se reemite la cadena (el
      // sucesor queda invalidado: sigue habiendo un solo token válido). Fuera de ese caso es robo.
      const recovered = await this.recoverRefreshRace(row);
      if (recovered) return recovered;
      await this.revokeSession(row.sessionId, 'REFRESH_REUSE');
      await this.alerts.raise('auth.refresh_reuse', 'HIGH', { sessionId: row.sessionId }, row.session.merchantId ?? undefined);
      throw new UnauthorizedException('Sesión revocada por seguridad. Inicia sesión de nuevo.');
    }
    if (row.session.revokedAt || row.expiresAt < new Date()) throw new UnauthorizedException('Sesión expirada');

    // Marcado atómico: si dos peticiones usan el mismo token a la vez, solo una gana.
    const marked = await this.prisma.system.refreshToken.updateMany({
      where: { id: row.id, usedAt: null },
      data: { usedAt: new Date() },
    });
    if (marked.count !== 1) {
      await this.revokeSession(row.sessionId, 'REFRESH_REUSE');
      throw new UnauthorizedException('Sesión revocada por seguridad. Inicia sesión de nuevo.');
    }
    const next = this.crypto.randomToken(48);
    await this.prisma.system.$transaction([
      this.prisma.system.refreshToken.create({
        data: { sessionId: row.sessionId, tokenHash: this.crypto.sha256(next), expiresAt: new Date(Date.now() + REFRESH_TTL_MS) },
      }),
      this.prisma.system.authSession.update({ where: { id: row.sessionId }, data: { lastUsedAt: new Date() } }),
    ]);
    return {
      accessToken: await this.signAccess(row.session.userId, row.session.merchantId, row.sessionId),
      refreshToken: next,
      expiresIn: ACCESS_TTL_SEC,
    };
  }

  /** Ventana de gracia para la carrera de recarga descrita en refresh(). */
  private static readonly REFRESH_REUSE_GRACE_MS = 30_000;

  private async recoverRefreshRace(row: { id: string; sessionId: string; usedAt: Date | null; expiresAt: Date; session: { userId: string; merchantId: string | null; revokedAt: Date | null } }): Promise<Tokens | null> {
    const now = Date.now();
    if (!row.usedAt || now - row.usedAt.getTime() > AuthService.REFRESH_REUSE_GRACE_MS) return null;
    if (row.session.revokedAt || row.expiresAt.getTime() < now) return null;
    // Sucesores emitidos al usar este token: deben existir y no haberse usado nunca.
    const successors = await this.prisma.system.refreshToken.findMany({
      where: { sessionId: row.sessionId, id: { not: row.id }, createdAt: { gte: row.usedAt } },
      select: { id: true, usedAt: true },
    });
    if (!successors.length || successors.some((s) => s.usedAt)) return null;
    // Invalidación atómica: si otra petición ya los usó, no hay recuperación (se trata como robo).
    const invalidated = await this.prisma.system.refreshToken.updateMany({
      where: { id: { in: successors.map((s) => s.id) }, usedAt: null },
      data: { usedAt: new Date() },
    });
    if (invalidated.count !== successors.length) return null;
    const next = this.crypto.randomToken(48);
    await this.prisma.system.$transaction([
      this.prisma.system.refreshToken.create({
        data: { sessionId: row.sessionId, tokenHash: this.crypto.sha256(next), expiresAt: new Date(now + REFRESH_TTL_MS) },
      }),
      this.prisma.system.authSession.update({ where: { id: row.sessionId }, data: { lastUsedAt: new Date() } }),
    ]);
    return {
      accessToken: await this.signAccess(row.session.userId, row.session.merchantId, row.sessionId),
      refreshToken: next,
      expiresIn: ACCESS_TTL_SEC,
    };
  }

  async revokeSession(sessionId: string, reason = 'LOGOUT') {
    await this.prisma.system.authSession.updateMany({
      where: { id: sessionId, revokedAt: null },
      data: { revokedAt: new Date(), revokeReason: reason },
    });
    await this.redis.client.set(revokedSessionKey(sessionId), '1', 'EX', ACCESS_TTL_SEC + 60).catch(() => undefined);
  }

  async revokeAllSessions(userId: string, reason: string, exceptSessionId?: string) {
    const sessions = await this.prisma.system.authSession.findMany({
      where: { userId, revokedAt: null, id: exceptSessionId ? { not: exceptSessionId } : undefined },
      select: { id: true },
    });
    for (const s of sessions) await this.revokeSession(s.id, reason);
  }

  async logoutByRefresh(refreshToken: string | undefined) {
    if (!refreshToken) return;
    const row = await this.prisma.system.refreshToken.findUnique({ where: { tokenHash: this.crypto.sha256(refreshToken) } });
    if (row) await this.revokeSession(row.sessionId);
  }

  async listSessions(userId: string) {
    return this.prisma.system.authSession.findMany({
      where: { userId, revokedAt: null },
      select: { id: true, ip: true, userAgent: true, createdAt: true, lastUsedAt: true },
      orderBy: { lastUsedAt: 'desc' },
      take: 50,
    });
  }

  async revokeOwnSession(userId: string, sessionId: string) {
    const s = await this.prisma.system.authSession.findFirst({ where: { id: sessionId, userId } });
    if (!s) throw new BadRequestException('Sesión no encontrada');
    await this.revokeSession(sessionId);
  }

  async switchMerchant(userId: string, sessionId: string, merchantId: string) {
    const m = await this.prisma.system.membership.findFirst({ where: { userId, merchantId, active: true } });
    if (!m) throw new ForbiddenException('No perteneces a ese comercio');
    await this.prisma.system.authSession.update({ where: { id: sessionId }, data: { merchantId } });
    return { accessToken: await this.signAccess(userId, merchantId, sessionId), expiresIn: ACCESS_TTL_SEC };
  }

  // ───────────── Perfil ─────────────

  async me(userId: string) {
    const c = ctx();
    const user = await this.prisma.system.user.findUniqueOrThrow({
      where: { id: userId },
      select: { id: true, email: true, name: true, phone: true, emailVerifiedAt: true, mfaEnabled: true, isPlatformAdmin: true, tourStatus: true, tourAt: true },
    });
    const memberships = await this.prisma.system.membership.findMany({
      where: { userId, active: true, merchant: { deletedAt: null } },
      select: { role: true, merchant: { select: { id: true, name: true, slug: true, logoKey: true, onboardingDone: true } } },
    });
    const sessionMerchant = c.sessionId
      ? (await this.prisma.system.authSession.findUnique({ where: { id: c.sessionId }, select: { merchantId: true } }))?.merchantId
      : null;
    const current = memberships.find((m) => m.merchant.id === sessionMerchant) ?? null;
    const plan = current ? await this.plans.planFor(current.merchant.id) : null;
    return {
      user,
      merchants: memberships.map((m) => ({ ...m.merchant, role: m.role })),
      currentMerchantId: current?.merchant.id ?? null,
      role: current?.role ?? null,
      plan,
      mfaRecommended: !!current && ['OWNER', 'ADMIN'].includes(current.role) && !user.mfaEnabled,
      mfaEnforced: env().MFA_ENFORCED && !!current && ['OWNER', 'ADMIN'].includes(current.role) && !user.mfaEnabled,
    };
  }

  /** Guarda que el usuario terminó o saltó el recorrido guiado (por usuario, en cualquier equipo). */
  async updateName(userId: string, name: string) {
    const user = await this.prisma.system.user.update({ where: { id: userId }, data: { name }, select: { id: true, name: true } });
    // Los permisos cacheados llevan el nombre (auditoría, Chat Center): se refrescan.
    await this.redis.delPrefix(`principal:${userId}:`);
    return user;
  }

  async setTourStatus(userId: string, status: 'COMPLETED' | 'SKIPPED') {
    const user = await this.prisma.system.user.update({ where: { id: userId }, data: { tourStatus: status, tourAt: new Date() }, select: { tourStatus: true, tourAt: true } });
    return user;
  }

  async changePassword(userId: string, sessionId: string | undefined, current: string, next: string) {
    const user = await this.prisma.system.user.findUniqueOrThrow({ where: { id: userId } });
    if (!(await argon2.verify(user.passwordHash, current).catch(() => false))) throw new BadRequestException('Contraseña actual incorrecta');
    await this.prisma.system.user.update({ where: { id: userId }, data: { passwordHash: await this.hashPassword(next) } });
    await this.revokeAllSessions(userId, 'PASSWORD_CHANGED', sessionId);
  }

  // ───────────── MFA TOTP ─────────────

  async mfaSetup(userId: string) {
    const user = await this.prisma.system.user.findUniqueOrThrow({ where: { id: userId } });
    if (user.mfaEnabled) throw new BadRequestException('MFA ya está activo');
    const secret = authenticator.generateSecret(20);
    await this.prisma.system.user.update({ where: { id: userId }, data: { mfaSecretEnc: this.crypto.encrypt(secret) } });
    const otpauth = authenticator.keyuri(user.email, 'VendeYa', secret);
    return { otpauth, qrDataUrl: await QRCode.toDataURL(otpauth), secret };
  }

  async mfaEnable(userId: string, code: string) {
    const user = await this.prisma.system.user.findUniqueOrThrow({ where: { id: userId } });
    const secret = this.crypto.decrypt(user.mfaSecretEnc);
    if (!secret || !authenticator.check(code, secret)) throw new BadRequestException('Código incorrecto');
    await this.prisma.system.user.update({ where: { id: userId }, data: { mfaEnabled: true } });
    await this.audit.log('user.mfa_enabled', 'User', userId);
  }

  async mfaDisable(userId: string, code: string, password: string) {
    const user = await this.prisma.system.user.findUniqueOrThrow({ where: { id: userId } });
    const secret = this.crypto.decrypt(user.mfaSecretEnc);
    const passOk = await argon2.verify(user.passwordHash, password).catch(() => false);
    if (!passOk || !secret || !authenticator.check(code, secret)) throw new BadRequestException('Datos incorrectos');
    await this.prisma.system.user.update({ where: { id: userId }, data: { mfaEnabled: false, mfaSecretEnc: null } });
    await this.audit.log('user.mfa_disabled', 'User', userId);
  }

  // ───────────── Verificación de correo y recuperación ─────────────

  async sendVerification(userId: string, email: string) {
    const token = this.crypto.randomToken(32);
    await this.prisma.system.emailToken.create({
      data: { userId, type: 'VERIFY', tokenHash: this.crypto.sha256(token), expiresAt: new Date(Date.now() + 48 * 3600_000) },
    });
    await this.mail.send(email, 'Verifica tu correo en VendeYa', {
      title: '¡Bienvenido a VendeYa! Confirma tu correo',
      preheader: 'Un clic y tu tienda queda lista para vender.',
      paragraphs: ['Gracias por crear tu cuenta. Confirma tu correo para activar todas las funciones de tu tienda: pedidos, WhatsApp, facturación y más.'],
      action: { url: `${env().PANEL_URL}/verificar-correo?token=${token}`, label: 'Confirmar mi correo' },
      note: 'El enlace vence en 48 horas. Si no creaste una cuenta en VendeYa, ignora este correo.',
    });
  }

  async resendVerification(userId: string) {
    const user = await this.prisma.system.user.findUniqueOrThrow({ where: { id: userId } });
    if (user.emailVerifiedAt) return;
    const n = await this.redis.hit(`verify-resend:${userId}`, 3600);
    if (n > 3) throw new ForbiddenException('Ya enviamos varios correos. Revisa tu bandeja o espera una hora.');
    await this.sendVerification(user.id, user.email);
  }

  async verifyEmail(token: string) {
    const row = await this.consumeToken(token, 'VERIFY');
    await this.prisma.system.user.update({ where: { id: row.userId }, data: { emailVerifiedAt: new Date() } });
    await this.redis.delPrefix(`principal:${row.userId}:`);
  }

  async forgotPassword(email: string) {
    const user = await this.prisma.system.user.findUnique({ where: { email } });
    // Respuesta idéntica exista o no la cuenta (evita enumeración).
    if (!user || user.deletedAt) return;
    const n = await this.redis.hit(`forgot:${user.id}`, 3600);
    if (n > 3) return;
    const token = this.crypto.randomToken(32);
    await this.prisma.system.emailToken.create({
      data: { userId: user.id, type: 'RESET', tokenHash: this.crypto.sha256(token), expiresAt: new Date(Date.now() + 30 * 60_000) },
    });
    await this.mail.send(user.email, 'Recupera tu contraseña de VendeYa', {
      title: 'Cambia tu contraseña',
      preheader: 'El enlace vence en 30 minutos.',
      greeting: user.name ? `Hola ${user.name.split(' ')[0]},` : 'Hola,',
      paragraphs: ['Recibimos una solicitud para cambiar la contraseña de tu cuenta de VendeYa. Toca el botón para crear una nueva.'],
      callout: { tone: 'warning', text: 'Por seguridad, el enlace vence en 30 minutos y solo sirve una vez.' },
      action: { url: `${env().PANEL_URL}/restablecer?token=${token}`, label: 'Crear nueva contraseña' },
      note: 'Si no pediste este cambio, ignora este correo: tu contraseña sigue igual y nadie puede entrar sin ella.',
    });
  }

  async resetPassword(token: string, password: string) {
    const row = await this.consumeToken(token, 'RESET');
    await this.prisma.system.user.update({
      where: { id: row.userId },
      data: { passwordHash: await this.hashPassword(password), failedLogins: 0, lockedUntil: null },
    });
    await this.revokeAllSessions(row.userId, 'PASSWORD_RESET');
  }

  private async consumeToken(token: string, type: 'VERIFY' | 'RESET') {
    const row = await this.prisma.system.emailToken.findUnique({ where: { tokenHash: this.crypto.sha256(token) } });
    if (!row || row.type !== type || row.usedAt || row.expiresAt < new Date()) {
      throw new BadRequestException('El enlace no es válido o ya venció');
    }
    const used = await this.prisma.system.emailToken.updateMany({ where: { id: row.id, usedAt: null }, data: { usedAt: new Date() } });
    if (used.count !== 1) throw new BadRequestException('El enlace no es válido o ya venció');
    return row;
  }

  async invalidatePrincipal(userId: string, merchantId?: string) {
    await this.redis.del(principalCacheKey(userId, merchantId));
  }
}

export const RESERVED_SLUGS = new Set(['api', 'admin', 'www', 'app', 'panel', 'ops', 't', 'static', 'assets', 'vendeya', 'soporte', 'help']);
