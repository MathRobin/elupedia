/**
 * Configuration Auth.js (NextAuth v5) de l'admin : fournisseur `credentials`
 * (email normalisé — minuscules, espaces retirés — + mot de passe comparé au
 * `users.password_hash` bcrypt ; la comparaison a lieu même si le compte est
 * absent ou sans hash, contre un hash factice, pour que la durée de la réponse
 * ne révèle pas les comptes existants), session
 * JWT, page de connexion /login. Le callback `jwt` relit le compte dans
 * `users` (par `token.sub`, l'id) à chaque lecture de session, donc à chaque
 * requête passant par proxy.ts ou `auth()` : le rôle est rafraîchi dans le
 * jeton puis recopié dans `session.user.role` (une rétrogradation prend effet
 * immédiatement), et la session est terminée (callback qui renvoie `null`)
 * si le compte a été supprimé, s'il n'a plus de mot de passe ou si son
 * `password_hash` a changé depuis la connexion (jeton `pwv`, empreinte SHA-256
 * du hash bcrypt posée à la connexion). Un jeton émis avant l'ajout de `pwv`
 * est refusé : une reconnexion est demandée une fois. Si la lecture de la base
 * échoue dans `jwt`, @auth/core (lib/actions/session.js, bloc catch, version
 * 0.41.3) journalise l'erreur et efface le cookie de session : c'est fail-closed
 * (aucune session accordée sans vérification), mais une panne de base déconnecte
 * tous les admins. L'erreur ne remonte pas jusqu'à `auth()`. Un 500 sur /login
 * causé par cette lecture n'est pas vérifié à l'exécution. Exporte handlers
 * (route /api/auth), auth (proxy.ts et actions serveur), signIn, signOut.
 * L'adaptateur Drizzle ne sert qu'aux tables users/accounts/
 * verification_tokens ; aucun fournisseur OAuth n'est configuré.
 */
import { createHash } from 'node:crypto';
import NextAuth from 'next-auth';
import Credentials from 'next-auth/providers/credentials';
import { compare, hash } from 'bcryptjs';
import { eq, sql } from 'drizzle-orm';
import { DrizzleAdapter } from '@auth/drizzle-adapter';
import {
  createDb,
  users,
  accounts,
  verificationTokens,
} from '@elupedia/shared';

const db = createDb();

// Coût bcrypt de `scripts/set-password.mjs` : le hash factice doit coûter
// autant qu'un vrai hash de compte, sinon la différence de durée subsiste.
const BCRYPT_COST = 12;

// Hash factice calculé au chargement du module (~250 ms à ce coût) : la
// promesse est créée ici, sans `hashSync` qui bloquerait le démarrage, puis
// attendue par `authorize`. Ainsi la première requête sur un email inconnu ne
// paie pas le calcul. Aucun hash n'est écrit en dur dans le dépôt. Le rejet
// est absorbé ici pour éviter un rejet non traité au chargement ; `authorize`
// attend la même promesse et reçoit alors l'erreur.
const dummyHash: Promise<string> = hash('mot-de-passe-factice', BCRYPT_COST);
dummyHash.catch(() => {});

// Empreinte du hash bcrypt stocké dans le jeton : le hash change à chaque
// redéfinition du mot de passe (sel aléatoire), ce qui invalide les jetons
// déjà émis sans écrire le hash lui-même dans le cookie.
function passwordFingerprint(passwordHash: string): string {
  return createHash('sha256').update(passwordHash).digest('hex');
}

export const { handlers, signIn, signOut, auth } = NextAuth({
  adapter: DrizzleAdapter(db, {
    usersTable: users,
    accountsTable: accounts,
    verificationTokensTable: verificationTokens,
  }),
  session: { strategy: 'jwt' },
  providers: [
    Credentials({
      credentials: {
        email: { label: 'Email', type: 'email' },
        password: { label: 'Mot de passe', type: 'password' },
      },
      async authorize(credentials) {
        const email = credentials?.email;
        const password = credentials?.password;
        if (typeof email !== 'string' || typeof password !== 'string')
          return null;

        // Comparaison insensible à la casse et aux espaces, comme
        // `scripts/set-password.mjs` : sans cela, un email saisi « Nom@… » ou
        // complété par le navigateur avec une majuscule ne trouve aucune
        // ligne et la page affiche « mot de passe incorrect ».
        const normalizedEmail = email.trim().toLowerCase();
        const rows = await db
          .select()
          .from(users)
          .where(sql`lower(${users.email}) = ${normalizedEmail}`)
          .limit(1);
        const user = rows.at(0);

        // Une comparaison bcrypt est toujours faite, contre un hash factice
        // si le compte n'existe pas ou n'a pas de mot de passe : sans cela,
        // la durée de la réponse révélerait quels emails ont un compte
        // (CWE-208). Le refus final ne dépend pas du hash factice.
        const valid = await compare(
          password,
          user?.passwordHash || (await dummyHash),
        );
        if (!user?.passwordHash || !valid) return null;

        return { id: user.id, email: user.email, name: user.name };
      },
    }),
  ],
  callbacks: {
    async jwt({ token, user }) {
      // `user` n'existe qu'à la connexion (celui d'`authorize`) ; ensuite seul
      // `token.sub`, l'id du compte posé par Auth.js, identifie la ligne. Par
      // id et non par email : un compte supprimé puis recréé avec le même
      // email reçoit un nouvel id et ne reprend pas un ancien jeton.
      const userId = user?.id ?? token.sub;
      if (!userId) return null;

      const rows = await db
        .select({ role: users.role, passwordHash: users.passwordHash })
        .from(users)
        .where(eq(users.id, userId))
        .limit(1);
      // Compte supprimé ou sans mot de passe : retourner `null` termine la
      // session et efface le cookie.
      if (rows.length === 0 || !rows[0].passwordHash) return null;

      const fingerprint = passwordFingerprint(rows[0].passwordHash);
      if (user) {
        token.pwv = fingerprint;
      } else if (token.pwv !== fingerprint) {
        // Mot de passe redéfini depuis la connexion (ou jeton sans `pwv`).
        return null;
      }

      token.role = rows[0].role;
      return token;
    },
    async session({ session, token }) {
      if (token.role) {
        (session as { user: { role?: string } }).user.role =
          token.role as string;
      }
      return session;
    },
  },
  pages: {
    signIn: '/login',
  },
});
