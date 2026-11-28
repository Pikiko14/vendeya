/**
 * UI de botones y listas de WhatsApp con respaldo en texto numerado.
 * Adaptado de app-calendar (apps/api/src/whatsapp/whatsapp-bot-ui.ts).
 */
export type BotAction = {
  id: string;
  title: string;
  description?: string;
};

export type BotReply = {
  reply: string;
  state: string;
  actions?: BotAction[];
};

export function navActions(): BotAction[] {
  return [
    { id: 'nav:back', title: 'Atrás' },
    { id: 'nav:menu', title: 'Menú' },
  ];
}

export function choiceActions(
  labels: Array<string | { title: string; description?: string }>,
  opts?: { includeNav?: boolean; startAt?: number },
): BotAction[] {
  const start = opts?.startAt ?? 1;
  const actions: BotAction[] = labels.map((label, i) => {
    const n = start + i;
    if (typeof label === 'string') {
      return {
        id: `opt:${n}`,
        title: truncate(`${n}. ${label}`, 24),
        description: label.length > 24 ? truncate(label, 72) : undefined,
      };
    }
    return {
      id: `opt:${n}`,
      title: truncate(`${n}. ${label.title}`, 24),
      description: label.description
        ? truncate(label.description, 72)
        : undefined,
    };
  });
  if (opts?.includeNav !== false) {
    actions.push(...navActions());
  }
  return actions;
}

/**
 * Convierte acciones a texto numerado (Baileys MD no entrega botones
 * de forma fiable en móviles personales).
 */
export function formatReplyWithActions(
  text: string,
  actions?: BotAction[],
): string {
  if (!actions?.length) return text;

  const choices = actions.filter(
    (a) => a.id.startsWith('menu:') || a.id.startsWith('opt:'),
  );
  const hasNumberedList = /^\s*\d+[.)]?\s+\S/m.test(text);
  const parts: string[] = [text.trimEnd()];

  if (choices.length && !hasNumberedList) {
    const lines = choices.map((a) => {
      const n = a.id.split(':')[1] || '';
      const label = a.title.replace(/^\d+\.\s*/, '').trim();
      return `${n}. ${label}`;
    });
    parts.push(lines.join('\n'));
  }

  return parts.join('\n\n');
}

export function resolveInteractiveInput(raw: string): string {
  const t = raw.trim();
  if (t === 'nav:back') return '*';
  if (t === 'nav:menu') return 'MENU';
  if (t.startsWith('menu:')) return t.slice(5);
  if (t.startsWith('opt:')) return t.slice(4);
  return t;
}

function truncate(s: string, max: number) {
  const clean = s.replace(/\s+/g, ' ').trim();
  return clean.length <= max ? clean : `${clean.slice(0, max - 1)}…`;
}

// ---------------------------------------------------------------------------
// Botones / listas interactivas (nativeFlow)
// ---------------------------------------------------------------------------

/** Límites de WhatsApp para mensajes interactivos. */
export const WA_LIMITS = {
  quickReplies: 3,
  listRows: 10,
  buttonTitle: 20,
  rowTitle: 24,
  rowDescription: 72,
  body: 1024,
  listButton: 20,
} as const;

export type NativeFlowButton = { name: string; buttonParamsJson: string };

export type InteractivePayload = {
  body: string;
  buttons: NativeFlowButton[];
  page: number;
  totalPages: number;
};

const isNav = (a: BotAction) => a.id.startsWith('nav:');

/**
 * Divide las acciones en páginas de máximo 10 filas (límite de listas de
 * WhatsApp). Las acciones de navegación (Atrás/Menú) van en todas las páginas
 * y, si hay más páginas, se agrega la fila "Ver más".
 */
export function paginateActions(actions: BotAction[], page = 1) {
  const nav = actions.filter(isNav);
  const choices = actions.filter((a) => !isNav(a));
  if (actions.length <= WA_LIMITS.listRows) {
    return { rows: actions, page: 1, totalPages: 1 };
  }
  const perPage = Math.max(1, WA_LIMITS.listRows - nav.length - 1);
  const totalPages = Math.ceil(choices.length / perPage);
  const p = Math.min(Math.max(1, page), totalPages);
  const slice = choices.slice((p - 1) * perPage, p * perPage);
  const rows: BotAction[] = [...slice];
  if (p < totalPages) {
    rows.push({
      id: `page:${p + 1}`,
      title: `Ver más (${p + 1}/${totalPages})`,
      description: 'Más opciones',
    });
  } else if (totalPages > 1) {
    rows.push({ id: 'page:1', title: 'Volver al inicio', description: 'Primeras opciones' });
  }
  rows.push(...nav);
  return { rows, page: p, totalPages };
}

/** Texto del mensaje interactivo (máx. 1024 caracteres). */
export function interactiveBody(text: string): string {
  const clean = text.trimEnd();
  if (clean.length <= WA_LIMITS.body) return clean;
  const hint = '\n…\nToca «Ver opciones» para ver todas.';
  const lines = clean.split('\n');
  const out: string[] = [];
  for (const line of lines) {
    if ([...out, line].join('\n').length + hint.length > WA_LIMITS.body) break;
    out.push(line);
  }
  return out.join('\n') + hint;
}

const cut = (s: string, max: number) => {
  const c = s.replace(/\s+/g, ' ').trim();
  return c.length <= max ? c : `${c.slice(0, max - 1)}…`;
};

/**
 * Construye el contenido nativeFlow: hasta 3 botones de respuesta rápida,
 * o una lista desplegable (con paginación) si hay más opciones.
 */
export function buildInteractivePayload(
  text: string,
  actions: BotAction[],
  page = 1,
): InteractivePayload {
  if (actions.length <= WA_LIMITS.quickReplies) {
    return {
      body: interactiveBody(text),
      page: 1,
      totalPages: 1,
      buttons: actions.map((a) => ({
        name: 'quick_reply',
        buttonParamsJson: JSON.stringify({
          display_text: cut(a.title, WA_LIMITS.buttonTitle),
          id: a.id,
        }),
      })),
    };
  }
  const { rows, page: p, totalPages } = paginateActions(actions, page);
  return {
    body: interactiveBody(text),
    page: p,
    totalPages,
    buttons: [
      {
        name: 'single_select',
        buttonParamsJson: JSON.stringify({
          title: totalPages > 1 ? `Ver opciones ${p}/${totalPages}` : 'Ver opciones',
          sections: [
            {
              title: 'Opciones',
              rows: rows.map((a) => ({
                header: '',
                title: cut(a.title, WA_LIMITS.rowTitle),
                description: cut(a.description || '', WA_LIMITS.rowDescription),
                id: a.id,
              })),
            },
          ],
        }),
      },
    ],
  };
}

/** `page:N` → N; cualquier otro texto → null. */
export function parsePageRequest(raw: string): number | null {
  const m = /^page:(\d+)$/.exec(raw.trim());
  return m ? Number(m[1]) : null;
}

/**
 * Detecta las opciones numeradas al final de un mensaje ("1 Confirmar",
 * "2. Reprogramar", "3) Cancelar") para enviarlas como botones. Deben ser
 * consecutivas desde 1 y estar al final del texto. Devuelve null si no hay.
 */
export function extractTrailingOptions(text: string): BotAction[] | null {
  const lines = text.trimEnd().split('\n');
  const found: Array<{ n: number; label: string }> = [];
  for (let i = lines.length - 1; i >= 0; i--) {
    const m = /^\s*(\d{1,2})\s*[.)-]?\s+(.+?)\s*$/.exec(lines[i]);
    if (!m) break;
    found.unshift({ n: Number(m[1]), label: m[2] });
  }
  if (found.length < 2 || found.length > 10) return null;
  if (found.some((o, i) => o.n !== i + 1)) return null;
  return found.map((o) => ({ id: `opt:${o.n}`, title: o.label }));
}
