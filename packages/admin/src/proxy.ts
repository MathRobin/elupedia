/**
 * Garde d'accès de l'admin (fichier `proxy.ts`, convention Next.js 16) : redirige
 * vers `/login` toute requête sans session Auth.js, sauf `/login` et
 * `/api/auth/*`. Ne vérifie pas les rôles : c'est le fait de chaque action
 * serveur et de `RequireRole` (voir docs/KNOWN-ISSUES.md). Le matcher exclut
 * `_next/static`, `_next/image` et `favicon.ico`. La redirection n'emporte pas
 * l'URL demandée (pas de `callbackUrl`).
 *
 * Appelé par Next.js à chaque requête. `auth` vient de lib/auth.ts.
 */
import { auth } from '@/lib/auth';
import { NextResponse } from 'next/server';

export default auth((req) => {
  const { pathname } = req.nextUrl;

  const isPublicRoute =
    pathname === '/login' || pathname.startsWith('/api/auth');

  if (!req.auth && !isPublicRoute) {
    const loginUrl = new URL('/login', req.url);
    return NextResponse.redirect(loginUrl);
  }

  return NextResponse.next();
});

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};
