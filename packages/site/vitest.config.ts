/**
 * Configuration Vitest du site. `getViteConfig` d'Astro fournit la transformation
 * des `.astro` pour les tests de composants (API Container, `CampaignAccountCard`).
 */
import { getViteConfig } from 'astro/config';

export default getViteConfig({
  test: {
    include: ['src/**/*.test.ts'],
  },
});
