import type { Config } from 'tailwindcss';

/** Los colores salen de variables CSS (tripletas RGB) generadas por el motor de temas (utils/theme.ts). */
const c = (name: string) => `rgb(var(--c-${name}) / <alpha-value>)`;

/**
 * Tamaños de texto multiplicados por --fs (escala tipográfica por nivel del editor visual; ver
 * typographyCss en utils/theme.ts). Sin escala definida --fs no existe y el valor es el de Tailwind.
 */
const fs = (size: number, line: number | string): [string, { lineHeight: string }] => [
  `calc(${size}rem * var(--fs, 1))`,
  { lineHeight: typeof line === 'number' ? `calc(${line}rem * var(--fs, 1))` : line },
];

export default {
  content: ['./components/**/*.vue', './pages/**/*.vue', './app.vue', './error.vue', './composables/**/*.ts', './utils/**/*.ts'],
  darkMode: ['class', '[data-mode="dark"]'],
  // Clases construidas dinámicamente desde tokens (cardStyle) y estados de disponibilidad.
  safelist: ['card-minimal', 'card-shadow', 'card-border', 'card-full-image', 'card-glass', 'card-lift', 'badge-ok', 'badge-warn', 'badge-off', 'badge-info'],
  theme: {
    extend: {
      colors: {
        bg: c('bg'),
        surface: c('surface'),
        ink: c('text'),
        muted: c('muted'),
        primary: c('primary'),
        'on-primary': c('on-primary'),
        'primary-text': c('primary-text'),
        'primary-soft': c('primary-soft'),
        accent: c('accent'),
        'on-accent': c('on-accent'),
        line: c('border'),
        danger: c('danger'),
      },
      borderRadius: {
        theme: 'var(--radius)',
        'theme-lg': 'var(--radius-lg)',
        'theme-sm': 'var(--radius-sm)',
      },
      spacing: {
        d1: 'calc(var(--space) * 0.5)',
        d2: 'var(--space)',
        d3: 'calc(var(--space) * 1.5)',
        d4: 'calc(var(--space) * 2)',
        d6: 'calc(var(--space) * 3)',
      },
      fontSize: {
        xs: fs(0.75, 1),
        sm: fs(0.875, 1.25),
        base: fs(1, 1.5),
        lg: fs(1.125, 1.75),
        xl: fs(1.25, 1.75),
        '2xl': fs(1.5, 2),
        '3xl': fs(1.875, 2.25),
        '4xl': fs(2.25, 2.5),
        '5xl': fs(3, '1'),
        '6xl': fs(3.75, '1'),
        '7xl': fs(4.5, '1'),
        '8xl': fs(6, '1'),
        '9xl': fs(8, '1'),
      },
      fontFamily: {
        heading: ['var(--font-heading)'],
        body: ['var(--font-body)'],
      },
      keyframes: {
        bump: { '0%,100%': { transform: 'scale(1)' }, '40%': { transform: 'scale(1.3)' } },
        shimmer: { '100%': { transform: 'translateX(100%)' } },
        'fade-up': { from: { opacity: '0', transform: 'translateY(8px)' }, to: { opacity: '1', transform: 'none' } },
        pop: { '0%': { transform: 'scale(.9)' }, '60%': { transform: 'scale(1.06)' }, '100%': { transform: 'scale(1)' } },
      },
      animation: {
        bump: 'bump .45s cubic-bezier(.3,1.6,.6,1)',
        'fade-up': 'fade-up .35s ease-out both',
        pop: 'pop .3s ease-out',
        shimmer: 'shimmer 1.4s infinite',
      },
    },
  },
  plugins: [],
} satisfies Config;
