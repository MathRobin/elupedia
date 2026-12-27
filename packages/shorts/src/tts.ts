/**
 * Synthèse vocale de la voix off (ElevenLabs). Produit, par scène, une prise
 * MP3 déposée dans `recordings/` exactement comme une prise enregistrée par
 * l'équipe, plus un fichier `.words.json` avec l'horodatage de chaque mot
 * (endpoint « with-timestamps », qui renvoie l'audio et le début/fin de chaque
 * caractère). Sur v3 et v4, un tag de ton précède le texte et est retiré de
 * l'alignement ; le texte reçu est déjà phonétique (pronunciation.ts).
 * L'import des prises (voiceover.ts) reprend ensuite la chaîne
 * habituelle (recadrage, normalisation) et préfère ces horodatages exacts à
 * l'estimation par pauses.
 *
 * Appelants : `voiceover generate` (main-voiceover.ts), `make` (main-make.ts),
 * étape `voiceover-shorts` du DAG ingest-votes. Variables : ELEVENLABS_API_KEY,
 * ELEVENLABS_VOICE_ID, ELEVENLABS_MODEL_ID et ELEVENLABS_SPEED (optionnelles ; débit ignoré sur v3
 * et v4).
 * Sans clé ni voix, `elevenLabsFromEnv` renvoie null et la voix reste à
 * enregistrer à la main. Les variables passent par `envValue`
 * (@elupedia/shared) : un DAG Dagu exporte `${NOM}` tel quel quand la variable
 * manque au `.env`, et un modèle ou un débit à l'état de gabarit ferait
 * répondre HTTP 400 à ElevenLabs au lieu de reprendre la valeur par défaut.
 */
import { envValue } from '@elupedia/shared';
import type { WordTiming } from './words.js';

export interface TtsResult {
  /** Audio MP3. */
  audio: Buffer;
  words: WordTiming[];
  /** Fin du dernier caractère prononcé, en secondes. */
  durationSec: number;
}

export interface TtsProvider {
  readonly name: string;
  readonly voiceId: string;
  readonly modelId: string;
  synthesize(text: string): Promise<TtsResult>;
}

export interface CharacterAlignment {
  characters: string[];
  character_start_times_seconds: number[];
  character_end_times_seconds: number[];
}

/**
 * Regroupe l'horodatage par caractère en mots (séparés par des blancs). La
 * ponctuation reste accrochée au mot qu'elle suit.
 */
export function charactersToWords(a: CharacterAlignment): WordTiming[] {
  const words: WordTiming[] = [];
  let current = '';
  let start = 0;
  let end = 0;
  const flush = () => {
    if (current.length > 0) words.push({ word: current, start, end });
    current = '';
  };
  for (let i = 0; i < a.characters.length; i++) {
    const ch = a.characters[i];
    if (/\s/.test(ch)) {
      flush();
      continue;
    }
    if (current.length === 0) start = a.character_start_times_seconds[i];
    current += ch;
    end = a.character_end_times_seconds[i];
  }
  flush();
  return words;
}

export interface ElevenLabsOptions {
  apiKey: string;
  voiceId: string;
  modelId?: string;
  /** Débit : 0.7 à 1.2, 1 = normal. Légèrement ralenti pour un ton posé. */
  speed?: number;
  fetchFn?: typeof fetch;
}

export const ELEVENLABS_DEFAULT_MODEL = 'eleven_v4';
/** Consigne de ton, en tête de chaque prise (modèles à tags seulement). */
export const ELEVENLABS_TONE_TAG = '[calm, measured, professional news anchor]';

/** Les tags entre crochets ne sont compris que par v3 et v4. */
export function supportsAudioTags(modelId: string): boolean {
  return /^eleven_v[34]/.test(modelId);
}

/** Retire les tags de l'alignement, pour qu'ils n'arrivent pas aux sous-titres. */
export function stripTags(a: CharacterAlignment): CharacterAlignment {
  // Seuls les crochets du tag de tête sont retirés : un « [ » du texte reste.
  let depth = 0;
  let done = false;
  const keep = a.characters.map((c) => {
    if (c === '[' && !done) depth++;
    const inside = depth > 0;
    if (c === ']' && depth > 0 && --depth === 0) done = true;
    return !inside;
  });
  return {
    characters: a.characters.filter((_, i) => keep[i]),
    character_start_times_seconds: a.character_start_times_seconds.filter(
      (_, i) => keep[i],
    ),
    character_end_times_seconds: a.character_end_times_seconds.filter(
      (_, i) => keep[i],
    ),
  };
}
/** Débit par défaut, légèrement ralenti pour un ton posé. */
export const ELEVENLABS_DEFAULT_SPEED = 0.95;
const SPEED_MIN = 0.7;
const SPEED_MAX = 1.2;

/** `ELEVENLABS_SPEED` lue et bornée à ce qu'accepte l'API ; défaut si absente ou invalide. */
export function parseSpeed(raw: string | undefined): number {
  const n = Number(raw);
  if (!raw || !Number.isFinite(n)) return ELEVENLABS_DEFAULT_SPEED;
  return Math.min(SPEED_MAX, Math.max(SPEED_MIN, n));
}
const ELEVENLABS_BASE_URL = 'https://api.elevenlabs.io/v1';

export function createElevenLabsProvider(o: ElevenLabsOptions): TtsProvider {
  const modelId = o.modelId ?? ELEVENLABS_DEFAULT_MODEL;
  const fetchFn = o.fetchFn ?? fetch;
  const tags = supportsAudioTags(modelId);
  return {
    name: 'elevenlabs',
    voiceId: o.voiceId,
    modelId,
    async synthesize(text) {
      const url = `${ELEVENLABS_BASE_URL}/text-to-speech/${encodeURIComponent(o.voiceId)}/with-timestamps?output_format=mp3_44100_128`;
      const res = await fetchFn(url, {
        method: 'POST',
        headers: {
          'xi-api-key': o.apiKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          text: tags ? `${ELEVENLABS_TONE_TAG} ${text}` : text,
          model_id: modelId,
          language_code: 'fr',
          // v3 et v4 : ni débit ni style.
          voice_settings: tags
            ? { stability: 0.5, similarity_boost: 0.8 }
            : {
                stability: 0.6,
                similarity_boost: 0.8,
                style: 0.0,
                use_speaker_boost: true,
                speed: o.speed ?? ELEVENLABS_DEFAULT_SPEED,
              },
        }),
      });
      if (!res.ok) {
        const body = await res.text().catch(() => '');
        throw new Error(
          `ElevenLabs HTTP ${res.status} : ${body.slice(0, 300)}`,
        );
      }
      const data = (await res.json()) as {
        audio_base64: string;
        alignment: CharacterAlignment | null;
        normalized_alignment: CharacterAlignment | null;
      };
      const alignment = data.alignment ?? data.normalized_alignment;
      if (!alignment) throw new Error('ElevenLabs : alignement absent');
      const words = charactersToWords(stripTags(alignment));
      return {
        audio: Buffer.from(data.audio_base64, 'base64'),
        words,
        durationSec: words.length > 0 ? words[words.length - 1].end : 0,
      };
    },
  };
}

/** Fournisseur ElevenLabs d'après l'environnement, null si clé ou voix absente. */
export function elevenLabsFromEnv(
  env: NodeJS.ProcessEnv = process.env,
): TtsProvider | null {
  const apiKey = envValue('ELEVENLABS_API_KEY', env);
  const voiceId = envValue('ELEVENLABS_VOICE_ID', env);
  if (!apiKey || !voiceId) return null;
  return createElevenLabsProvider({
    apiKey,
    voiceId,
    modelId: envValue('ELEVENLABS_MODEL_ID', env),
    speed: parseSpeed(envValue('ELEVENLABS_SPEED', env)),
  });
}
