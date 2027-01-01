// Pré-chauffage des sitemaps après un déploiement de production (#640).
// Rôle : lit l'index des sitemaps du site public et appelle une fois chaque adresse listée, pour
// que la première visite d'un robot ne paie pas le froid (sitemaps à froid : 1 à 4 s, #639).
// Source : GET https://www.elupedia.fr/sitemap-index.xml (public, sans secret, lecture seule).
// Seules les adresses du même hôte et du même protocole que le site sont appelées ; les autres
// sont ignorées et signalées. Parallélisme 2 au plus, délai maximal par appel, journal par appel :
// code de réponse, durée et `x-vercel-cache`.
// Pièges : le script ne fait jamais échouer le déploiement : il sort toujours en 0, les échecs et
// les appels lents sortent en annotation `::warning::`. Il attend `--attente` secondes avant le
// premier appel, pour laisser le domaine public basculer sur le nouveau déploiement (délai non
// mesuré : à vérifier au premier déploiement réel). Les fiches ne sont pas pré-chauffées.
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

// Un appel GET, corps lu en entier (le cache se remplit à la fin de la réponse), délai maximal.
export async function appeler(
  url,
  {
    fetchImpl = fetch,
    delaiMs = DELAI_MAX_MS,
    seuilLentMs = SEUIL_LENT_MS,
    garderCorps = false,
  } = {},
) {
  const debut = performance.now();
  try {
    const res = await fetchImpl(url, {
      signal: AbortSignal.timeout(delaiMs),
      headers: { 'user-agent': 'elupedia-prechauffage' },
    });
    const corps = await res.text();
    const ms = Math.round(performance.now() - debut);
    return {
      url,
      statut: res.status,
      ms,
      cache: res.headers.get('x-vercel-cache') ?? 'absent',
      lent: ms > seuilLentMs,
      erreur: null,
      corps: garderCorps ? corps : null,
    };
  } catch (e) {
    const ms = Math.round(performance.now() - debut);
    const delai = e?.name === 'TimeoutError' || e?.name === 'AbortError';
    return {
      url,
      statut: null,
      ms,
      cache: 'absent',
      lent: false,
      erreur: delai
        ? `délai de ${delaiMs} ms dépassé`
        : String(e?.message ?? e),
      corps: null,
    };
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

function formaterLigne(r) {
  const statut = r.statut ?? 'sans réponse';
  const fin = r.erreur ? ` erreur=${r.erreur}` : '';
  return `[prechauffage] ${statut} ${r.ms} ms cache=${r.cache} ${r.url}${fin}`;
}

// Pré-chauffe l'index puis chaque adresse de même hôte. Ne lève jamais : retourne un bilan.
export async function prechauffer({
  base = SITE_DEFAUT,
  attenteS = ATTENTE_DEFAUT_S,
  fetchImpl = fetch,
  delaiMs = DELAI_MAX_MS,
  seuilLentMs = SEUIL_LENT_MS,
  sleep = (ms) => new Promise((r) => setTimeout(r, ms)),
  log = (m) => console.log(m),
  avertir = (m) => console.log(`::warning::${m}`),
} = {}) {
  const bilan = { indexOk: false, appels: 0, echecs: 0, lents: 0, ignorees: 0 };
  const options = { fetchImpl, delaiMs, seuilLentMs };
  const journaliser = (r) => {
    bilan.appels += 1;
    log(formaterLigne(r));
    if (r.erreur || r.statut === null || r.statut >= 400) {
      bilan.echecs += 1;
      avertir(
        `Pré-chauffage sitemaps : échec sur ${r.url} (${r.statut ?? r.erreur})`,
      );
    } else if (r.lent) {
      bilan.lents += 1;
      avertir(
        `Pré-chauffage sitemaps : réponse lente (${r.ms} ms) sur ${r.url}`,
      );
    }
  };

  try {
    if (attenteS > 0) await sleep(attenteS * 1000);
    const urlIndex = new URL(CHEMIN_INDEX, base).href;
    const index = await appeler(urlIndex, { ...options, garderCorps: true });
    journaliser(index);
    if (index.erreur || index.statut !== 200) {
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
    await parPool(cibles, PARALLELISME, async (u) =>
      journaliser(await appeler(u, options)),
    );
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
      `échecs=${bilan.echecs} lents=${bilan.lents} ignorées=${bilan.ignorees}`,
  );
  if (process.env.GITHUB_STEP_SUMMARY) {
    appendFileSync(
      process.env.GITHUB_STEP_SUMMARY,
      `Pré-chauffage des sitemaps : ${bilan.appels} appels, ${bilan.echecs} échec(s), ` +
        `${bilan.lents} lent(s), ${bilan.ignorees} adresse(s) ignorée(s).\n`,
    );
  }
  // Jamais bloquant pour le déploiement.
  process.exitCode = 0;
}
