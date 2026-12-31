/**
 * CLI `voiceover` de packages/shorts, trois sous-commandes : `sheet` écrit la fiche
 * de lecture et crée `recordings/` ; `import` recadre et horodate les prises
 * (voiceover.ts) puis enregistre la voix off ; `generate` synthétise les prises
 * ElevenLabs (tts.ts) puis les importe. Aucune source de données externe hors
 * ElevenLabs pour `generate`.
 *
 * Appelants : `yarn --cwd packages/shorts voiceover <sheet|import|generate>` ;
 * `generate` est lancé par dagu-dags/ingest-votes.yaml et shorts-votes.yaml.
 * Connexion : `createDb()` (DATABASE_URL). Dossier de sortie : --out, puis
 * SHORTS_OUTPUT_DIR, puis DEFAULT_OUTPUT_DIR.
 * Pièges : `generate` exige ELEVENLABS_API_KEY et ELEVENLABS_VOICE_ID, sinon
 * erreur ; un échec sur un short ne stoppe pas le lot mais fait sortir en erreur
 * à la fin. Seul `generate` écrit un rapport. `sheet` et `import` sont manuels.
 */
import { parseArgs } from 'node:util';
import { createDb, envValue } from '@elupedia/shared';
import { logger } from './logger.js';
import {
  DEFAULT_OUTPUT_DIR,
  generateTakes,
  importRecordings,
  loadReadingTargets,
  storeVoiceover,
  writeReadingSheet,
  type SheetTarget,
} from './voiceover.js';
import { elevenLabsFromEnv } from './tts.js';
import { spokenText, toSegments } from './pronunciation.js';
import { writeShortsFailureReport, writeShortsReport } from './report.js';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    id: { type: 'string' },
    from: { type: 'string' },
    out: { type: 'string' },
    force: { type: 'boolean', default: false },
    'dry-run': { type: 'boolean', default: false },
    help: { type: 'boolean', short: 'h', default: false },
  },
});
const [command] = positionals;

if (values.help || !['sheet', 'import', 'generate'].includes(command ?? '')) {
  console.log(
    [
      'Usage:',
      '  yarn --cwd packages/shorts voiceover sheet [--id <uuid>]',
      '  yarn --cwd packages/shorts voiceover import --id <uuid> [--from <dossier>]',
      '  yarn --cwd packages/shorts voiceover generate [--id <uuid>] [--force] [--dry-run]',
      '',
      'La voix off est une prise par scène dans recordings/, enregistrée par l’équipe',
      'ou synthétisée par ElevenLabs.',
      '  sheet     écrit la fiche de lecture (<out>/<id>/lecture.txt) et crée le dossier',
      '            recordings/ ; sans --id, pour tous les shorts draft sans voix.',
      '  import    recadre, normalise et horodate les prises scene-<id>.wav (ou mp3, m4a,',
      '            flac) du dossier recordings/ (ou --from), puis enregistre la voix off.',
      '  generate  synthétise les prises (ELEVENLABS_API_KEY, ELEVENLABS_VOICE_ID) puis',
      '            les importe ; sans --id, tous les shorts draft sans voix ; --force',
      '            refait aussi les shorts qui ont déjà une voix ; --dry-run compte.',
      '',
      `Options : --out <dir> (défaut : $SHORTS_OUTPUT_DIR ou ${DEFAULT_OUTPUT_DIR})`,
    ].join('\n'),
  );
  process.exit(values.help ? 0 : 1);
}

const outputDir =
  values.out ?? envValue('SHORTS_OUTPUT_DIR') ?? DEFAULT_OUTPUT_DIR;
const db = createDb();

async function main(): Promise<void> {
  if (command === 'sheet') {
    const targets = await loadReadingTargets(db, values.id);
    if (targets.length === 0) {
      console.log('Aucun short en attente de voix off.');
      return;
    }
    for (const t of targets) {
      const { file, text } = await writeReadingSheet(t, outputDir);
      console.log(`${text}\n→ fiche écrite dans ${file}\n`);
    }
    return;
  }
  if (command === 'generate') {
    const provider = elevenLabsFromEnv();
    if (!provider) {
      throw new Error(
        'ELEVENLABS_API_KEY et ELEVENLABS_VOICE_ID manquantes : impossible de synthétiser la voix',
      );
    }
    const targets = await loadReadingTargets(db, values.id, values.force);
    if (targets.length === 0) {
      console.log('Aucun short en attente de voix off.');
      if (!values['dry-run'])
        writeShortsReport('voiceover', { done: 0, failed: 0 });
      return;
    }
    logger.info(
      `${targets.length} short(s) à sonoriser (${provider.name}, voix ${provider.voiceId}, modèle ${provider.modelId})`,
    );
    let failed = 0;
    let done = 0;
    for (const target of targets) {
      const script = target.script.script;
      if (values['dry-run']) {
        const chars = script.scenes.reduce(
          (n, s) =>
            n +
            spokenText(toSegments(s.voiceover, script.pronunciations)).length,
          0,
        );
        logger.info(
          `[dry-run] short ${target.id} : ${chars} caractères à synthétiser`,
        );
        continue;
      }
      try {
        await generateTakes(target.id, script, provider, outputDir);
        const voiceover = await importRecordings(target.id, script, {
          outputDir,
        });
        await storeVoiceover(db, target.id, voiceover);
        const total = voiceover.scenes.reduce((n, s) => n + s.durationSec, 0);
        logger.info(
          `short ${target.id} : ${voiceover.scenes.length} prise(s) synthétisées, ${total.toFixed(1)} s de voix`,
        );
        done++;
      } catch (error) {
        failed++;
        logger.error(`short ${target.id} : voix off échouée — ${error}`);
      }
    }
    if (!values['dry-run']) writeShortsReport('voiceover', { done, failed });
    if (failed > 0) throw new Error(`${failed} short(s) sans voix off`);
    return;
  }
  if (!values.id) throw new Error('import attend --id <uuid>');
  const [target] = (await loadReadingTargets(db, values.id)) as SheetTarget[];
  if (!target) throw new Error(`video_short ${values.id} sans script`);
  const voiceover = await importRecordings(target.id, target.script.script, {
    from: values.from,
    outputDir,
  });
  await storeVoiceover(db, target.id, voiceover);
  const total = voiceover.scenes.reduce((n, s) => n + s.durationSec, 0);
  logger.info(
    `short ${target.id} : ${voiceover.scenes.length} prise(s) importée(s), ${total.toFixed(1)} s de voix`,
  );
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    logger.error(String(error));
    // Seule `generate` tourne dans un DAG ; sheet et import restent manuels.
    if (command === 'generate' && !values['dry-run'])
      writeShortsFailureReport('voiceover');
    process.exit(1);
  });
