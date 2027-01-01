// Pré-chauffage des sitemaps après un déploiement de production (#640).
// Rôle : lit l'index des sitemaps du site public et appelle une fois chaque adresse listée, pour
// que la première visite d'un robot ne paie pas le froid (sitemaps à froid : 1 à 4 s, #639).
// Source : GET https://www.elupedia.fr/sitemap-index.xml (public, sans secret, lecture seule).
// Seules les adresses du même hôte et du même protocole que le site sont appelées ; les autres
// sont ignorées et signalées. Les redirections ne sont suivies que vers le même hôte (deux au plus),
// jamais vers un autre hôte. Parallélisme 2 au plus, délai maximal par appel, journal par appel :
// code de réponse, durée, `x-vercel-cache` et numéro de tentative.
// Reprises : l'index est tenté deux fois ; une adresse en délai, sans réponse ou en 5xx/429 est
// retentée une fois. Toutes les tentatives sont comptées dans un budget global de 120 s (au-delà,
// les adresses restantes sont signalées sans être appelées).
// Pièges : le script ne fait jamais échouer le déploiement : il sort toujours en 0, les échecs et
// les appels lents sortent en annotation `::warning::`. Il attend `--attente` secondes avant le
// premier appel, pour laisser le domaine public basculer sur le nouveau déploiement (délai non
// vérifié par une mesure : à constater au premier déploiement réel). Les fiches ne sont pas
// pré-chauffées.
// Appelants : .github/workflows/ci.yml (job deploy) et .github/workflows/rebuild-site.yml, après
// `vercel deploy --prod`. Tests : tests/prechauffage-sitemaps.test.js.
// Usage : node scripts/prechauffage-sitemaps.mjs [--base <url>] [--attente <secondes>]

import { appendFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const SITE_DEFAUT = 'https://www.elupedia.fr';
export const CHEMIN_INDEX = '/sitemap-index.xml';
export const PARALLELISME = 2;
// 30 s : passe 2 du 2027-01-01, sitemaps à froid jusqu'à 14,4 s (une partie à 15 s a expiré).
export const DELAI_MAX_MS = 30_000;
export const SEUIL_LENT_MS = 5_000;
export const ATTENTE_DEFAUT_S = 30;
export const INDEX_TENTATIVES = 2;
export const PAUSE_INDEX_MS = 3_000;
export const BUDGET_MS = 120_000;
export const MAX_REDIRECTIONS = 2;

const ENTITES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

// Extrait les <loc> de l'index (ou d'un sitemap), entités XML décodées, sans doublon.
export function lireLocs(xml) {
  const locs = [];
  for (const m of String(xml).matchAll(/<loc>\s*([^<]+?)\s*<\/loc>/g)) {
    locs.push(m[1].replace(/&(amp|lt|gt|quot|apos);/g, (_, n) => ENTITES[n]));
  }
  return [...new Set(locs)];
}

// Sépare les adresses à appeler (même protocole et même hôte que le site) des autres.
export function separerLocs(locs, base) {
  const ref = new URL(base);
  const aAppeler = [];
  const ignorees = [];
  for (const loc of locs) {
    let u;
    try {
      u = new URL(loc);
    } catch {
      ignorees.push({ loc, raison: 'adresse invalide' });
      continue;
    }
    if (u.protocol === ref.protocol && u.host === ref.host) {
      aAppeler.push(u.href);
    } else {
      ignorees.push({ loc, raison: `hôte ${u.host}` });
    }
  }
  return { aAppeler: [...new Set(aAppeler)], ignorees };
}

// Un appel GET, corps lu en entier (le cache se remplit à la fin de la réponse), délai maximal
// pour l'ensemble de l'appel, redirections suivies seulement vers l'origine `origine`.
// `reessayable` : vrai pour un délai, une absence de réponse, un 5xx ou un 429.
export async function appeler(
  url,
  {
    fetchImpl = fetch,
    delaiMs = DELAI_MAX_MS,
    seuilLentMs = SEUIL_LENT_MS,
    garderCorps = false,
    origine = null,
  } = {},
) {
  const debut = performance.now();
  let courante = url;
  let statut = null;
  let cache = 'absent';
  let corps = null;
  let reessayable = false;
  const finir = (erreur) => {
    const ms = Math.round(performance.now() - debut);
    return {
      url,
      statut,
      ms,
      cache,
      lent: erreur === null && ms > seuilLentMs,
      erreur,
      reessayable,
      corps: garderCorps ? corps : null,
    };
  };
  try {
    const signal = AbortSignal.timeout(delaiMs);
    const hote = origine ?? new URL(url).origin;
    for (let k = 0; ; k += 1) {
      const res = await fetchImpl(courante, {
        signal,
        redirect: 'manual',
        headers: { 'user-agent': 'elupedia-prechauffage' },
      });
      statut = res.status;
      cache = res.headers.get('x-vercel-cache') ?? 'absent';
      const loc =
        statut >= 300 && statut < 400 ? res.headers.get('location') : null;
      if (loc === null) {
        corps = await res.text();
        reessayable = statut >= 500 || statut === 429;
        return finir(null);
      }
      const cible = new URL(loc, courante);
      if (cible.origin !== hote) {
        return finir(`redirection vers hôte ${cible.host} non suivie`);
      }
      if (k >= MAX_REDIRECTIONS) return finir('trop de redirections');
      courante = cible.href;
    }
  } catch (e) {
    const delai = e?.name === 'TimeoutError' || e?.name === 'AbortError';
    reessayable = true;
    return finir(
      delai ? `délai de ${delaiMs} ms dépassé` : String(e?.message ?? e),
    );
  }
}

// Exécute fn sur chaque élément, limite bornée de simultanéité, résultats dans l'ordre.
export async function parPool(items, limite, fn) {
  const resultats = new Array(items.length);
  let suivant = 0;
  async function ouvrier() {
    while (suivant < items.length) {
      const k = suivant++;
      resultats[k] = await fn(items[k]);
    }
  }
  const n = Math.min(limite, items.length);
  await Promise.all(Array.from({ length: n }, ouvrier));
  return resultats;
}

// Un appel est en échec s'il y a une erreur, pas de réponse, ou un statut hors 2xx.
export function echoue(r) {
  return r.erreur !== null || r.statut === null || r.statut >= 300;
}

function formaterLigne(r, tentative) {
  const statut = r.statut ?? 'sans réponse';
  const fin = r.erreur ? ` erreur=${r.erreur}` : '';
  return `[prechauffage] ${statut} ${r.ms} ms cache=${r.cache} tentative=${tentative} ${r.url}${fin}`;
}

// Pré-chauffe l'index puis chaque adresse de même hôte. Ne lève jamais : retourne un bilan.
export async function prechauffer({
  base = SITE_DEFAUT,
  attenteS = ATTENTE_DEFAUT_S,
  fetchImpl = fetch,
  delaiMs = DELAI_MAX_MS,
  seuilLentMs = SEUIL_LENT_MS,
  budgetMs = BUDGET_MS,
  pauseIndexMs = PAUSE_INDEX_MS,
  sleep = (ms) => new Promise((r) => setTimeout(r, ms)),
  log = (m) => console.log(m),
  avertir = (m) => console.log(`::warning::${m}`),
} = {}) {
  const bilan = {
    indexOk: false,
    appels: 0,
    echecs: 0,
    lents: 0,
    ignorees: 0,
    nonAppelees: 0,
  };
  const trace = (r, tentative) => {
    bilan.appels += 1;
    log(formaterLigne(r, tentative));
  };
  const alerter = (r) => {
    if (echoue(r)) {
      avertir(
        `Pré-chauffage sitemaps : échec sur ${r.url} (${r.erreur ?? r.statut})`,
      );
    } else if (r.lent) {
      avertir(
        `Pré-chauffage sitemaps : réponse lente (${r.ms} ms) sur ${r.url}`,
      );
    }
  };

  try {
    if (attenteS > 0) await sleep(attenteS * 1000);
    const urlIndex = new URL(CHEMIN_INDEX, base).href;
    const options = {
      fetchImpl,
      delaiMs,
      seuilLentMs,
      origine: new URL(base).origin,
    };

    let index = null;
    for (let t = 1; t <= INDEX_TENTATIVES; t += 1) {
      index = await appeler(urlIndex, { ...options, garderCorps: true });
      trace(index, t);
      if (!echoue(index) || !index.reessayable) break;
      if (t < INDEX_TENTATIVES) await sleep(pauseIndexMs);
    }
    if (echoue(index)) {
      alerter(index);
      avertir(
        'Pré-chauffage sitemaps : index illisible, aucune adresse appelée.',
      );
      return bilan;
    }
    bilan.indexOk = true;

    const { aAppeler, ignorees } = separerLocs(lireLocs(index.corps), base);
    for (const i of ignorees) {
      bilan.ignorees += 1;
      log(`[prechauffage] ignorée (${i.raison}) ${i.loc}`);
      avertir(
        `Pré-chauffage sitemaps : adresse ignorée, ${i.raison} : ${i.loc}`,
      );
    }
    const cibles = aAppeler.filter((u) => u !== urlIndex);
    if (cibles.length === 0) {
      avertir(
        "Pré-chauffage sitemaps : l'index ne liste aucune adresse du même hôte.",
      );
      return bilan;
    }

    // Dernier résultat connu par adresse ; absent = non appelée (budget épuisé).
    const dernier = new Map();
    const limite = Date.now() + budgetMs;
    const passe = (urls, tentative) =>
      parPool(urls, PARALLELISME, async (u) => {
        if (Date.now() >= limite) return;
        const r = await appeler(u, options);
        trace(r, tentative);
        dernier.set(u, r);
      });
    await passe(cibles, 1);
    const aRefaire = cibles.filter((u) => {
      const r = dernier.get(u);
      return r !== undefined && echoue(r) && r.reessayable;
    });
    if (aRefaire.length > 0) await passe(aRefaire, 2);

    for (const u of cibles) {
      const r = dernier.get(u);
      if (r === undefined) {
        bilan.nonAppelees += 1;
        avertir(
          `Pré-chauffage sitemaps : adresse non appelée, budget de ${budgetMs / 1000} s épuisé : ${u}`,
        );
        continue;
      }
      if (echoue(r)) bilan.echecs += 1;
      else if (r.lent) bilan.lents += 1;
      alerter(r);
    }
  } catch (e) {
    bilan.echecs += 1;
    avertir(`Pré-chauffage sitemaps : erreur inattendue (${e?.message ?? e}).`);
  }
  return bilan;
}

function lireArguments(argv) {
  const args = { base: SITE_DEFAUT, attenteS: ATTENTE_DEFAUT_S };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--base') args.base = argv[++i];
    else if (argv[i] === '--attente') args.attenteS = Number(argv[++i]);
  }
  return args;
}

const estPrincipal =
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (estPrincipal) {
  const bilan = await prechauffer(lireArguments(process.argv.slice(2)));
  console.log(
    `[prechauffage] bilan : index=${bilan.indexOk ? 'ok' : 'échec'} appels=${bilan.appels} ` +
      `échecs=${bilan.echecs} lents=${bilan.lents} ignorées=${bilan.ignorees} ` +
      `non appelées=${bilan.nonAppelees}`,
  );
  if (process.env.GITHUB_STEP_SUMMARY) {
    appendFileSync(
      process.env.GITHUB_STEP_SUMMARY,
      `Pré-chauffage des sitemaps : ${bilan.appels} appels, ${bilan.echecs} échec(s), ` +
        `${bilan.lents} lent(s), ${bilan.ignorees} adresse(s) ignorée(s), ` +
        `${bilan.nonAppelees} non appelée(s).\n`,
    );
  }
  // Jamais bloquant pour le déploiement.
  process.exitCode = 0;
}
