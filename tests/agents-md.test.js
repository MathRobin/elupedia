/**
 * Vérifie les consignes de dépôt lues par Claude Code.
 *
 * Elles vivent dans AGENTS.md depuis la réorganisation en chef de projet ;
 * CLAUDE.md ne garde que le rôle et importe le reste par `@AGENTS.md`. Les
 * assertions de contenu portent donc sur AGENTS.md, et une assertion à part
 * garde la chaîne d'import : sans elle, déplacer le contenu sans toucher au
 * lien rendrait tout invisible à Claude Code sans qu'aucun test ne bronche.
 * C'est exactement ce qui est arrivé aux anciennes assertions de ce fichier,
 * restées sur CLAUDE.md après le déménagement du contenu.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const agentsMd = readFileSync(resolve(root, 'AGENTS.md'), 'utf-8');
const claudeMd = readFileSync(resolve(root, 'CLAUDE.md'), 'utf-8');

describe('CLAUDE.md', () => {
  it('exists at repo root', () => {
    expect(existsSync(resolve(root, 'CLAUDE.md'))).toBe(true);
  });

  // Le lien qui rend AGENTS.md visible à Claude Code. Le perdre reviendrait
  // à retirer toutes les consignes du dépôt, silencieusement.
  it('imports AGENTS.md', () => {
    expect(claudeMd).toContain('@AGENTS.md');
  });

  it('states the project-manager role and points to the ticket workflow', () => {
    expect(claudeMd).toMatch(/chef de projet/i);
    expect(claudeMd).toContain('AGENTS.md');
  });
});

describe('AGENTS.md', () => {
  it('exists at repo root', () => {
    expect(existsSync(resolve(root, 'AGENTS.md'))).toBe(true);
  });

  for (const section of [
    'Stack',
    'Structure du monorepo',
    'Conventions base de données',
    'Commandes',
    'Conventions de code',
    'Documentation',
    "Workflow d'un ticket",
  ]) {
    it(`contains section "${section}"`, () => {
      expect(agentsMd).toContain(`## ${section}`);
    });
  }

  it('mentions the tech stack components', () => {
    expect(agentsMd).toContain('Astro');
    expect(agentsMd).toContain('React');
    expect(agentsMd).toContain('Tailwind');
    expect(agentsMd).toContain('Neon');
    expect(agentsMd).toContain('Drizzle');
    expect(agentsMd).toContain('Yarn');
  });

  it('documents snake_case convention in English', () => {
    expect(agentsMd).toMatch(/anglais/i);
    expect(agentsMd).toContain('snake_case');
  });

  it('references docs/ directory', () => {
    expect(agentsMd).toContain('docs/');
  });

  it('lists key commands', () => {
    expect(agentsMd).toContain('yarn lint');
    expect(agentsMd).toContain('yarn test');
    expect(agentsMd).toContain('yarn typecheck');
  });
});

describe('AGENTS.md error case', () => {
  it('reading a non-existent md file throws', () => {
    expect(() =>
      readFileSync(resolve(root, 'NONEXISTENT.md'), 'utf-8'),
    ).toThrow();
  });
});
