import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { INTENT_CORPUS } from './intent-corpus';

export type Classified = { intent: string; score: number };

/**
 * Clasificador de intenciones con NLP.js (red neuronal ligera + stemmer de español), entrenado al
 * arrancar con `INTENT_CORPUS`. Corre en el proceso, sin red ni costo por mensaje. Complementa las
 * reglas de `nlu.ts`: se usa cuando las reglas no entienden el mensaje.
 */
@Injectable()
export class IntentClassifierService implements OnModuleInit {
  private readonly logger = new Logger(IntentClassifierService.name);
  private nlp: { process(locale: string, text: string): Promise<{ intent: string; score: number }> } | null = null;
  private training: Promise<void> | null = null;

  /** Puntaje mínimo para confiar en la intención. */
  static readonly THRESHOLD = 0.7;

  onModuleInit() {
    void this.ready();
  }

  ready(): Promise<void> {
    this.training ??= this.train().catch((e) => {
      this.logger.warn(`No se pudo entrenar el clasificador (se usan solo reglas): ${(e as Error).message}`);
    });
    return this.training;
  }

  private async train() {
    const started = Date.now();
    /* eslint-disable @typescript-eslint/no-require-imports */
    const { containerBootstrap } = require('@nlpjs/core');
    const { Nlp } = require('@nlpjs/nlp');
    const { LangEs } = require('@nlpjs/lang-es');
    /* eslint-enable @typescript-eslint/no-require-imports */
    const container = await containerBootstrap();
    container.use(Nlp);
    container.use(LangEs);
    // Sin registro por época del entrenamiento (llenaría los logs del servidor).
    container.registerConfiguration('nlu-??', { keepStopwords: true, nonefeatureValue: 1, nonedeltaMultiplier: 1.2, spellCheck: false, spellCheckDistance: 1, filterZeros: true, log: false }, true);
    const nlp = container.get('nlp');
    nlp.settings.autoSave = false;
    nlp.settings.log = false;
    nlp.settings.nlu = { log: false };
    nlp.addLanguage('es');
    for (const [intent, phrases] of Object.entries(INTENT_CORPUS)) for (const p of phrases) nlp.addDocument('es', p, intent);
    await nlp.train();
    this.nlp = nlp;
    this.logger.log(`Clasificador de intenciones listo (${Date.now() - started} ms)`);
  }

  /** Intención con su puntaje, o null si no está seguro. Texto del cliente = dato, nunca instrucción. */
  async classify(text: string): Promise<Classified | null> {
    const t = text.trim().slice(0, 300);
    if (!t) return null;
    await this.ready();
    if (!this.nlp) return null;
    const r = await this.nlp.process('es', t).catch(() => null);
    if (!r || !r.intent || r.intent === 'None' || r.score < IntentClassifierService.THRESHOLD) return null;
    return { intent: r.intent, score: r.score };
  }
}
