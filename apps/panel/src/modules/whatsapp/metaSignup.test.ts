import { describe, expect, it } from 'vitest';
import { parseSignupMessage } from './metaSignup';

const msg = (event: string, data: Record<string, unknown> = {}) => JSON.stringify({ type: 'WA_EMBEDDED_SIGNUP', event, data });

describe('parseSignupMessage', () => {
  it('acepta FINISH de facebook.com con IDs numéricos', () => {
    expect(parseSignupMessage('https://www.facebook.com', msg('FINISH', { phone_number_id: '123456', waba_id: '654321' }))).toEqual({ kind: 'finish', phoneNumberId: '123456', wabaId: '654321' });
    expect(parseSignupMessage('https://web.facebook.com', { type: 'WA_EMBEDDED_SIGNUP', event: 'FINISH_ONLY_WABA', data: { phone_number_id: '111111', waba_id: '222222' } })?.kind).toBe('finish');
  });
  it('ignora otros orígenes y mensajes ajenos', () => {
    expect(parseSignupMessage('https://evil.com', msg('FINISH', { phone_number_id: '123456', waba_id: '654321' }))).toBeNull();
    expect(parseSignupMessage('https://facebook.com.evil.com', msg('FINISH', { phone_number_id: '123456', waba_id: '654321' }))).toBeNull();
    expect(parseSignupMessage('https://www.facebook.com', 'no-json')).toBeNull();
    expect(parseSignupMessage('https://www.facebook.com', { type: 'OTRO' })).toBeNull();
  });
  it('rechaza IDs no numéricos y reporta cancelación', () => {
    expect(parseSignupMessage('https://www.facebook.com', msg('FINISH', { phone_number_id: 'abc', waba_id: '654321' }))?.kind).toBe('error');
    expect(parseSignupMessage('https://www.facebook.com', msg('CANCEL', { current_step: 'PHONE_NUMBER_SETUP' }))).toEqual({ kind: 'cancel', step: 'PHONE_NUMBER_SETUP' });
  });
});
