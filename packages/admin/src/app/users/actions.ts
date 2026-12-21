'use server';

/**
 * Actions serveur de /users : comptes de l'admin (table `users`). Écritures :
 * `updateUserRole` modifie `users.role`, `deleteUser` supprime la ligne,
 * `inviteUser` insère un compte (email + rôle) sans mot de passe : celui-ci
 * est posé ensuite avec `yarn --cwd packages/admin set-password <email>`.
 * Rôles acceptés : admin et moderator. Réservé au rôle admin
 * (`requireAdmin`, vérifié à chaque appel) ; chaque écriture revalide /users.
 * Piège : le résultat d'une action serveur est sérialisé jusqu'au navigateur.
 * `listUsers` ne sélectionne donc que id, email, role et createdAt, jamais
 * `password_hash` (ni les autres colonnes de `users`) : un `select()` sans
 * colonnes enverrait les hachages bcrypt de tous les comptes au client.
 */
import { eq } from 'drizzle-orm';
import { createDb, users } from '@elupedia/shared';
import { auth } from '@/lib/auth';
import { revalidatePath } from 'next/cache';

const db = createDb();

async function requireAdmin() {
  const session = await auth();
  const role = (session?.user as { role?: string } | undefined)?.role;
  if (role !== 'admin') throw new Error('Forbidden');
}

export async function listUsers() {
  await requireAdmin();
  return db
    .select({
      id: users.id,
      email: users.email,
      role: users.role,
      createdAt: users.createdAt,
    })
    .from(users);
}

export async function updateUserRole(userId: string, role: string) {
  await requireAdmin();
  if (role !== 'admin' && role !== 'moderator') {
    throw new Error('Invalid role');
  }
  await db.update(users).set({ role }).where(eq(users.id, userId));
  revalidatePath('/users');
}

export async function deleteUser(userId: string) {
  await requireAdmin();
  await db.delete(users).where(eq(users.id, userId));
  revalidatePath('/users');
}

export async function inviteUser(email: string, role: string) {
  await requireAdmin();
  if (role !== 'admin' && role !== 'moderator') {
    throw new Error('Invalid role');
  }
  // Email normalisé comme à la connexion (lib/auth.ts) et dans
  // scripts/set-password.mjs : une majuscule stockée ici ferait un compte
  // qu'aucune des deux ne retrouve de la même façon.
  await db.insert(users).values({ email: email.trim().toLowerCase(), role });
  revalidatePath('/users');
}
