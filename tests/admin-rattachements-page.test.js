import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const adminDir = resolve(root, 'packages/admin');
const read = (p) => readFileSync(resolve(adminDir, p), 'utf-8');

describe('Pagination de la file de rattachements', () => {
  const actions = read('src/app/rattachements/actions.ts');
  const page = read('src/app/rattachements/page.tsx');

  // La file des parrainages de 2017 compte plus de 500 lignes. Elle était
  // coupée à 50 avec un « affiner par nom » : le reste n'était atteignable
  // qu'en devinant un nom.
  it('la file ne se coupe plus à 50 lignes sans recours', () => {
    expect(page).not.toContain('50 premiers résultats');
  });

  it('listUnresolved rend une page et le total de la sélection', () => {
    expect(actions).toContain('UnresolvedPage');
    expect(actions).toContain('pageSize = 50');
    expect(actions).toContain('.offset(offset)');
    // Le total doit compter la sélection, donc partager le `where` des lignes.
    expect(actions).toContain('count(*)::int');
    expect(actions.match(/\.where\(where\)/g)?.length).toBeGreaterThanOrEqual(
      4,
    );
  });

  // Un OFFSET sur un tri qui laisse des ex æquo rend un ordre instable d'une
  // page à l'autre : des lignes se répètent et d'autres disparaissent.
  it('le tri des deux files se termine par l’identifiant', () => {
    expect(actions).toContain('asc(sponsorships.id)');
    expect(actions).toContain('asc(senatorialCandidates.id)');
  });

  it('la page utilise le composant Pagination de Mantine', () => {
    expect(page).toContain('Pagination');
    expect(page).toContain('total={pageCount}');
    expect(page).toContain('value={page}');
  });

  // L'utilisateur est daltonien : le bouton actif de Mantine ne se distingue
  // que par sa couleur de fond, donc la page courante est aussi écrite.
  it('la page courante est écrite en clair, pas seulement colorée', () => {
    expect(page).toContain('page {page} sur {pageCount}');
  });

  // Rester en page 7 après avoir changé d'année ou filtré afficherait une
  // page vide d'une sélection plus courte.
  it('le numéro de page revient à 1 quand la sélection change', () => {
    expect(page.match(/setPage\(1\)/g)?.length).toBeGreaterThanOrEqual(3);
  });

  it('un onglet sans année vide le tableau', () => {
    expect(page).toContain('setRows([])');
  });

  // Après un rattachement la page courante a perdu une ligne : elle doit se
  // recompléter depuis la suivante, et reculer si elle était la dernière.
  it('un rattachement relit la page courante', () => {
    expect(page).toContain('reloadToken');
    expect(page).toContain('setPage((p) => Math.max(1, p - 1))');
  });
});

/**
 * Deuxième sortie de la file : constater qu'aucune fiche n'existe. Sans elle,
 * une ligne que personne ne peut recevoir restait dans la file à chaque
 * passage — le vrai coût de la revue, pas la recherche de fiche.
 */
describe('Sortie « aucune fiche » de la file de rattachements', () => {
  const actions = read('src/app/rattachements/actions.ts');
  const page = read('src/app/rattachements/page.tsx');
  const schema = readFileSync(
    resolve(root, 'packages/shared/src/schema/sponsorships.ts'),
    'utf-8',
  );
  const reconcile = readFileSync(
    resolve(root, 'packages/ingest/src/reconcile-elections.ts'),
    'utf-8',
  );

  it('l’action écarte la ligne sans toucher à official_id', () => {
    expect(actions).toContain('export async function markNoOfficial');
    expect(actions).toContain('MANUAL_NO_OFFICIAL');
    // Écrire un official_id engagerait une fiche publique : ce constat ne
    // doit poser que `resolution`.
    const body = actions.slice(actions.indexOf('markNoOfficial'));
    expect(body.slice(0, body.indexOf('restoreToQueue'))).not.toContain(
      'officialId,',
    );
  });

  // Un clic de trop ferait disparaître la ligne sans recours : la page garde
  // les lignes écartées et `restoreToQueue` les remet en file.
  it('l’action est annulable', () => {
    expect(actions).toContain('export async function restoreToQueue');
    expect(page).toContain('restoreToQueue');
    expect(page).toContain('Annuler');
  });

  // Ne remettre en file que ce qui a été écarté à la main : repasser un
  // `no_match` du résolveur à null ramènerait des lignes sans fiche.
  it('l’annulation ne ramène que les lignes écartées à la main', () => {
    const body = actions.slice(actions.indexOf('restoreToQueue'));
    expect(body).toContain('MANUAL_NO_OFFICIAL');
  });

  // `reconcile` recalcule ses verdicts à chaque run : écrit en `no_match`, le
  // constat humain redeviendrait `ambiguous` et la ligne reviendrait sans fin.
  it('le constat humain est une valeur à part, que reconcile n’écrase pas', () => {
    expect(schema).toContain("MANUAL_NO_OFFICIAL = 'no_official'");
    expect(schema).not.toContain(
      "reconciliationResolutionEnum = ['no_match', 'ambiguous', 'no_official']",
    );
    expect(reconcile).toContain('keepsManualDismissal');
    expect(
      reconcile.match(/keepsManualDismissal\(/g)?.length,
    ).toBeGreaterThanOrEqual(3);
  });

  // L'utilisateur est daltonien : les deux boutons d'une ligne et l'encadré
  // des lignes écartées doivent se distinguer par leur texte.
  it('les deux sorties portent un intitulé, pas une couleur', () => {
    expect(page).toContain('Rattacher…');
    expect(page).toContain('Aucune fiche');
    expect(page).toContain('Écartées pendant cette visite');
  });

  // C'est après avoir cherché, dans la fenêtre de recherche, qu'on constate
  // qu'aucune fiche ne convient : la sortie doit y être aussi.
  it('la sortie est aussi offerte depuis la fenêtre de recherche', () => {
    expect(page).toContain('Aucune fiche ne correspond');
  });
});
