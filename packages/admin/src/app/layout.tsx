/**
 * Layout racine de l'admin (composant serveur) : html/body, métadonnées,
 * script de schéma de couleurs Mantine, feuille Font Awesome (CDN, SRI, comme
 * le site ; icônes de published-link-icons.tsx), puis Providers (session + thème) et
 * AdminLayout (coquille header/sidebar). Toutes les pages, /login comprise,
 * s'affichent dans cette coquille ; la protection d'accès est faite en amont
 * par proxy.ts (redirection vers /login si non connecté).
 */
import type { Metadata } from 'next';
import { ColorSchemeScript } from '@mantine/core';
import '@mantine/core/styles.css';
import { Providers } from './providers';
import { AdminLayout } from '../components/AdminLayout';

export const metadata: Metadata = {
  title: 'Elupedia Admin',
  description: 'Backoffice de modération Elupedia',
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="fr" suppressHydrationWarning>
      <head>
        <ColorSchemeScript />
        {/* Icônes Font Awesome (même version et même SRI que packages/site). */}
        <link
          rel="stylesheet"
          href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.7.2/css/all.min.css"
          integrity="sha512-Evv84Mr4kqVGRNSgIGL/F/aIDqQb7xQ2vcrdIwxfjThSH8CSR7PBEakCr51Ck+w+/U6swU2Im1vVX0SVk9ABhg=="
          crossOrigin="anonymous"
          referrerPolicy="no-referrer"
        />
      </head>
      <body>
        <Providers>
          <AdminLayout>{children}</AdminLayout>
        </Providers>
      </body>
    </html>
  );
}
