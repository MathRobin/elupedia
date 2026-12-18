// `schema` pointe sur l'agrégateur `schema/index.ts` (qui ré-exporte toutes les
// tables), et non sur le glob `schema/*.ts` : drizzle-kit charge chaque fichier
// du glob, et les tests `*.test.ts` qui importent vitest cassent le chargement
// (CJS, « Vitest cannot be imported in a CommonJS module », #546).
// Tout nouveau fichier de table doit être ré-exporté par `schema/index.ts`.
import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  schema: './packages/shared/src/schema/index.ts',
  out: './drizzle',
  dialect: 'postgresql',
  dbCredentials: {
    url: process.env.DATABASE_URL!,
  },
});
