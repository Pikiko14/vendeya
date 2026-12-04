import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { ROLE_LABELS, ROLES, type Role } from '@vendeya/shared';
import * as argon2 from 'argon2';
import { Transform } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsEmail, IsIn, IsOptional, IsString, IsUUID, Length, Matches, MaxLength } from 'class-validator';
import { principalCacheKey } from '../common/access.guard';
import { AuditService } from '../audit/audit.service';
import { ctx, requireMerchantId, runAsMerchant } from '../common/context';
import { CryptoService } from '../common/crypto.service';
import { RedisService } from '../common/redis.service';
import { env } from '../config/env';
import { MerchantBrandService } from '../mail/merchant-brand.service';
import { MailService } from '../mail/mail.service';
import { PlansService } from '../plans/plans.service';
import { PrismaService } from '../prisma/prisma.service';
import { AuthService } from '../auth/auth.service';
import { PASSWORD_MSG, PASSWORD_RULE } from '../auth/auth.dto';

const lower = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().toLowerCase() : value);

export class InviteDto {
  @Transform(lower) @IsEmail() @MaxLength(160) email: string;
  @IsIn(ROLES as unknown as string[]) role: Role;
  @IsOptional() @IsArray() @ArrayMaxSize(50) @IsUUID('4', { each: true }) locationIds?: string[];
}

export class UpdateMemberDto {
  @IsOptional() @IsIn(ROLES as unknown as string[]) role?: Role;
  @IsOptional() @IsBoolean() allLocations?: boolean;
  @IsOptional() @IsArray() @ArrayMaxSize(50) @IsUUID('4', { each: true }) locationIds?: string[];
}

export class AcceptInvitationDto {
  @IsString() @Length(20, 200) token: string;
  @IsOptional() @IsString() @Length(2, 80) name?: string;
  @IsString() @Matches(PASSWORD_RULE, { message: PASSWORD_MSG }) password: string;
}

const USER_PUBLIC = { id: true, name: true, email: true, phone: true, mfaEnabled: true, lastLoginAt: true } as const;

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly crypto: CryptoService,
    private readonly mail: MailService,
    private readonly brand: MerchantBrandService,
    private readonly plans: PlansService,
    private readonly redis: RedisService,
    private readonly auth: AuthService,
  ) {}

  async list() {
    const [members, invitations] = await Promise.all([
      this.prisma.db.membership.findMany({
        where: { active: true },
        include: { user: { select: USER_PUBLIC } },
        orderBy: { createdAt: 'asc' },
      }),
      this.prisma.db.invitation.findMany({
        where: { acceptedAt: null, revokedAt: null, expiresAt: { gt: new Date() } },
        select: { id: true, email: true, role: true, locationIds: true, expiresAt: true, createdAt: true },
      }),
    ]);
    return { members, invitations };
  }

  private assertCanGrant(role: Role) {
    const me = ctx().role;
    if ((role === 'OWNER' || role === 'ADMIN') && me !== 'OWNER') {
      throw new ForbiddenException('Solo el propietario puede asignar roles de propietario o administrador');
    }
  }

  private async validLocations(ids?: string[]) {
    if (!ids?.length) return [];
    const found = await this.prisma.db.location.count({ where: { id: { in: ids }, deletedAt: null } });
    if (found !== new Set(ids).size) throw new BadRequestException('Sede inválida');
    return [...new Set(ids)];
  }

  async invite(dto: InviteDto) {
    this.assertCanGrant(dto.role);
    // El cajero opera cajas de sedes concretas: debe tener al menos una sede asignada.
    if (dto.role === 'CASHIER' && !dto.locationIds?.length) throw new BadRequestException('Asigna al menos una sede al cajero');
    await this.plans.assertLimit('users');
    const merchantId = requireMerchantId();
    const existing = await this.prisma.system.user.findUnique({ where: { email: dto.email }, select: { id: true } });
    if (existing) {
      const member = await this.prisma.db.membership.findFirst({ where: { userId: existing.id, active: true } });
      if (member) throw new BadRequestException('Esa persona ya es parte del equipo');
    }
    const locationIds = await this.validLocations(dto.locationIds);
    const token = this.crypto.randomToken(32);
    const inv = await this.prisma.db.invitation.create({
      data: {
        email: dto.email,
        role: dto.role,
        locationIds,
        tokenHash: this.crypto.sha256(token),
        expiresAt: new Date(Date.now() + 7 * 86_400_000),
        invitedById: ctx().userId!,
      } as never,
    });
    const merchant = await this.prisma.db.merchant.findFirstOrThrow({ select: { name: true } });
    await this.mail.send(dto.email, `Te invitaron a ${merchant.name} en VendeYa`, {
      title: `Te invitaron a ${merchant.name}`,
      preheader: `Únete al equipo de ${merchant.name} en VendeYa.`,
      greeting: 'Hola,',
      paragraphs: [`${merchant.name} te invitó a su equipo en VendeYa, donde manejan pedidos, inventario y ventas por WhatsApp. Acepta la invitación y crea tu contraseña para empezar.`],
      details: [
        { label: 'Negocio', value: merchant.name },
        { label: 'Tu rol', value: ROLE_LABELS[dto.role as Role] ?? String(dto.role) },
        { label: 'Vence', value: 'En 7 días' },
      ],
      action: { url: `${env().PANEL_URL}/invitacion?token=${token}`, label: 'Aceptar invitación' },
      note: 'Si no esperabas esta invitación, ignora este correo.',
      brand: await this.brand.current(),
    });
    await this.audit.log('user.invite', 'Invitation', inv.id, null, { email: dto.email, role: dto.role, locationIds });
    return { id: inv.id, email: inv.email, role: inv.role, expiresAt: inv.expiresAt, merchantId };
  }

  async revokeInvitation(id: string) {
    const r = await this.prisma.db.invitation.updateMany({ where: { id, acceptedAt: null }, data: { revokedAt: new Date() } });
    if (!r.count) throw new NotFoundException('Invitación no encontrada');
    await this.audit.log('user.invite_revoked', 'Invitation', id);
  }

  async updateMember(id: string, dto: UpdateMemberDto) {
    const m = await this.prisma.db.membership.findFirst({ where: { id, active: true } });
    if (!m) throw new NotFoundException('Miembro no encontrado');
    if (dto.role) this.assertCanGrant(dto.role);
    if (m.role === 'OWNER' && ctx().role !== 'OWNER') throw new ForbiddenException('No puedes modificar al propietario');
    if (m.role === 'OWNER' && dto.role && dto.role !== 'OWNER') await this.assertAnotherOwner(m.userId);
    const locationIds = dto.locationIds ? await this.validLocations(dto.locationIds) : undefined;
    if ((dto.role ?? m.role) === 'CASHIER' && !(locationIds ?? m.locationIds).length) throw new BadRequestException('Asigna al menos una sede al cajero');
    const updated = await this.prisma.db.membership.update({
      where: { id },
      data: { role: dto.role, allLocations: dto.allLocations, locationIds },
    });
    await this.redis.del(principalCacheKey(m.userId, m.merchantId));
    await this.audit.log('user.role_change', 'Membership', id, m, updated);
    return updated;
  }

  async removeMember(id: string) {
    const m = await this.prisma.db.membership.findFirst({ where: { id, active: true } });
    if (!m) throw new NotFoundException('Miembro no encontrado');
    if (m.userId === ctx().userId) throw new BadRequestException('No puedes eliminarte a ti mismo');
    if (m.role === 'OWNER') {
      if (ctx().role !== 'OWNER') throw new ForbiddenException('No puedes eliminar al propietario');
      await this.assertAnotherOwner(m.userId);
    }
    await this.prisma.db.membership.update({ where: { id }, data: { active: false } });
    await this.redis.del(principalCacheKey(m.userId, m.merchantId));
    // Cierra sus sesiones en este comercio.
    const sessions = await this.prisma.system.authSession.findMany({
      where: { userId: m.userId, merchantId: m.merchantId, revokedAt: null },
      select: { id: true },
    });
    for (const s of sessions) await this.auth.revokeSession(s.id, 'MEMBER_REMOVED');
    await this.audit.log('user.remove', 'Membership', id, m, null);
  }

  private async assertAnotherOwner(userId: string) {
    const owners = await this.prisma.db.membership.count({ where: { role: 'OWNER', active: true, userId: { not: userId } } });
    if (!owners) throw new BadRequestException('El comercio debe tener al menos un propietario');
  }

  /** Aceptar invitación (público, con token de un solo uso enviado por correo). */
  async accept(dto: AcceptInvitationDto, meta: { ip?: string; userAgent?: string }) {
    const sys = this.prisma.system;
    const inv = await sys.invitation.findUnique({ where: { tokenHash: this.crypto.sha256(dto.token) } });
    if (!inv || inv.acceptedAt || inv.revokedAt || inv.expiresAt < new Date()) {
      throw new BadRequestException('La invitación no es válida o ya venció');
    }
    let user = await sys.user.findUnique({ where: { email: inv.email } });
    if (user) {
      const ok = await argon2.verify(user.passwordHash, dto.password).catch(() => false);
      if (!ok) throw new BadRequestException('Contraseña incorrecta para la cuenta existente');
    } else {
      if (!dto.name) throw new BadRequestException('Escribe tu nombre');
      user = await sys.user.create({
        data: { email: inv.email, name: dto.name, passwordHash: await this.auth.hashPassword(dto.password), emailVerifiedAt: new Date() },
      });
    }
    const claimed = await sys.invitation.updateMany({ where: { id: inv.id, acceptedAt: null }, data: { acceptedAt: new Date() } });
    if (claimed.count !== 1) throw new BadRequestException('La invitación ya fue usada');
    await sys.membership.upsert({
      where: { userId_merchantId: { userId: user.id, merchantId: inv.merchantId } },
      create: { userId: user.id, merchantId: inv.merchantId, role: inv.role, locationIds: inv.locationIds },
      update: { role: inv.role, locationIds: inv.locationIds, active: true },
    });
    await this.redis.del(principalCacheKey(user.id, inv.merchantId));
    await runAsMerchant(inv.merchantId, () => this.audit.log('user.invite_accepted', 'Invitation', inv.id), { userId: user.id });
    return this.auth.createSession(user.id, inv.merchantId, meta);
  }
}
