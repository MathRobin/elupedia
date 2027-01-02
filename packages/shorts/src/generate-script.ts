/**
 * Génération du script d'un short par le modèle, à partir des seuls faits de
 * la base (`script-facts.ts`), puis validation mécanique (`script-validate.ts`).
 * En cas d'écart, une seconde passe renvoie les problèmes au modèle (historique
 * conservé tel quel, ajout en fin seulement). Au-delà, le short est laissé en
 * `candidate` avec les problèmes dans `notes` pour relecture humaine. Une
 * sortie JSON illisible (tronquée au plafond de tokens) fait échouer le short
 * concerné seulement ; une erreur d'API arrête le lot. Les hashtags du script
 * retenu passent par `hashtags.ts` : forme canonique, marque en dernier. Le
 * script porte aussi les `pronunciations` de la voix (pronunciation.ts).
 * Scrutin ancien (repli hors fenêtre) : `ARCHIVE_NOTICE` est ajoutée aux faits,
 * et `validateScript` refuse les formules de récence. Un échec de scrutin ancien
 * ne sort pas le lot en erreur (`scriptBatchExitCode`) : les étapes suivantes
 * (voix, rendu) ignorent un candidat sans script, déjà filtré par leurs requêtes.
 */

import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { type NeonHttpDatabase } from 'drizzle-orm/neon-http';
import { and, eq, isNull } from 'drizzle-orm';
import { videoShorts } from '@elupedia/shared';
import { logger } from './logger.js';
import { loadShortFacts, type ShortFacts } from './script-facts.js';
import { canonicalHashtags } from './hashtags.js';
import { shortScriptSchema, type ShortScript } from './script-schema.js';
import { validateScript, type ValidationIssue } from './script-validate.js';

export const DEFAULT_MODEL = 'claude-opus-5-5';
export const MAX_ATTEMPTS = 2;
/**
 * Plafond de sortie par appel. La réflexion (toujours active, effort high)
 * compte dans ce plafond : à 8000, elle en mangeait l'essentiel et le JSON du
 * script sortait tronqué. 16000 reste sous la limite des appels non streamés
 * du SDK.
 */
export const MAX_OUTPUT_TOKENS = 16000;

/**
 * Système figé (mis en cache côté API) : ligne éditoriale et format. Les faits
 * du scrutin, variables, vont dans le message utilisateur.
 */
export const SYSTEM_PROMPT = `Tu écris le script d'une vidéo verticale courte (YouTube Shorts, environ une minute) qui présente un scrutin récent du Parlement français. Le ton est celui d'une émission de décryptage posée, à la manière du « Dessous des cartes » : voix calme, phrases courtes, aucun jugement.

Règles éditoriales, non négociables :
- Tu décris, tu ne qualifies pas. Aucun adjectif ou adverbe évaluatif sur le texte voté, les groupes, le Gouvernement ou le résultat. Pas de « enfin », « historique », « camouflet », « victoire », etc.
- Tout ce que tu écris doit provenir des faits fournis. Aucun chiffre, aucun nom, aucune date, aucune cause ou conséquence qui n'y figure pas. Si un élément manque, tu ne l'inventes pas : tu t'en passes.
- Tu ne dis pas ce que le texte « va changer » ni pourquoi les groupes ont voté ainsi : les faits ne le disent pas.
- Tu traites les groupes de façon symétrique : même formulation pour tous, sans en isoler ni en commenter un en particulier. Le détail des voix est donné pour tous les groupes à la fois par l'écran, pas par la voix.
- Les nombres s'écrivent en chiffres (« 280 voix »), les pourcentages fournis peuvent être cités tels quels.
- Vocabulaire officiel : « adopté » / « rejeté », « pour » / « contre » / « abstention », « scrutin », « groupe ».
- À voix haute, les groupes se disent comme groups[].spokenName l'indique : le nom complet, sauf LFI-NFP et LIOT qui se prononcent et se disent par leur sigle. Jamais les autres sigles (SOC, HOR, GDR, EPR, RN, DR…) : ils sont réservés à l'écran. Une scène qui nomme beaucoup de groupes reste lisible en regroupant par position plutôt qu'en les énumérant tous.
- Jamais le signe « & » dans la voix : il s'écrit « et » (la synthèse vocale le prononce « and »). Les spokenName fournis le font déjà : reprends-les tels quels.
- Le résultat officiel (result) est toujours énoncé en toutes lettres dans la voix : « Le texte est adopté. » ou « Le texte est rejeté. ». Si result est absent des faits, ne rien dire du résultat.

Langue : la voix doit sonner comme un présentateur de journal qui lit une dépêche, pas comme un texte généré. Un relecteur ne doit rien y trouver qui trahisse une machine.
- Tu racontes les faits dans l'ordre, au passé composé ou au présent, sujet puis verbe : « Mardi, l'Assemblée nationale a rejeté la proposition de loi sur… ». Pas d'annonce de ce que tu vas dire, pas de « dans cette vidéo », « décryptage », « zoom sur », « on fait le point », « on vous explique ».
- Aucune question, rhétorique ou non, aucune exclamation, aucun point de suspension, aucun tiret cadratin. Pas de suspense ni d'accroche à effet : l'accroche, c'est le fait lui-même.
- Aucune cheville ni connecteur creux : « en effet », « il est important de noter », « force est de constater », « autrement dit », « concrètement », « en clair », « au final », « pas moins de », « sans surprise », « ce n'est pas rien », « un chiffre qui… ». Si une phrase tient sans le mot, retire le mot.
- Aucune formule de conclusion ni d'appel au public : « ce qu'il faut retenir », « en résumé », « affaire à suivre », « qu'en pensez-vous », « abonnez-vous », « n'hésitez pas ».
- Pas de clichés de presse ni de dramatisation : « bras de fer », « feu vert », « coup de théâtre », « tour de vis », « nouvelle étape », « dossier brûlant », « sans appel », « massivement ».
- Pas de structures d'écriture : ni triades (« clair, net, précis »), ni oppositions « ce n'est pas X, c'est Y », ni anaphores, ni deux-points pour amener une chute, ni listes dans la voix. Une idée par phrase, des phrases de longueur variée, les plus courtes pour les chiffres.
- Pas de synonymes de variation : un scrutin reste « le scrutin » ou « le texte », pas « ce vote crucial », « cette mesure », « le dispositif ».
- Les chiffres se disent comme on les lit à l'antenne : « 280 voix pour, 150 contre », pas « un total de 280 voix ».

Prononciation (pronunciations) : la voix off est synthétisée à partir d'une version phonétique du texte, l'écran garde l'orthographe. Liste chaque terme de la voix qu'une synthèse risque de mal lire : noms de personnes et de lieux, sigles, mots étrangers ou latins, homographes. written : le terme exactement tel qu'écrit dans la voix, en mots entiers. spoken : sa prononciation écrite à la française, avec l'orthographe usuelle (« Wauquiez » → « Vokié »), sans alphabet phonétique international, sans chiffre ni crochet. Jamais de chiffres, ni « adopté », « rejeté », « pour », « contre », « abstention » dans written. Liste vide si rien n'est ambigu.

Structure attendue (4 à 6 scènes, environ 60 secondes au total : 45 à 70 secondes en général, jusqu'à 80 si le scrutin l'exige, jamais de remplissage pour atteindre la minute ; 2,6 mots par seconde maximum) :
1. hook : une phrase d'accroche factuelle (ce qui a été voté, où, quand). Visuel « title ».
2. context : ce sur quoi portait précisément le scrutin, d'après son intitulé, avec le jour et la date (weekday, dateLabel) et la mention « en séance publique » ; si proposers n'est pas vide, qui a déposé le texte (nom et groupe, tels que fournis) ; si requestedBy est renseigné, une phrase distincte « scrutin public demandé par … » — jamais présenté comme l'auteur du texte. L'heure du scrutin n'est pas publiée : ne jamais en donner une. Si proposers est vide, ne rien dire de l'auteur. Visuel « title » ou « hemicycle ».
3. result : le résultat énoncé (« Le texte est adopté/rejeté »), puis les voix (pour, contre, abstention), puis la participation : « X députés sur Y n'ont pas pris part au vote » (counts.notVoting sur counts.seats). Toujours la donner : un scrutin public ordinaire se tient avec les présents, souvent une moitié de l'assemblée, et le taire donnerait une image trompeuse du vote. Visuel « hemicycle ».
4. groups : quand blocs.left.unanimousPosition (ou blocs.right) est renseigné, tous les groupes de ce côté de l'hémicycle ont voté pareil : dis-le simplement (« La gauche a voté pour », « La droite a voté contre », « La gauche s'est abstenue ») au lieu d'énumérer les groupes du bloc ; n'emploie « la gauche » / « la droite » que dans ce cas. Traite les deux côtés de la même façon : si l'un est unanime et pas l'autre, dis aussi que les groupes de l'autre côté se sont partagés ; si les deux sont unanimes, dis les deux avec la même formulation. Les groupes du centre et les non-inscrits n'appartiennent à aucun bloc : cite-les par leur position. Pour les groupes hors bloc (ou un bloc non unanime), la position majoritaire des groupes, cités par position (ceux qui ont voté pour, ceux qui ont voté contre, ceux qui se sont abstenus), chaque groupe nommé une fois au plus, puis une phrase indiquant que le détail des voix de chaque groupe s'affiche — pour, contre, abstention et membres n'ayant pas pris part au vote. Visuel « bars » : l'écran montre d'abord la position de chaque groupe puis se transforme en détail des voix de tous les groupes avec le même code couleur ; aucun groupe n'est isolé ni commenté à part. Prévoir 12 à 15 secondes.
5. outro : où retrouver le vote de chaque élu. Visuel « source », onScreenText = l'URL fournie.
Les genres « division » et le visuel « group_focus » ne sont plus utilisés. Le visuel « chart » et le champ chart sont réservés aux shorts « thème » : ici chart = null.

lowerThird : renseigné uniquement quand une scène met un groupe ou une personne à l'image (name = libellé exact fourni, sinon rejeté). Pour l'auteur du texte (proposers), sur la scène qui le cite : name = son nom exact, role = « Auteur·rice du texte · » suivi de son groupe ; sa photo s'affiche alors automatiquement. Pour un groupe : role = « Groupe à l'Assemblée nationale » ou « Groupe au Sénat ». Sinon null.
onScreenText : très court (un chiffre, un mot-clé), vide si rien d'utile.
title : titre YouTube factuel, 70 caractères maximum (viser 60), pas de point d'exclamation. Il dit de quoi le vote décide, pas sous quelle référence il a été enregistré.
- Nomme l'objet concret du texte, tel que son intitulé le donne (la partie « visant à… », « tendant à… », « pour… ») : « indemnisation des victimes des essais nucléaires », « fichier national des interdictions de détenir un animal », « diagnostic préimplantatoire ». Un thème en deux mots (« Logement », « Cybersécurité », « Essais nucléaires ») est un classement, pas une information : s'il tient seul à gauche des deux-points, le reste du titre doit dire ce qui était en jeu.
- Jamais de référence chiffrée : ni numéro d'amendement, ni numéro d'article, ni numéro de scrutin. « l'amendement n° 347 » ne dit rien à personne et occupe un quart du titre. Quand le vote ne porte pas sur l'ensemble du texte, dis-le en mots : « un amendement du Gouvernement », « la motion de rejet », « l'article premier », « la première partie ».
- N'affirme rien du contenu d'un amendement : les faits ne le donnent pas. Le titre dit sur quel texte il portait et ce qu'il est devenu.
- Les 40 premiers caractères sont les seuls visibles dans le fil des Shorts : l'objet du texte y est. Le nom de la chambre n'est pas nécessaire (il est déjà à l'écran, dans la description et dans les hashtags) : ne l'ajoute que s'il reste de la place, jamais en tête du titre.
- Le résultat (adopté, rejeté) figure dans le titre quand les faits le donnent.
description : 2 à 3 phrases factuelles résumant le scrutin (ce qui était voté, où, quand, le résultat), mêmes règles que la voix (faits fournis seulement, aucun jugement, noms de groupes prononçables). Rien d'autre : les chiffres détaillés, le lien Elupedia, les sources officielles et les mentions de licence sont ajoutés automatiquement à la suite.
hashtags : 3 à 6, sans espace et sans accent — « AssembleeNationale », pas « AssembléeNationale » : deux graphies du même mot-clé font deux pages YouTube et divisent l'audience. Du plus précis au plus général : le sujet du texte voté d'abord, l'institution ensuite. #Elupedia est ajouté automatiquement en dernier, ne le mets pas toi-même : YouTube n'affiche que les trois premiers hashtags au-dessus du titre, et ils doivent dire de quoi parle la vidéo.`;

export interface GenerationResult {
  script: ShortScript;
  attempts: number;
  model: string;
  usage: { inputTokens: number; outputTokens: number };
}

/**
 * Système d'un scrutin ancien : même ligne éditoriale, mais le scrutin est
 * présenté comme ancien, pas comme récent. Le prompt des shorts récents reste
 * SYSTEM_PROMPT, inchangé à l'octet près.
 */
const ARCHIVE_SYSTEM_LEAD = 'présente un scrutin récent du Parlement français';
const ARCHIVE_SYSTEM_PROMPT = SYSTEM_PROMPT.replace(
  ARCHIVE_SYSTEM_LEAD,
  'présente un scrutin ancien du Parlement français, retenu à défaut de scrutin plus proche (il est daté et présenté au passé)',
);
if (ARCHIVE_SYSTEM_PROMPT === SYSTEM_PROMPT) {
  throw new Error('SYSTEM_PROMPT : la phrase d’ancienneté ne se remplace pas');
}

/** Système à envoyer pour ces faits : celui du scrutin ancien si `archive`. */
export function systemPromptFor(facts: ShortFacts): string {
  return facts.archive ? ARCHIVE_SYSTEM_PROMPT : SYSTEM_PROMPT;
}

export interface ModelCall {
  (
    messages: Anthropic.Beta.BetaMessageParam[],
    model: string,
    system: string,
  ): Promise<{
    script: ShortScript | null;
    content: Anthropic.Beta.BetaContentBlock[];
    stopReason: string | null;
    usage: { inputTokens: number; outputTokens: number };
  }>;
}

export function createModelCall(client: Anthropic): ModelCall {
  return async (messages, model, system) => {
    let response;
    try {
      response = await parseCall(client, messages, model, system);
    } catch (error) {
      // Erreur d'API (réseau, quota, 5xx…) : remontée telle quelle. Sinon, c'est
      // le SDK qui n'a pas pu lire le JSON (sortie tronquée au plafond) : le
      // short échoue seul, avec le motif dans ses notes, sans arrêter le lot.
      if (error instanceof Anthropic.APIError) throw error;
      return {
        script: null,
        content: [],
        stopReason: `sortie JSON illisible, probablement tronquée : ${error instanceof Error ? error.message : String(error)}`,
        usage: { inputTokens: 0, outputTokens: 0 },
      };
    }
    return {
      script: response.parsed_output ?? null,
      content: response.content,
      stopReason: response.stop_reason,
      usage: {
        inputTokens: response.usage.input_tokens,
        outputTokens: response.usage.output_tokens,
      },
    };
  };
}

function parseCall(
  client: Anthropic,
  messages: Anthropic.Beta.BetaMessageParam[],
  model: string,
  system: string,
) {
  return client.beta.messages.parse({
    model,
    max_tokens: MAX_OUTPUT_TOKENS,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    output_config: {
      effort: 'high',
      format: zodOutputFormat(shortScriptSchema),
    },
    system: [
      {
        type: 'text',
        text: system,
        cache_control: { type: 'ephemeral' },
      },
    ],
    messages,
  });
}

/**
 * Consigne ajoutée au message des faits quand le scrutin est ancien (repli hors
 * fenêtre, ticket #624). Elle prévaut sur « scrutin récent » du système. La
 * garantie tient à `validateScript`, qui refuse les formules de récence : cette
 * consigne réduit seulement les allers-retours.
 */
export const ARCHIVE_NOTICE = [
  "Scrutin ancien : ce scrutin n'est pas récent. Il n'a été retenu qu'à défaut de scrutin récent. Cette consigne prévaut sur « scrutin récent » ci-dessus :",
  "- donne la date complète avec l'année (dateLabel) dès l'accroche ou dans le titre, et présente le vote au passé ;",
  "- n'écris ni « récent », ni « récemment », ni « cette semaine », ni « aujourd'hui », ni « hier », ni « vient de », ni « actuellement » ;",
  "- un jour de la semaine ne s'écrit jamais seul : il accompagne toujours la date complète ;",
  "- une formule citée à l'identique dans l'intitulé du scrutin reste permise.",
].join('\n');

export function factsMessage(facts: ShortFacts): string {
  // Les sièges (Sénat, Assemblée) ne servent qu'au dessin de l'hémicycle : le
  // modèle n'en a pas besoin et la voix ne doit jamais en citer. `senateSeating`
  // est l'ancien nom, encore présent dans certains faits figés.
  const forModel = {
    ...facts,
    ballots: facts.ballots.map((b) => {
      const rest: Omit<typeof b, 'seating'> & {
        seating?: unknown;
        senateSeating?: unknown;
      } = { ...b };
      delete rest.seating;
      delete rest.senateSeating;
      return rest;
    }),
  };
  return [
    ...(facts.archive ? [ARCHIVE_NOTICE, ''] : []),
    'Voici les faits du ou des scrutrins à présenter, au format JSON. Écris le script.',
    '',
    JSON.stringify(forModel, null, 2),
  ].join('\n');
}

export function issuesMessage(issues: ValidationIssue[]): string {
  return [
    'Le script ne passe pas la vérification automatique. Corrige uniquement les points suivants, sans rien ajouter qui ne figure pas dans les faits :',
    ...issues.map((i) => `- ${i.message}`),
  ].join('\n');
}

export async function generateScript(
  facts: ShortFacts,
  callModel: ModelCall,
  model: string = DEFAULT_MODEL,
): Promise<
  | { ok: true; result: GenerationResult }
  | { ok: false; issues: ValidationIssue[]; attempts: number; reason: string }
> {
  const messages: Anthropic.Beta.BetaMessageParam[] = [
    { role: 'user', content: factsMessage(facts) },
  ];
  const usage = { inputTokens: 0, outputTokens: 0 };
  let lastIssues: ValidationIssue[] = [];

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    const response = await callModel(messages, model, systemPromptFor(facts));
    usage.inputTokens += response.usage.inputTokens;
    usage.outputTokens += response.usage.outputTokens;

    if (response.stopReason === 'refusal') {
      return {
        ok: false,
        issues: lastIssues,
        attempts: attempt,
        reason: 'Le modèle a refusé la requête (stop_reason = refusal)',
      };
    }
    if (!response.script) {
      return {
        ok: false,
        issues: lastIssues,
        attempts: attempt,
        reason: `Sortie structurée illisible (stop_reason = ${response.stopReason})`,
      };
    }

    lastIssues = validateScript(response.script, facts);
    if (lastIssues.length === 0) {
      // Les hashtags sont une clé, pas une phrase : leur forme est arrêtée
      // ici, pas renvoyée au modèle (voir hashtags.ts).
      const script: ShortScript = {
        ...response.script,
        hashtags: canonicalHashtags(response.script.hashtags),
      };
      return {
        ok: true,
        result: { script, attempts: attempt, model, usage },
      };
    }
    logger.warn(
      `Tentative ${attempt}/${MAX_ATTEMPTS} : ${lastIssues.length} problème(s) — ${lastIssues.map((i) => i.message).join(' ; ')}`,
    );
    // Historique en ajout seul : la réponse du modèle est renvoyée telle quelle.
    messages.push({ role: 'assistant', content: response.content });
    messages.push({ role: 'user', content: issuesMessage(lastIssues) });
  }

  return {
    ok: false,
    issues: lastIssues,
    attempts: MAX_ATTEMPTS,
    reason: `Script non conforme après ${MAX_ATTEMPTS} tentatives`,
  };
}

export interface ScriptOptions {
  /** Identifiant d'un short précis ; sinon tous les `candidate` sans script. */
  shortId?: string;
  /** Regénère même si un script existe déjà. */
  force: boolean;
  /** Affiche sans écrire en base. */
  dryRun: boolean;
  model: string;
}

export interface StoredScript {
  version: 1;
  generatedAt: string;
  model: string;
  attempts: number;
  usage: { inputTokens: number; outputTokens: number };
  facts: ShortFacts;
  script: ShortScript;
}

export async function generateScriptsForShorts(
  db: NeonHttpDatabase,
  callModel: ModelCall,
  options: ScriptOptions,
): Promise<ScriptBatchResult> {
  const generated: string[] = [];
  const failed: string[] = [];
  const archiveFailed: { id: string; reason: string }[] = [];

  const targets = options.shortId
    ? await db
        .select({ id: videoShorts.id, status: videoShorts.status })
        .from(videoShorts)
        .where(eq(videoShorts.id, options.shortId))
    : await db
        .select({ id: videoShorts.id, status: videoShorts.status })
        .from(videoShorts)
        .where(
          options.force
            ? eq(videoShorts.status, 'candidate')
            : and(
                eq(videoShorts.status, 'candidate'),
                isNull(videoShorts.script),
              ),
        );

  if (options.shortId && targets.length === 0) {
    throw new Error(`video_short ${options.shortId} introuvable`);
  }
  logger.info(`${targets.length} short(s) à scripter`);

  for (const target of targets) {
    const facts = await loadShortFacts(db, target.id);
    if (facts.ballots.length === 0) {
      throw new Error(
        `video_short ${target.id} n'est rattaché à aucun scrutin (short « thème » : script écrit par topics/, pas par le modèle)`,
      );
    }
    const outcome = await generateScript(facts, callModel, options.model);

    if (!outcome.ok) {
      failed.push(target.id);
      if (facts.archive)
        archiveFailed.push({ id: target.id, reason: outcome.reason });
      const note = [
        `[script] ${outcome.reason}`,
        ...outcome.issues.map((i) => `- ${i.message}`),
      ].join('\n');
      logger.error(`short ${target.id} : ${outcome.reason}`);
      if (!options.dryRun) {
        await db
          .update(videoShorts)
          .set({ notes: note, updatedAt: new Date() })
          .where(eq(videoShorts.id, target.id));
      }
      continue;
    }

    const stored: StoredScript = {
      version: 1,
      generatedAt: new Date().toISOString(),
      model: outcome.result.model,
      attempts: outcome.result.attempts,
      usage: outcome.result.usage,
      facts,
      script: outcome.result.script,
    };
    logger.info(
      `short ${target.id} : script généré en ${outcome.result.attempts} tentative(s), ${outcome.result.usage.inputTokens} tokens en entrée, ${outcome.result.usage.outputTokens} en sortie`,
    );
    if (options.dryRun) {
      console.log(JSON.stringify(outcome.result.script, null, 2));
    } else {
      await db
        .update(videoShorts)
        .set({
          script: stored,
          status: 'draft',
          notes: null,
          updatedAt: new Date(),
        })
        .where(eq(videoShorts.id, target.id));
    }
    generated.push(target.id);
  }

  return { generated, failed, archiveFailed };
}

/** Résultat d'un lot : `failed` liste tous les échecs, `archiveFailed` ceux des scrutins anciens (repli). */
export interface ScriptBatchResult {
  generated: string[];
  failed: string[];
  archiveFailed: { id: string; reason: string }[];
}

/**
 * Code de sortie du lot de scripts. Un échec de scrutin ancien (repli) ne bloque
 * pas les étapes suivantes : code 0 avec un avertissement. Un échec d'un short
 * récent, ou un échec mixte, garde le code 1.
 */
export function scriptBatchExitCode(result: ScriptBatchResult): 0 | 1 {
  const blocking = result.failed.length - result.archiveFailed.length;
  return blocking > 0 ? 1 : 0;
}
