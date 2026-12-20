/**
 * Plafond des lignes de journal détaillées de l'upsert des conseillers
 * municipaux (`conseillers-municipaux.ts`). Un fichier RNE très modifié
 * produirait sinon une ligne par fiche mise à jour, par mandat réouvert et par
 * conflit d'index : jusqu'à ~75 Mo de logs Dagu.
 *
 * Chaque catégorie journalise ses DETAIL_LOG_LIMIT premières lignes, puis un
 * compteur final « N autre(s) ligne(s) … non journalisées ». Les écritures ne
 * sont pas touchées : seul le journal est plafonné.
 *
 * Appelé par : upsert/conseillers-municipaux.ts (une instance par run).
 * Pièges : `flush()` doit être appelé une fois, en fin de run ; une catégorie
 * n'émet son compteur que si elle a dépassé le plafond.
 */
import { logger } from '../logger.js';

export const DETAIL_LOG_LIMIT = 200;

export type DetailLevel = 'info' | 'warn';
export type DetailSink = (level: DetailLevel, message: string) => void;

const defaultSink: DetailSink = (level, message) => {
  logger[level](message);
};

export class DetailLog {
  private readonly counts = new Map<string, number>();

  constructor(
    private readonly limit = DETAIL_LOG_LIMIT,
    private readonly sink: DetailSink = defaultSink,
  ) {}

  add(category: string, level: DetailLevel, message: string): void {
    const seen = (this.counts.get(category) ?? 0) + 1;
    this.counts.set(category, seen);
    if (seen <= this.limit) this.sink(level, message);
  }

  count(category: string): number {
    return this.counts.get(category) ?? 0;
  }

  flush(): void {
    for (const [category, seen] of this.counts) {
      if (seen > this.limit) {
        this.sink(
          'info',
          `  ${seen - this.limit} autre(s) ligne(s) « ${category} » non journalisée(s) (plafond ${this.limit} par catégorie)`,
        );
      }
    }
  }
}
