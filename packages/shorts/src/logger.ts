/**
 * Logger de packages/shorts (winston) : sortie console uniquement, niveau
 * `info` fixé en dur, horodatage HH:mm:ss. Aucune source de données.
 *
 * Appelants : les modules et CLI de packages/shorts/src qui importent
 * `./logger.js` (main-*.ts, render.ts, publish.ts, voiceover.ts, etc.).
 * Piège : pas de fichier de journal ; tout part sur la console, et le niveau
 * ne se règle pas par variable d'environnement.
 */
import { createLogger, format, transports } from 'winston';

export const logger = createLogger({
  level: 'info',
  format: format.combine(
    format.timestamp({ format: 'HH:mm:ss' }),
    format.printf(
      ({ timestamp, level, message }) => `${timestamp} [${level}] ${message}`,
    ),
  ),
  transports: [new transports.Console()],
});
