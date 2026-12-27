import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');

describe('Fiche élu (#53)', () => {
  const pagePath = resolve(
    root,
    'packages/site/src/pages/elus/[slug]/index.astro',
  );

  it('[slug].astro exists', () => {
    expect(existsSync(pagePath)).toBe(true);
  });

  it('is server-rendered (prerender = false)', () => {
    const content = readFileSync(pagePath, 'utf-8');
    expect(content).toContain('export const prerender = false');
  });

  it('queries officials with mandates', () => {
    const content = readFileSync(pagePath, 'utf-8');
    expect(content).toContain('officials');
    expect(content).toContain('mandates');
  });

  it('reads the birth date only as a year (#563), never in full', () => {
    const content = readFileSync(pagePath, 'utf-8');
    const withoutYearOnly = content.replace(
      /extract\(year from \$\{officials\.birthDate\}\)/g,
      '',
    );
    expect(withoutYearOnly).not.toContain('birthDate');
    expect(content).not.toMatch(/Né(e)? le/);
  });

  it('displays identity (name, photo)', () => {
    const content = readFileSync(pagePath, 'utf-8');
    expect(content).toContain('deputy.firstName');
    expect(content).toContain('deputy.lastName');
    expect(content).toContain('deputy.photoUrl');
  });

  it('displays current mandate details', () => {
    const content = readFileSync(pagePath, 'utf-8');
    expect(content).toContain('deputy.mandateType');
    expect(content).toContain('deputy.district');
    expect(content).toContain('deputy.politicalGroup');
    expect(content).toContain('deputy.startDate');
  });

  it('has a back link to the homepage', () => {
    const content = readFileSync(pagePath, 'utf-8');
    expect(content).toContain('href="/elus"');
    expect(content).toContain('Retour');
  });

  it('uses BaseLayout with dynamic title', () => {
    const content = readFileSync(pagePath, 'utf-8');
    expect(content).toContain('<BaseLayout');
    expect(content).toContain('title={fullName}');
  });

  it('homepage links to /elus/ path', () => {
    const listPath = resolve(
      root,
      'packages/site/src/components/OfficialsList.tsx',
    );
    const content = readFileSync(listPath, 'utf-8');
    expect(content).toContain('/elus/');
  });
});

describe('Fiche élu — section votes (#54)', () => {
  const pagePath = resolve(
    root,
    'packages/site/src/pages/elus/[slug]/index.astro',
  );

  it('queries votes and ballots', () => {
    const content = readFileSync(pagePath, 'utf-8');
    expect(content).toContain('votes');
    expect(content).toContain('ballots');
  });

  it('sorts votes by date descending, in SQL with a limit (législatures AN 14 à 17)', () => {
    const content = readFileSync(pagePath, 'utf-8');
    expect(content).toContain('.orderBy(desc(ballots.date))');
    expect(content).toContain('.limit(RECENT_ITEMS_LIMIT)');
  });

  it('displays vote history table', () => {
    const content = readFileSync(pagePath, 'utf-8');
    expect(content).toContain('<table');
    expect(content).toContain('v.ballotTitle');
    expect(content).toContain('v.ballotDate');
    expect(content).toContain('v.position');
  });

  it('translates vote positions to French', () => {
    const content = readFileSync(pagePath, 'utf-8');
    expect(content).toContain("for: 'Pour'");
    expect(content).toContain("against: 'Contre'");
    expect(content).toContain("abstain: 'Abstention'");
    expect(content).toContain("absent: 'Absent'");
  });

  it('handles empty votes list', () => {
    const content = readFileSync(pagePath, 'utf-8');
    expect(content).toContain('Aucun vote enregistré');
  });

  it('has color-coded position badges', () => {
    const content = readFileSync(pagePath, 'utf-8');
    expect(content).toContain('positionColors');
    expect(content).toContain('text-green-700');
    expect(content).toContain('text-red-700');
  });

  it('links ballot title to scrutin detail page', () => {
    const content = readFileSync(pagePath, 'utf-8');
    expect(content).toContain('/scrutins/${v.ballotId}');
    expect(content).toContain('v.ballotId');
  });
});

describe('Fiche élu — section affiliations (#55)', () => {
  const pagePath = resolve(
    root,
    'packages/site/src/pages/elus/[slug]/index.astro',
  );

  it('queries affiliations table', () => {
    const content = readFileSync(pagePath, 'utf-8');
    expect(content).toContain('affiliations');
    expect(content).toContain('deputyAffiliations');
  });

  it('sorts affiliations by date descending', () => {
    const content = readFileSync(pagePath, 'utf-8');
    expect(content).toContain('desc(affiliations.startDate)');
  });

  it('displays party/group name and date range', () => {
    const content = readFileSync(pagePath, 'utf-8');
    expect(content).toContain('a.partyOrGroup');
    expect(content).toContain('a.startDate');
    expect(content).toContain('a.endDate');
  });

  it('shows "en cours" for active affiliations', () => {
    const content = readFileSync(pagePath, 'utf-8');
    expect(content).toContain('en cours');
  });

  it('handles empty affiliations list', () => {
    const content = readFileSync(pagePath, 'utf-8');
    expect(content).toContain('Aucune affiliation enregistrée');
  });
});

describe('Fiche élu — section collaborateurs (#56)', () => {
  const pagePath = resolve(
    root,
    'packages/site/src/pages/elus/[slug]/index.astro',
  );

  it('queries staffers table', () => {
    const content = readFileSync(pagePath, 'utf-8');
    expect(content).toContain('staffers');
    expect(content).toContain('deputyStaffers');
  });

  it('displays staffer name and dates', () => {
    const content = readFileSync(pagePath, 'utf-8');
    expect(content).toContain('s.firstName');
    expect(content).toContain('s.lastName');
    expect(content).toContain('s.startDate');
  });

  it('shows active/inactive badges', () => {
    const content = readFileSync(pagePath, 'utf-8');
    expect(content).toContain('actif');
    expect(content).toContain('inactif');
  });

  it('handles empty staffers list', () => {
    const content = readFileSync(pagePath, 'utf-8');
    expect(content).toContain('Aucun collaborateur enregistré');
  });
});

describe('Fiche élu — section participations (#57)', () => {
  const pagePath = resolve(
    root,
    'packages/site/src/pages/elus/[slug]/index.astro',
  );

  it('queries interests table', () => {
    const content = readFileSync(pagePath, 'utf-8');
    expect(content).toContain('interests');
    expect(content).toContain('deputyInterests');
  });

  it('displays entity name and declared date', () => {
    const content = readFileSync(pagePath, 'utf-8');
    expect(content).toContain('i.entityName');
    expect(content).toContain('i.declaredDate');
  });

  it('translates interest categories to French', () => {
    const content = readFileSync(pagePath, 'utf-8');
    expect(content).toContain('Participations financières');
    expect(content).toContain('Activités bénévoles');
  });

  it('shows role description when available', () => {
    const content = readFileSync(pagePath, 'utf-8');
    expect(content).toContain('i.roleDescription');
  });

  it('handles empty interests list', () => {
    const content = readFileSync(pagePath, 'utf-8');
    expect(content).toContain('Aucun intérêt déclaré');
  });
});

describe('Fiche élu — section presse (#58)', () => {
  const pagePath = resolve(
    root,
    'packages/site/src/pages/elus/[slug]/index.astro',
  );

  it('queries press_mentions table', () => {
    const content = readFileSync(pagePath, 'utf-8');
    expect(content).toContain('pressMentions');
    expect(content).toContain('deputyPress');
  });

  it('displays article title as link to source', () => {
    const content = readFileSync(pagePath, 'utf-8');
    expect(content).toContain('p.sourceUrl');
    expect(content).toContain('p.title');
    expect(content).toContain('target="_blank"');
    expect(content).toContain('rel="noopener noreferrer"');
  });

  it('shows source name and published date', () => {
    const content = readFileSync(pagePath, 'utf-8');
    expect(content).toContain('p.sourceName');
    expect(content).toContain('p.publishedDate');
  });

  it('handles empty press list', () => {
    const content = readFileSync(pagePath, 'utf-8');
    expect(content).toContain('Aucune mention presse enregistrée');
  });
});

describe('Fiche élu — section adresses (#59)', () => {
  const pagePath = resolve(
    root,
    'packages/site/src/pages/elus/[slug]/index.astro',
  );

  it('queries addresses table', () => {
    const content = readFileSync(pagePath, 'utf-8');
    expect(content).toContain('addresses');
    expect(content).toContain('deputyAddresses');
  });

  it('translates address types to French', () => {
    const content = readFileSync(pagePath, 'utf-8');
    expect(content).toContain('Permanence');
    expect(content).toContain('Bureau AN');
  });

  it('displays address details', () => {
    const content = readFileSync(pagePath, 'utf-8');
    expect(content).toContain('addr.street');
    expect(content).toContain('addr.postalCode');
    expect(content).toContain('addr.city');
  });

  it('shows phone and email as clickable links', () => {
    const content = readFileSync(pagePath, 'utf-8');
    expect(content).toContain('tel:');
    expect(content).toContain('mailto:');
    expect(content).toContain('addr.phone');
    expect(content).toContain('addr.email');
  });

  it('handles empty addresses list', () => {
    const content = readFileSync(pagePath, 'utf-8');
    expect(content).toContain('Aucune adresse enregistrée');
  });
});

describe('Fiche élu — section liens extérieurs (#60)', () => {
  const pagePath = resolve(
    root,
    'packages/site/src/pages/elus/[slug]/index.astro',
  );

  it('queries external_links table filtered by published status', () => {
    const content = readFileSync(pagePath, 'utf-8');
    expect(content).toContain('externalLinks');
    expect(content).toContain('deputyLinks');
    expect(content).toContain("eq(externalLinks.status, 'published')");
  });

  it('has platform labels for all supported platforms', () => {
    const content = readFileSync(pagePath, 'utf-8');
    expect(content).toContain('X (Twitter)');
    expect(content).toContain('Facebook');
    expect(content).toContain('Instagram');
    expect(content).toContain('YouTube');
    expect(content).toContain('TikTok');
    expect(content).toContain('MaDada.fr');
    expect(content).toContain('Wikipédia');
  });

  it('renders links as external with noopener', () => {
    const content = readFileSync(pagePath, 'utf-8');
    expect(content).toContain('l.url');
    expect(content).toContain('target="_blank"');
    expect(content).toContain('noopener noreferrer');
  });

  it('displays platform label for each link', () => {
    const content = readFileSync(pagePath, 'utf-8');
    expect(content).toContain('platformLabels[l.platform]');
  });

  it('handles empty links list', () => {
    const content = readFileSync(pagePath, 'utf-8');
    expect(content).toContain('Aucun lien externe enregistré');
  });

  it('shows TikTok as a card, not a pill (#505)', () => {
    const content = readFileSync(pagePath, 'utf-8');
    expect(content).toMatch(/new Set\(\[[^\]]*'tiktok'[^\]]*\]\)/);
    expect(content).toContain('fa-brands fa-tiktok h-5 w-5');
    expect(content).toContain("label: 'TikTok'");
    // Toute plateforme en carte a sa config, sinon elle disparaît sans erreur.
    const set = content.match(
      /const cardPlatforms = new Set\(\[([^\]]*)\]\)/,
    )[1];
    for (const p of set.match(/'([a-z_]+)'/g).map((x) => x.slice(1, -1))) {
      expect(content).toMatch(new RegExp(`\\s${p}: \\{\\s+icon:`));
    }
  });

  it('ne produit pas de carte pour une URL vide ou non http(s) (#505)', () => {
    const content = readFileSync(pagePath, 'utf-8');
    expect(content).toContain("from '../../../lib/link-cards.js'");
    // Le filtre (plateforme, http(s), exclusion d'official_page pour un maire)
    // vit dans selectCardLinks, testé à part dans lib/link-cards.test.ts.
    expect(content).toMatch(
      /selectCardLinks\(deputyLinks, cardPlatforms, isMaire\)/,
    );
  });

  it('shows official_page as a « Site web » card, not a pill (#534)', () => {
    const content = readFileSync(pagePath, 'utf-8');
    const set = content.match(
      /const cardPlatforms = new Set\(\[([^\]]*)\]\)/,
    )[1];
    expect(set).toContain("'official_page'");
    expect(content).toMatch(
      /official_page: \{\s+icon: '<i class="fa-solid fa-link h-5 w-5"[^>]*><\/i>',\s+color: 'text-slate-600',\s+hoverColor: 'group-hover:text-slate-800',\s+label: 'Site web',\s+\}/,
    );
    // Plus aucune pastille pour official_page : les pastilles ne prennent que
    // les plateformes hors du jeu de cartes.
    expect(content).toContain(
      'const pillLinks = deputyLinks.filter((l) => !cardPlatforms.has(l.platform));',
    );
    expect(content).not.toMatch(/official_page: 'Fiche officielle'/);
  });

  it('never renders a URL or a label from the database with set:html (#534)', () => {
    const content = readFileSync(pagePath, 'utf-8');
    // Une URL de la base passée à set:html est interprétée comme du HTML
    // (injection). Les sous-titres sont du texte brut ; seules les icônes,
    // constantes du code, passent par set:html (iconHtml).
    expect(content).not.toContain('subtitleHtml');
    expect(content).not.toMatch(/set:html=\{c\.(subtitle|label|href)\b/);
    expect(content).not.toMatch(
      /set:html=\{(displayUrl|l\.url|maireOfficialLink\.url)\b/,
    );
    expect(content).toContain('{c.subtitle}');
    expect(content).toContain('<Fragment set:html={c.iconHtml} />');
  });

  it('keeps the mairie card for mayors, with no duplicate official_page (#534)', () => {
    const content = readFileSync(pagePath, 'utf-8');
    expect(content).toContain(
      'const maireOfficialLink = mairieLink(deputyLinks, isMaire);',
    );
    expect(content).toContain("label: 'Mairie'");
    expect(content).toContain('subtitle: institutionSubtitle,');
  });

  it('donne un nom accessible précis à chaque carte (#505)', () => {
    const content = readFileSync(pagePath, 'utf-8');
    expect(content).toContain('aria-label={`${c.label}, lien externe`}');
  });

  it('shows Instagram as a card, not a pill (#472)', () => {
    const content = readFileSync(pagePath, 'utf-8');
    // Le jeu de cartes doit contenir Instagram, sinon il retombe dans les pastilles.
    expect(content).toMatch(/new Set\(\[[^\]]*'instagram'[^\]]*\]\)/);
    // Carte : même structure que les autres (icône de marque, libellé, URL).
    expect(content).toContain('fa-brands fa-instagram h-5 w-5');
    expect(content).toContain("label: 'Instagram'");
  });

  it('gives every card platform a config entry (#472)', () => {
    const content = readFileSync(pagePath, 'utf-8');
    const setMatch = content.match(
      /const cardPlatforms = new Set\(\[([^\]]*)\]\)/,
    );
    expect(setMatch).not.toBeNull();
    const platforms = [...setMatch[1].matchAll(/'([a-z_]+)'/g)].map(
      (m) => m[1],
    );
    for (const platform of platforms) {
      expect(content).toMatch(new RegExp(`^\\s+${platform}: \\{`, 'm'));
    }
  });

  it('shows YouTube as a card, not a pill (#473)', () => {
    const content = readFileSync(pagePath, 'utf-8');
    // Le jeu de cartes doit contenir YouTube, sinon il retombe dans les pastilles.
    expect(content).toMatch(/new Set\(\[[^\]]*'youtube'[^\]]*\]\)/);
    // Carte : icône de marque Font Awesome, libellé, URL affichée sans protocole.
    expect(content).toContain('fa-brands fa-youtube h-5 w-5');
    expect(content).toContain("label: 'YouTube'");
  });

  it('sorts all grid cards, institutions included, by label in French order (#473)', () => {
    const content = readFileSync(pagePath, 'utf-8');
    // Les cartes institutionnelles (AN, Sénat, PE, mairie) et les cartes
    // plateforme passent par une seule liste, triée avant le rendu.
    // Le tri est `sortByLabel` (lib/link-cards.ts, testé à part, ordre français).
    expect(content).toContain('sortByLabel(cardItems)');
    expect(content).toContain("label: 'Assemblée nationale'");
    expect(content).toContain("label: 'Sénat'");
    expect(content).toContain("label: 'Parlement européen'");
    expect(content).toContain("label: 'Mairie'");
    // Le tri doit précéder le rendu, sinon l'ordre affiché reste celui des données.
    const sortAt = content.indexOf('sortByLabel(cardItems)');
    const renderAt = content.indexOf('sortedCardItems.map(');
    expect(sortAt).toBeGreaterThan(-1);
    expect(renderAt).toBeGreaterThan(sortAt);
    // Aucune carte institutionnelle ne doit encore être rendue en JSX hors de la liste.
    expect(content).not.toMatch(
      /\{deputy\.(anId|photoUrl|europarlId) && \(\s*<a/,
    );
    expect(content).not.toMatch(/\{maireOfficialLink && \(\s*<a/);
  });

  it('no longer lists YouTube as a text pill label (#473)', () => {
    const content = readFileSync(pagePath, 'utf-8');
    expect(content).not.toMatch(/^\s+youtube: 'YouTube',/m);
  });
});

describe('Fiche élu — activité parlementaire (#62)', () => {
  const pagePath = resolve(
    root,
    'packages/site/src/pages/elus/[slug]/index.astro',
  );

  it('queries parliamentary_activity table', () => {
    const content = readFileSync(pagePath, 'utf-8');
    expect(content).toContain('parliamentaryActivity');
    expect(content).toContain('deputyActivities');
  });

  it('translates activity types to French', () => {
    const content = readFileSync(pagePath, 'utf-8');
    expect(content).toContain('Question écrite');
    expect(content).toContain('Question orale');
    expect(content).toContain('Amendement');
    expect(content).toContain('Rapport');
  });

  it('displays activity table with date, type, title, status', () => {
    const content = readFileSync(pagePath, 'utf-8');
    expect(content).toContain('act.date');
    expect(content).toContain('act.type');
    expect(content).toContain('act.title');
    expect(content).toContain('act.status');
  });

  it('shows amendment status with colored badges', () => {
    const content = readFileSync(pagePath, 'utf-8');
    expect(content).toContain('statusLabels');
    expect(content).toContain('statusColors');
    expect(content).toContain('Adopté');
    expect(content).toContain('Rejeté');
    expect(content).toContain('Retiré');
  });

  it('handles empty activities list', () => {
    const content = readFileSync(pagePath, 'utf-8');
    expect(content).toContain('Aucune activité parlementaire enregistrée');
  });
});

describe('Fiche élu — commissions & groupes (#63)', () => {
  const pagePath = resolve(
    root,
    'packages/site/src/pages/elus/[slug]/index.astro',
  );

  it('queries committees table', () => {
    const content = readFileSync(pagePath, 'utf-8');
    expect(content).toContain('committees');
    expect(content).toContain('deputyCommittees');
  });

  it('translates committee types to French', () => {
    const content = readFileSync(pagePath, 'utf-8');
    expect(content).toContain('committeeTypeLabels');
    expect(content).toContain('Commission permanente');
    expect(content).toContain('Commission spéciale');
    expect(content).toContain('Délégation');
    expect(content).toContain("Groupe d'études");
    expect(content).toContain("Groupe d'amitié");
    expect(content).toContain("Mission d'information");
    expect(content).toContain("Commission d'enquête");
  });

  it('links each committee type to its glossary entry', () => {
    const content = readFileSync(pagePath, 'utf-8');
    expect(content).toContain('committeeTypeGlossarySlug');
    expect(content).toContain(
      'href={`/glossaire/${committeeTypeGlossarySlug[c.type]}`}',
    );
  });

  it('renders campaign accounts with the CampaignAccountCard component', () => {
    const content = readFileSync(pagePath, 'utf-8');
    expect(content).toContain(
      "import CampaignAccountCard from '../../../components/CampaignAccountCard.astro';",
    );
    expect(content).toContain('<CampaignAccountCard account={ca} />');
    expect(content).not.toContain('const decisionLabels');
  });

  it('links each campaign decision card to its glossary anchor', () => {
    const card = readFileSync(
      resolve(root, 'packages/site/src/components/CampaignAccountCard.astro'),
      'utf-8',
    );
    expect(card).toContain('campaignDecisionLink');
    expect(card).toContain('href={decisionLink.href}');
    expect(card).toContain('{decisionLink.text}');
  });

  it('displays the role within the organe', () => {
    const content = readFileSync(pagePath, 'utf-8');
    expect(content).toContain('role: committees.role');
    expect(content).toContain('<th class="py-2 pr-4">Rôle</th>');
    expect(content).toContain('c.role');
  });

  it('displays committee name and type badge', () => {
    const content = readFileSync(pagePath, 'utf-8');
    expect(content).toContain('c.name');
    expect(content).toContain('c.type');
  });

  it('shows date range with "en cours" for active', () => {
    const content = readFileSync(pagePath, 'utf-8');
    expect(content).toContain('c.startDate');
    expect(content).toContain('c.endDate');
    expect(content).toContain('en cours');
  });

  it('handles empty committees list', () => {
    const content = readFileSync(pagePath, 'utf-8');
    expect(content).toContain('Aucune commission enregistrée');
  });
});

describe('Fiche élu — historique électoral (#64)', () => {
  const pagePath = resolve(
    root,
    'packages/site/src/pages/elus/[slug]/index.astro',
  );

  it('queries electoral_results table', () => {
    const content = readFileSync(pagePath, 'utf-8');
    expect(content).toContain('electoralResults');
    expect(content).toContain('deputyElectoralResults');
  });

  it('displays election table with date, type, round, score, opponents', () => {
    const content = readFileSync(pagePath, 'utf-8');
    expect(content).toContain('er.electionDate');
    expect(content).toContain('er.electionType');
    expect(content).toContain('er.round');
    expect(content).toContain('er.scorePercent');
    expect(content).toContain('er.opponentCount');
  });

  it('translates round numbers to French', () => {
    const content = readFileSync(pagePath, 'utf-8');
    expect(content).toContain('roundLabels');
    expect(content).toContain('1er tour');
    expect(content).toContain('2nd tour');
  });

  it('formats score as percentage', () => {
    const content = readFileSync(pagePath, 'utf-8');
    expect(content).toContain('scorePercent.toFixed(1)');
  });

  it('handles empty electoral results list', () => {
    const content = readFileSync(pagePath, 'utf-8');
    expect(content).toContain('Aucun résultat électoral enregistré');
  });
});

describe('Fiche élu — InterestDetailDrawer integration (#181)', () => {
  const pagePath = resolve(
    root,
    'packages/site/src/pages/elus/[slug]/index.astro',
  );

  it('imports InterestDetailDrawer component', () => {
    const content = readFileSync(pagePath, 'utf-8');
    expect(content).toContain('import InterestDetailDrawer from');
  });

  it('renders InterestDetailDrawer with client:idle', () => {
    const content = readFileSync(pagePath, 'utf-8');
    expect(content).toContain('<InterestDetailDrawer client:idle');
  });

  it('makes interest items clickable with data attribute', () => {
    const content = readFileSync(pagePath, 'utf-8');
    expect(content).toContain('data-interest-detail');
    expect(content).toContain('cursor-pointer');
  });

  it('dispatches open-interest-detail custom event on click', () => {
    const content = readFileSync(pagePath, 'utf-8');
    expect(content).toContain('open-interest-detail');
    expect(content).toContain('interestDetail');
  });

  it('queries enriched interest fields', () => {
    const content = readFileSync(pagePath, 'utf-8');
    expect(content).toContain('interests.declarantComment');
    expect(content).toContain('interests.ownershipDetail');
    expect(content).toContain('interests.annualAmount');
    expect(content).toContain('interests.sourceDocumentUrl');
  });

  it('queries declaration_snapshots table', () => {
    const content = readFileSync(pagePath, 'utf-8');
    expect(content).toContain('declarationSnapshots');
    expect(content).toContain('deputySnapshots');
  });

  it('passes deputySnapshots in props', () => {
    const content = readFileSync(pagePath, 'utf-8');
    expect(content).toContain('deputySnapshots');
  });
});

describe('Fiche élu — attribution des sources inline', () => {
  const pagePath = resolve(
    root,
    'packages/site/src/pages/elus/[slug]/index.astro',
  );

  it('shows source attribution with retrieval date per section', () => {
    const content = readFileSync(pagePath, 'utf-8');
    expect(content).toContain('fmtRetrieval(sectionDates.');
    expect(content).toContain('dernière récupération le');
  });

  it('does not contain provenance modals', () => {
    const content = readFileSync(pagePath, 'utf-8');
    expect(content).not.toContain('an-provenance-modal');
    expect(content).not.toContain('liens-provenance-modal');
    expect(content).not.toContain('setupModal');
  });
});

describe('Fiche élu — indicateur dernière mise à jour (#67)', () => {
  const pagePath = resolve(
    root,
    'packages/site/src/pages/elus/[slug]/index.astro',
  );

  it('computes lastUpdated from updatedAt timestamps', () => {
    const content = readFileSync(pagePath, 'utf-8');
    expect(content).toContain('lastUpdated');
    expect(content).toContain('item.updatedAt');
  });

  it('computes lastUpdated from child records', () => {
    const content = readFileSync(pagePath, 'utf-8');
    expect(content).toContain('lastUpdated');
    expect(content).toContain('updatedAt');
  });

  it('displays last updated indicator', () => {
    const content = readFileSync(pagePath, 'utf-8');
    expect(content).toContain('Dernière mise à jour le');
    expect(content).toContain('lastUpdated');
  });
});

describe('Fiche élu — eurodéputés (M24T7)', () => {
  const pagePath = resolve(
    root,
    'packages/site/src/pages/elus/[slug]/index.astro',
  );

  it('shows affiliations and votes sections for eurodeputes too, not just AN/Sénat', () => {
    const content = readFileSync(pagePath, 'utf-8');
    expect(content).toContain('isEurodepute');
    expect(content).toContain('showAffiliationsAndVotes');
    expect(content).toContain(
      'const showAffiliationsAndVotes = isParliamentary || isEurodepute;',
    );
  });

  it('keeps collaborateurs/commissions restricted to AN/Sénat (no data ingested for MEPs)', () => {
    const content = readFileSync(pagePath, 'utf-8');
    expect(content).toContain(
      '{isParliamentary && <section id="collaborateurs"',
    );
    expect(content).toContain('{isParliamentary && <section id="commissions"');
  });

  it('distinguishes European political group from national party in affiliations', () => {
    const content = readFileSync(pagePath, 'utf-8');
    expect(content).toContain("a.kind === 'european_group'");
    expect(content).toContain("a.kind === 'national_party'");
    expect(content).toContain('Groupe politique européen');
    expect(content).toContain('Parti national');
  });

  it('links to the official EP declaration of interests instead of HATVP for MEPs', () => {
    const content = readFileSync(pagePath, 'utf-8');
    expect(content).toContain('europarlDeclarationUrl');
    expect(content).toContain('/meps/fr/${deputy.europarlId}/x/declarations');
    expect(content).toContain('pas soumis au régime déclaratif de la HATVP');
  });
});

describe('Fiche élu — questions parlementaires européennes (M24T5)', () => {
  const pagePath = resolve(
    root,
    'packages/site/src/pages/elus/[slug]/index.astro',
  );

  it('shows the activité parlementaire section for eurodeputes too, now that EP questions are ingested', () => {
    const content = readFileSync(pagePath, 'utf-8');
    expect(content).toContain(
      'const showActivite = isParliamentary || isEurodepute;',
    );
    expect(content).toContain('{showActivite && <section id="activite"');
  });

  it('labels the interpellation activity type', () => {
    const content = readFileSync(pagePath, 'utf-8');
    expect(content).toContain("interpellation: 'Interpellation'");
  });

  it('opens the detail drawer for interpellations too, like written/oral questions', () => {
    const content = readFileSync(pagePath, 'utf-8');
    expect(content).toContain(
      "act.type === 'written_question' || act.type === 'oral_question' || act.type === 'interpellation'",
    );
  });
});
