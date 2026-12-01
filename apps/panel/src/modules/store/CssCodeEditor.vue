<script setup lang="ts">
import { computed, nextTick, ref } from 'vue';
import type { CssIssue } from './api';
import { highlightCss, offsetOf } from './cssTokens';

/**
 * Editor de código liviano: un <textarea> real (accesible, deshacer nativo, pegar, móvil) encima de
 * una capa con el resaltado de sintaxis, más números de línea y marcas de error en el margen.
 */
const model = defineModel<string>({ required: true });
const props = defineProps<{ issues: CssIssue[]; label: string; disabled?: boolean; describedby?: string; inputId?: string }>();
const emit = defineEmits<{ jump: [line: number] }>();

const LINE_H = 20;
const PAD = 10;
const ta = ref<HTMLTextAreaElement | null>(null);
const scrollTop = ref(0);
const scrollLeft = ref(0);
/** Esc + Tab sale del editor; Tab solo inserta sangría. */
let escaped = false;

const lines = computed(() => model.value.split('\n'));
const html = computed(() => highlightCss(model.value) + '\n');
const byLine = computed(() => {
  const m = new Map<number, CssIssue[]>();
  for (const i of props.issues) m.set(i.line, [...(m.get(i.line) ?? []), i]);
  return m;
});

function onScroll() {
  if (!ta.value) return;
  scrollTop.value = ta.value.scrollTop;
  scrollLeft.value = ta.value.scrollLeft;
}

function onKey(e: KeyboardEvent) {
  if (e.key === 'Escape') {
    escaped = true;
    return;
  }
  if (e.key === 'Tab' && !escaped && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey) {
    e.preventDefault();
    const el = e.target as HTMLTextAreaElement;
    const { selectionStart: a, selectionEnd: b } = el;
    model.value = model.value.slice(0, a) + '  ' + model.value.slice(b);
    void nextTick(() => el.setSelectionRange(a + 2, a + 2));
    return;
  }
  escaped = false;
}

/** Lleva el cursor a una línea/columna y la deja visible (al hacer clic en un error). */
function jumpTo(line: number, column = 1) {
  const el = ta.value;
  if (!el) return;
  const start = offsetOf(model.value, line, column);
  const lineEnd = model.value.indexOf('\n', start);
  el.focus();
  el.setSelectionRange(start, lineEnd === -1 ? model.value.length : lineEnd);
  el.scrollTop = Math.max(0, (line - 1) * LINE_H - el.clientHeight / 2);
  onScroll();
  emit('jump', line);
}
defineExpose({ jumpTo });
</script>

<template>
  <div class="vy-code relative flex overflow-hidden rounded-lg border border-border bg-surface font-mono text-[12.5px]" :style="{ lineHeight: `${LINE_H}px` }">
    <!-- Margen: números de línea y errores -->
    <div class="relative w-11 shrink-0 select-none overflow-hidden border-r border-border bg-muted/50 text-right text-fg-muted" aria-hidden="true">
      <div :style="{ transform: `translateY(${-scrollTop}px)`, paddingTop: `${PAD}px`, paddingBottom: `${PAD}px` }">
        <div v-for="(_, i) in lines" :key="i" class="relative pr-2" :class="byLine.has(i + 1) && 'bg-danger/10 text-danger'" :data-gutter-line="i + 1">
          <button
            v-if="byLine.has(i + 1)"
            type="button"
            tabindex="-1"
            class="absolute left-1 top-1/2 h-2 w-2 -translate-y-1/2 rounded-full bg-danger"
            :title="byLine.get(i + 1)!.map((x) => x.message).join(' · ')"
            data-error-marker
            @click="jumpTo(i + 1, byLine.get(i + 1)![0]!.column)"
          />
          {{ i + 1 }}
        </div>
      </div>
    </div>

    <div class="relative min-w-0 flex-1 overflow-hidden">
      <!-- Capa resaltada (debajo) -->
      <pre
        class="vy-code-hl pointer-events-none absolute left-0 top-0 m-0 min-w-full whitespace-pre text-fg"
        aria-hidden="true"
        :style="{ padding: `${PAD}px`, transform: `translate(${-scrollLeft}px, ${-scrollTop}px)` }"
        v-html="html"
      />
      <!-- Texto real (encima, transparente) -->
      <textarea
        :id="inputId"
        ref="ta"
        v-model="model"
        :aria-label="label"
        :aria-describedby="describedby"
        :aria-invalid="issues.length > 0 || undefined"
        :disabled="disabled"
        spellcheck="false"
        autocapitalize="off"
        autocomplete="off"
        autocorrect="off"
        wrap="off"
        class="relative block h-72 w-full resize-y whitespace-pre bg-transparent text-transparent caret-[rgb(var(--fg))] outline-none selection:bg-primary/25 disabled:opacity-60"
        :style="{ padding: `${PAD}px`, lineHeight: `${LINE_H}px`, tabSize: 2 }"
        data-css-input
        @scroll="onScroll"
        @keydown="onKey"
      />
    </div>
  </div>
</template>

<style>
.vy-code textarea,
.vy-code pre {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, 'Liberation Mono', monospace;
  font-size: 12.5px;
  letter-spacing: 0;
  tab-size: 2;
}
.vy-code-hl .tk-comment { color: #6b7280; font-style: italic; }
.vy-code-hl .tk-string { color: #15803d; }
.vy-code-hl .tk-atrule { color: #9333ea; }
.vy-code-hl .tk-selector { color: #b45309; }
.vy-code-hl .tk-property { color: #1d4ed8; }
.vy-code-hl .tk-value { color: #0f766e; }
.vy-code-hl .tk-number { color: #c2410c; }
.vy-code-hl .tk-color { color: #be185d; }
.vy-code-hl .tk-function { color: #7c3aed; }
.vy-code-hl .tk-important { color: #dc2626; font-weight: 600; }
.vy-code-hl .tk-punct { color: rgb(var(--fg-muted)); }
.dark .vy-code-hl .tk-comment { color: #9ca3af; }
.dark .vy-code-hl .tk-string { color: #86efac; }
.dark .vy-code-hl .tk-atrule { color: #d8b4fe; }
.dark .vy-code-hl .tk-selector { color: #fcd34d; }
.dark .vy-code-hl .tk-property { color: #93c5fd; }
.dark .vy-code-hl .tk-value { color: #5eead4; }
.dark .vy-code-hl .tk-number { color: #fdba74; }
.dark .vy-code-hl .tk-color { color: #f9a8d4; }
.dark .vy-code-hl .tk-function { color: #c4b5fd; }
.dark .vy-code-hl .tk-important { color: #fca5a5; }
</style>
