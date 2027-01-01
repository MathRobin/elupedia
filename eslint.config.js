import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import prettier from 'eslint-config-prettier';

export default tseslint.config(
  {
    ignores: [
      '**/node_modules/',
      '**/dist/',
      '.yarn/',
      '**/.astro/',
      '**/.next/',
      // Sortie de build Vercel (packages/*/.vercel/) : non versionnée, son JS
      // généré casse le hook pre-commit après un build local.
      '**/.vercel/',
      '**/next-env.d.ts',
      '**/public/',
      'packages/shorts/out/',
      'packages/book/out/',
      // Worktrees Claude Code (copies du dépôt) : sans cette exclusion, ESLint
      // lint les copies et échoue sur tsconfigRootDir.
      '.claude/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  prettier,
  {
    languageOptions: {
      globals: {
        process: 'readonly',
        console: 'readonly',
      },
    },
  },
  {
    // Script de pré-chauffage (#640) et son test : API web de Node (fetch, URL…),
    // globales du runtime Node, sans les importer une à une.
    files: [
      'scripts/prechauffage-sitemaps.mjs',
      'tests/prechauffage-sitemaps.test.js',
    ],
    languageOptions: {
      globals: {
        URL: 'readonly',
        fetch: 'readonly',
        Headers: 'readonly',
        Response: 'readonly',
        AbortSignal: 'readonly',
        performance: 'readonly',
        setTimeout: 'readonly',
      },
    },
  },
);
