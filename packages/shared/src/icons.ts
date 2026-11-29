/**
 * Íconos permitidos en la tienda (nombres de Lucide en kebab-case). Lista blanca: el comercio
 * solo elige un nombre; el catálogo y el panel lo dibujan con su componente. Nunca SVG propio.
 * Verificados contra lucide-vue-next 0.544.0.
 */
export const STORE_ICONS = [
  'truck', 'package', 'shield-check', 'shield', 'credit-card', 'banknote', 'wallet', 'clock', 'calendar', 'gift',
  'star', 'heart', 'leaf', 'sprout', 'message-circle', 'message-square', 'phone', 'mail', 'map-pin', 'store',
  'shopping-bag', 'shopping-cart', 'tag', 'tags', 'percent', 'sparkles', 'award', 'badge-check', 'thumbs-up', 'smile',
  'users', 'user', 'headphones', 'zap', 'flame', 'coffee', 'utensils', 'pizza', 'cake', 'ice-cream-cone',
  'wine', 'beer', 'apple', 'carrot', 'fish', 'beef', 'egg', 'milk', 'croissant', 'sandwich',
  'salad', 'soup', 'shirt', 'footprints', 'gem', 'watch', 'glasses', 'scissors', 'palette', 'brush',
  'spray-can', 'flower', 'flower-2', 'trees', 'sun', 'moon', 'snowflake', 'umbrella', 'house', 'sofa',
  'lamp', 'bed', 'bath', 'wrench', 'hammer', 'drill', 'paintbrush', 'ruler', 'plug', 'lightbulb',
  'smartphone', 'laptop', 'monitor', 'tv', 'gamepad-2', 'camera', 'music', 'book', 'book-open', 'pencil',
  'graduation-cap', 'baby', 'dog', 'cat', 'paw-print', 'bike', 'dumbbell', 'trophy', 'medal', 'heart-pulse',
  'pill', 'stethoscope', 'recycle', 'globe', 'plane', 'car', 'rocket', 'lock', 'check', 'circle-check',
  'info', 'circle-help', 'rotate-ccw', 'timer', 'hourglass', 'box', 'boxes', 'warehouse', 'factory', 'building-2',
  'handshake', 'hand-heart', 'megaphone', 'bell', 'send', 'link', 'external-link', 'arrow-right', 'arrow-down', 'chevron-right',
  'play', 'download', 'badge-percent', 'ticket', 'receipt', 'calculator', 'piggy-bank', 'scale', 'baggage-claim', 'sticker',
  'crown', 'diamond', 'feather', 'anchor', 'mountain', 'tent',
] as const;
export type StoreIcon = (typeof STORE_ICONS)[number];

/** Nombres antiguos (plantillas v1) → ícono de Lucide. Se siguen aceptando. */
export const LEGACY_ICON_ALIASES = {
  card: 'credit-card',
  chat: 'message-circle',
  cash: 'banknote',
  box: 'package',
  truck: 'truck',
  shield: 'shield-check',
  clock: 'clock',
  gift: 'gift',
  star: 'star',
  leaf: 'leaf',
  store: 'store',
  tag: 'tag',
  heart: 'heart',
  sparkles: 'sparkles',
} as const satisfies Record<string, StoreIcon>;

/** Todos los valores válidos para un campo de ícono. */
export const ICON_VALUES = [...new Set<string>([...STORE_ICONS, ...Object.keys(LEGACY_ICON_ALIASES)])] as [string, ...string[]];

/** Normaliza un ícono (alias antiguos incluidos); devuelve null si no está en la lista blanca. */
export function resolveIcon(name: string | null | undefined): StoreIcon | null {
  if (!name) return null;
  const alias = (LEGACY_ICON_ALIASES as Record<string, StoreIcon>)[name];
  if (alias) return alias;
  return (STORE_ICONS as readonly string[]).includes(name) ? (name as StoreIcon) : null;
}

/** Nombre del componente de lucide-vue-next para un ícono de la lista (p. ej. 'shield-check' → 'ShieldCheck'). */
export function iconComponentName(icon: StoreIcon): string {
  return icon
    .split('-')
    .map((s) => s.charAt(0).toUpperCase() + s.slice(1))
    .join('');
}
