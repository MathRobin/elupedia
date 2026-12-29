import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * robots.txt du site (#652) : les robots d'IA et les outils SEO commerciaux
 * relevés en volume dans les journaux sont écartés, les moteurs de recherche
 * et les assistants à la demande d'un utilisateur ne le sont pas. Ce test lit
 * le fichier servi tel quel (`packages/site/public/robots.txt`) et la section
 * « Robots d'exploration » de docs/DOMAINS.md : la liste `BLOCKED` ci-dessous
 * doit correspondre au fichier et figurer dans la documentation.
 */
const root = resolve(import.meta.dirname, '..');
const content = readFileSync(
  resolve(root, 'packages/site/public/robots.txt'),
  'utf-8',
);
const domains = readFileSync(resolve(root, 'docs/DOMAINS.md'), 'utf-8');

/** Section « Robots d'exploration » de docs/DOMAINS.md, jusqu'au titre suivant. */
function robotsSection(text) {
  const start = text.indexOf("## Robots d'exploration");
  if (start === -1) return '';
  const next = text.indexOf('\n## ', start + 1);
  return next === -1 ? text.slice(start) : text.slice(start, next);
}

/** Groupes du fichier : un tableau `{ agents, rules }` par bloc de règles. */
function parseGroups(text) {
  const groups = [];
  let current = null;
  for (const raw of text.split('\n')) {
    const line = raw.replace(/#.*$/, '').trim();
    if (!line) continue;
    const separator = line.indexOf(':');
    if (separator === -1) continue;
    const field = line.slice(0, separator).trim().toLowerCase();
    const value = line.slice(separator + 1).trim();
    if (field === 'user-agent') {
      if (!current || current.rules.length > 0) {
        current = { agents: [], rules: [] };
        groups.push(current);
      }
      current.agents.push(value);
    } else if (field === 'allow' || field === 'disallow') {
      if (current) current.rules.push({ field, value });
    }
  }
  return groups;
}

const groups = parseGroups(content);
const groupOf = (agent) =>
  groups.find((group) =>
    group.agents.some((name) => name.toLowerCase() === agent.toLowerCase()),
  );

const BLOCKED = [
  'ClaudeBot',
  'GPTBot',
  'meta-webindexer',
  'ShapBot',
  'meta-externalagent',
  'Amazonbot',
  'CCBot',
  'AhrefsBot',
  'SERankingBacklinksBot',
  'SemrushBot',
];

const NEVER_NAMED = [
  'Googlebot',
  'Bingbot',
  'ChatGPT-User',
  'Claude-User',
  'meta-externalfetcher',
];

describe('robots.txt (#652)', () => {
  it('écarte chaque robot listé de tout le site', () => {
    for (const agent of BLOCKED) {
      const group = groupOf(agent);
      expect(group, agent).toBeDefined();
      expect(group.rules, agent).toEqual([{ field: 'disallow', value: '/' }]);
    }
  });

  it("n'a qu'un robot par groupe", () => {
    for (const group of groups) {
      expect(group.agents).toHaveLength(1);
    }
  });

  it('laisse tout le site aux autres robots', () => {
    const group = groupOf('*');
    expect(group).toBeDefined();
    expect(group.rules).toEqual([{ field: 'allow', value: '/' }]);
  });

  it('ne nomme ni moteur de recherche ni assistant à la demande', () => {
    for (const agent of NEVER_NAMED) {
      expect(groupOf(agent), agent).toBeUndefined();
    }
  });

  it("n'écarte aucun robot en dehors de la liste", () => {
    const named = groups
      .flatMap((group) => group.agents)
      .filter((agent) => agent !== '*')
      .map((agent) => agent.toLowerCase())
      .sort();
    expect(named).toEqual(BLOCKED.map((agent) => agent.toLowerCase()).sort());
  });

  it('déclare le plan du site sur une ligne non commentée', () => {
    expect(content).toMatch(
      /^Sitemap: https:\/\/www\.elupedia\.fr\/sitemap-index\.xml$/m,
    );
  });

  it('documente chaque robot écarté dans docs/DOMAINS.md', () => {
    const section = robotsSection(domains);
    expect(section).not.toBe('');
    for (const agent of BLOCKED) {
      expect(section, agent).toContain(`\`${agent}\``);
    }
  });
});
