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
);
