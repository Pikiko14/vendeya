import { Transform } from 'class-transformer';
import { IsEmail, IsIn, IsOptional, IsString, IsUUID, Length, Matches, MaxLength, MinLength } from 'class-validator';
import { BUSINESS_TYPES } from '@vendeya/shared';

const lower = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().toLowerCase() : value);
const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

/** Política de contraseñas (ASVS 2.1): mínimo 10 caracteres, sin máximo bajo. */
export const PASSWORD_RULE = /^(?=.*[A-Za-z])(?=.*\d).{10,128}$/;
export const PASSWORD_MSG = 'La contraseña debe tener entre 10 y 128 caracteres, con letras y números';

export class RegisterDto {
  @Transform(trim) @IsString() @Length(2, 80) name: string;
  @Transform(lower) @IsEmail() @MaxLength(160) email: string;
  @IsString() @Matches(PASSWORD_RULE, { message: PASSWORD_MSG }) password: string;
  @Transform(trim) @IsString() @Length(2, 80) businessName: string;
  @IsOptional() @IsIn(BUSINESS_TYPES as unknown as string[]) businessType?: string;
  @IsOptional() @IsString() @Matches(/^\+?[0-9 ()-]{7,20}$/) phone?: string;
  /** Aceptación de términos y política de datos (Ley 1581). */
  @IsIn([true], { message: 'Debes aceptar los términos y la política de datos' }) acceptTerms: boolean;
}

export class LoginDto {
  @Transform(lower) @IsEmail() @MaxLength(160) email: string;
  @IsString() @MinLength(1) @MaxLength(128) password: string;
}

export class MfaVerifyDto {
  @IsString() @MaxLength(2000) mfaToken: string;
  @IsString() @Matches(/^\d{6}$/) code: string;
}

export class MfaCodeDto {
  @IsString() @Matches(/^\d{6}$/) code: string;
}

export class MfaDisableDto {
  @IsString() @Matches(/^\d{6}$/) code: string;
  @IsString() @MaxLength(128) password: string;
}

export class EmailDto {
  @Transform(lower) @IsEmail() @MaxLength(160) email: string;
}

export class TokenDto {
  @IsString() @Length(20, 200) token: string;
}

export class ResetPasswordDto {
  @IsString() @Length(20, 200) token: string;
  @IsString() @Matches(PASSWORD_RULE, { message: PASSWORD_MSG }) password: string;
}

export class ChangePasswordDto {
  @IsString() @MaxLength(128) currentPassword: string;
  @IsString() @Matches(PASSWORD_RULE, { message: PASSWORD_MSG }) newPassword: string;
}

/** Estado del recorrido guiado del panel. */
/** Cambiar el nombre propio desde "Mi perfil". */
export class UpdateMeDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : value))
  @IsString()
  @Length(2, 80)
  @Matches(/^[^<>{}\[\]\\`$]*$/, { message: 'El nombre tiene caracteres no permitidos' })
  name: string;
}

export class TourStatusDto {
  @IsIn(['COMPLETED', 'SKIPPED']) status: 'COMPLETED' | 'SKIPPED';
}

export class SwitchMerchantDto {
  @IsUUID() merchantId: string;
}
