// Garde-fou #619 : la version de @playwright/test (yarn.lock) doit être celle de
// l'image Docker Playwright citée dans ci.yml, scripts/visual-regression-docker.sh
// et packages/e2e/README.md. Sinon les navigateurs de l'image ne correspondent pas
// à ceux attendus par Playwright (« Executable doesn't exist » en CI).
// Lit les fichiers tels quels : pas de réseau, pas d'image à tirer.

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const IMAGE_RE = /mcr\.microsoft\.com\/playwright:v(\d+\.\d+\.\d+)-noble/g;

function lockVersion() {
  const lines = readFileSync(resolve(root, 'yarn.lock'), 'utf-8').split('\n');
  const start = lines.findIndex((l) => l.startsWith('"@playwright/test@npm:'));
  expect(start, 'entrée @playwright/test absente de yarn.lock').toBeGreaterThan(
    -1,
  );
  const versionLine = lines
    .slice(start + 1)
    .find((l) => l.startsWith('  version: '));
  return versionLine.slice('  version: '.length).trim();
}

function imageTags(relPath) {
  const content = readFileSync(resolve(root, relPath), 'utf-8');
  return [...content.matchAll(IMAGE_RE)].map((m) => m[1]);
}

describe('image Playwright alignée sur @playwright/test (#619)', () => {
  const version = lockVersion();

  it.each([
    '.github/workflows/ci.yml',
    'scripts/visual-regression-docker.sh',
    'packages/e2e/README.md',
  ])(
    '%s cite au moins une image et toutes au même numéro que yarn.lock',
    (relPath) => {
      const tags = imageTags(relPath);
      expect(
        tags.length,
        `aucune image Playwright dans ${relPath}`,
      ).toBeGreaterThan(0);
      for (const tag of tags) {
        expect(tag, relPath).toBe(version);
      }
    },
  );
});
