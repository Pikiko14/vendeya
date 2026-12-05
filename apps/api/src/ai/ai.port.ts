import Anthropic from '@anthropic-ai/sdk';
import { env } from '../config/env';

export type AiImage = { mediaType: 'image/jpeg' | 'image/png' | 'image/webp'; base64: string };
export type AiDocument = { base64: string };
export type AiTool = { name: string; description: string; input_schema: Record<string, unknown> };
export type AiToolCall = { id: string; name: string; input: Record<string, unknown> };
export type AiMessage = Anthropic.MessageParam;

export type AiRequest = {
  model: string;
  /** Contexto fijo (instrucciones + catálogo): se envía con cache_control para prompt caching. */
  system: string[];
  messages: AiMessage[];
  tools?: AiTool[];
  maxTokens: number;
  /** Salida estructurada (JSON Schema). */
  jsonSchema?: Record<string, unknown>;
};

export type AiResponse = {
  text: string;
  toolCalls: AiToolCall[];
  stopReason: string | null;
  content: Anthropic.ContentBlock[];
  usage: { input: number; output: number; cacheRead: number; cacheWrite: number };
};

/** Puerto intercambiable del proveedor de IA. */
export interface AIProviderPort {
  readonly name: string;
  complete(req: AiRequest): Promise<AiResponse>;
}

/** Adaptador real: API de Anthropic (Claude). */
export class AnthropicProvider implements AIProviderPort {
  readonly name: string;
  private readonly client: Anthropic;

  /**
   * @param apiKey llave a usar; por defecto la de la plataforma (ANTHROPIC_API_KEY). La pasarela construye
   *   uno con la llave propia del comercio cuando la tiene configurada.
   */
  constructor(apiKey: string | undefined = env().ANTHROPIC_API_KEY, name = 'anthropic') {
    this.name = name;
    // Solo hacia api.anthropic.com (lista blanca de salida); timeout y reintentos acotados.
    this.client = new Anthropic({ apiKey, timeout: 60_000, maxRetries: 2 });
  }

  async complete(req: AiRequest): Promise<AiResponse> {
    const system: Anthropic.TextBlockParam[] = req.system.map((text, i) => ({
      type: 'text',
      text,
      ...(i === req.system.length - 1 ? { cache_control: { type: 'ephemeral' as const } } : {}),
    }));
    const params: Anthropic.MessageCreateParamsNonStreaming = {
      model: req.model,
      max_tokens: req.maxTokens,
      system,
      messages: req.messages,
      output_config: { effort: 'low' },
      ...(req.tools?.length ? { tools: req.tools as Anthropic.Tool[] } : {}),
      ...(req.jsonSchema ? { output_config: { effort: 'low', format: { type: 'json_schema', schema: req.jsonSchema } } } : {}),
    } as Anthropic.MessageCreateParamsNonStreaming;
    const res = await this.client.messages.create(params);
    const text = res.content.filter((b): b is Anthropic.TextBlock => b.type === 'text').map((b) => b.text).join('\n');
    const toolCalls = res.content
      .filter((b): b is Anthropic.ToolUseBlock => b.type === 'tool_use')
      .map((b) => ({ id: b.id, name: b.name, input: (b.input ?? {}) as Record<string, unknown> }));
    return {
      text,
      toolCalls,
      stopReason: res.stop_reason,
      content: res.content,
      usage: {
        input: res.usage.input_tokens,
        output: res.usage.output_tokens,
        cacheRead: res.usage.cache_read_input_tokens ?? 0,
        cacheWrite: res.usage.cache_creation_input_tokens ?? 0,
      },
    };
  }
}

/**
 * Adaptador simulado (desarrollo, demos y pruebas): determinista, sin costo y sin red.
 * Imita el contrato del proveedor real; NO pretende tener la calidad del modelo.
 */
export class SimulatedProvider implements AIProviderPort {
  readonly name = 'simulated';
  /** Contador de llamadas (las pruebas verifican que el guard impide llamadas). */
  static calls = 0;

  async complete(req: AiRequest): Promise<AiResponse> {
    SimulatedProvider.calls++;
    const last = req.messages[req.messages.length - 1];
    const lastText = typeof last?.content === 'string' ? last.content : (last?.content as Array<{ type: string; text?: string }>)?.filter((b) => b.type === 'text').map((b) => b.text).join(' ') ?? '';
    const usage = { input: 400 + lastText.length, output: 80, cacheRead: req.system.join('').length > 2000 ? 1500 : 0, cacheWrite: 0 };
    const base = { stopReason: 'end_turn', content: [] as Anthropic.ContentBlock[], usage };

    if (req.jsonSchema) {
      const props = Object.keys((req.jsonSchema as { properties?: object }).properties ?? {});
      let obj: Record<string, unknown> = {};
      if (props.includes('amount')) {
        // Comprobante simulado: lee "monto:", "ref:" y "fecha:" del texto de prueba si existe.
        const amount = Number((/monto[:\s]*\$?([\d.]+)/i.exec(lastText)?.[1] ?? '').replace(/\./g, '')) || null;
        obj = { amount, date: /fecha[:\s]*(\d{4}-\d{2}-\d{2})/i.exec(lastText)?.[1] ?? null, reference: /ref[:\s]*(\w+)/i.exec(lastText)?.[1] ?? null, bank: /nequi/i.test(lastText) ? 'Nequi' : /bancolombia/i.test(lastText) ? 'Bancolombia' : null, confidence: amount ? 0.9 : 0.2 };
      } else if (props.includes('items')) {
        obj = { items: [] };
      } else if (props.includes('name')) {
        obj = { name: 'Producto (sugerencia simulada)', brand: null, category: null, description: 'Describe el producto y confirma los datos antes de guardar.', attributes: [] };
      } else if (props.includes('texts')) {
        obj = { texts: [`🔥 ${lastText.slice(0, 60)} — ¡pídelo hoy por WhatsApp!`, `Nuevo en nuestra tienda: ${lastText.slice(0, 60)}. Escríbenos y te lo llevamos.`] };
      }
      const text = JSON.stringify(obj);
      return { ...base, text, toolCalls: [] };
    }

    if (req.tools?.length) {
      const hasToolResult = req.messages.some((m) => Array.isArray(m.content) && (m.content as Array<{ type: string }>).some((b) => b.type === 'tool_result'));
      if (!hasToolResult) {
        const q = /<mensaje_cliente>([\s\S]*?)<\/mensaje_cliente>/.exec(lastText)?.[1]?.trim() ?? lastText;
        return { ...base, stopReason: 'tool_use', text: '', toolCalls: [{ id: 'sim_tool_1', name: 'buscar_productos', input: { consulta: q.slice(0, 60) } }] };
      }
      return { ...base, text: 'Encontré estas opciones en el catálogo. ¿Cuál te agrego al pedido?', toolCalls: [] };
    }
    return { ...base, text: 'Respuesta simulada.', toolCalls: [] };
  }
}

/** Costo aproximado en USD por millón de tokens (tarifas estándar). */
export const MODEL_PRICING: Record<string, { input: number; output: number; cacheRead: number }> = {
  'claude-haiku-5-5': { input: 0.1, output: 0.5, cacheRead: 0.01 },
  'claude-sonnet-5-5': { input: 2, output: 10, cacheRead: 0.1 },
  'claude-opus-5-5': { input: 4, output: 20, cacheRead: 0.2 },
};
