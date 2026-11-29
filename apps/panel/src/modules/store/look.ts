import { derivePalette, relativeLuminance, sectionPalette, type Palette, type SectionBackground, type ThemeTokens } from '@vendeya/shared';
import { Banknote, Clock, CreditCard, Gift, Heart, Leaf, MessageCircle, Package, ShieldCheck, Sparkles, Star, Store, Tag, Truck } from 'lucide-vue-next';
import type { Component } from 'vue';
import { fontStack } from './api';

/** Íconos de beneficios (lista blanca del tema → componentes de lucide). */
export const BENEFIT_ICON_COMPONENTS: Record<string, Component> = {
  truck: Truck,
  shield: ShieldCheck,
  card: CreditCard,
  clock: Clock,
  gift: Gift,
  star: Star,
  leaf: Leaf,
  chat: MessageCircle,
  store: Store,
  tag: Tag,
  heart: Heart,
  sparkles: Sparkles,
  cash: Banknote,
  box: Package,
};

type LookTokens = Pick<ThemeTokens, 'buttonStyle' | 'radius' | 'headingCase' | 'fontHeading'>;

/** Estilo de botón según el token `buttonStyle`, sobre una paleta (global o de sección). */
export function buttonCss(t: LookTokens, p: Palette, scale = 1): Record<string, string> {
  const radius = t.buttonStyle === 'pill' ? '999px' : t.buttonStyle === 'square' ? '0' : `${Math.round(Math.min(t.radius, 14) * scale)}px`;
  if (t.buttonStyle === 'outline') return { background: 'transparent', color: p.primaryText, border: `${scale < 1 ? 1 : 1.5}px solid ${p.primaryText}`, borderRadius: `${Math.round(Math.min(t.radius, 14) * scale)}px` };
  return { background: p.primary, color: p.onPrimary, borderRadius: radius, border: '1px solid transparent' };
}

/** Estilo de títulos (tipografía y mayúsculas). */
export function headingCss(t: LookTokens): Record<string, string> {
  return {
    fontFamily: fontStack(t.fontHeading),
    ...(t.headingCase === 'upper' ? { textTransform: 'uppercase', letterSpacing: '0.06em' } : {}),
  };
}

/** Paleta efectiva de una sección: la global o la del fondo elegido (AA garantizado). */
export function paletteFor(main: Palette, bg: SectionBackground | undefined): Palette {
  if (bg === 'surface') return { ...main, background: main.surface };
  return sectionPalette(main, bg) ?? main;
}

/** Paleta a partir de tokens parciales de plantilla. */
export function paletteOf(tokens: Omit<ThemeTokens, 'preset' | 'showWhatsappButton'>): Palette {
  return derivePalette({ ...tokens, showWhatsappButton: false } as ThemeTokens);
}

export const RATIO_CLASS = { auto: '', square: 'aspect-square', portrait: 'aspect-[3/4]', landscape: 'aspect-[4/3]' } as const;

/**
 * Estilo de tarjeta según el token `cardStyle` (vista previa y miniaturas; la tienda tiene el suyo).
 * `radius` en px. El vidrio se aclara u oscurece según la luminosidad del fondo.
 */
export function cardCss(style: ThemeTokens['cardStyle'], p: Palette, radius: number): Record<string, string> {
  const c: Record<string, string> = { borderRadius: `${radius}px`, overflow: 'hidden', background: p.surface, color: p.text };
  const darkBg = relativeLuminance(p.background) < 0.4;
  switch (style) {
    case 'shadow':
      c.boxShadow = darkBg ? '0 2px 10px rgb(0 0 0 / .5)' : '0 2px 10px rgb(15 23 42 / .12)';
      break;
    case 'border':
      c.border = `1px solid ${p.border}`;
      break;
    case 'minimal':
      c.background = 'transparent';
      break;
    case 'glass':
      c.background = darkBg ? 'rgb(255 255 255 / .08)' : 'rgb(255 255 255 / .55)';
      c.border = darkBg ? '1px solid rgb(255 255 255 / .16)' : '1px solid rgb(255 255 255 / .7)';
      c.backdropFilter = 'blur(10px)';
      c.boxShadow = '0 4px 16px rgb(15 23 42 / .10)';
      break;
    case 'lift':
      c.boxShadow = darkBg ? '0 12px 24px -10px rgb(0 0 0 / .7)' : '0 12px 24px -10px rgb(15 23 42 / .35)';
      c.transform = 'translateY(-1px)';
      break;
    default:
      break;
  }
  return c;
}
