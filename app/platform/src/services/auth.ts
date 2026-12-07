import type { Db, Queryable } from '../db.js';
import { loadMemberships, type Actor } from '../authz.js';
import { hashPassword, HttpError, newToken, sha256, verifyPassword } from '../security.js';
import { audit } from './audit.js';

const SESSION_HOURS = 12;
const MAX_FAILED = 5;
const LOCK_MINUTES = 15;

export async function signIn(db: Db, email: string, password: string): Promise<{ sessionToken: string; actor: Actor }> {
  const normalized = String(email ?? '').trim().toLowerCase();
  const { rows } = await db.query<{ id: string; password_hash: string; failed_logins: number; locked_until: string | null }>(
    `SELECT id, password_hash, failed_logins, locked_until FROM users WHERE email = $1`,
    [normalized],
  );
  const user = rows[0];
  const generic = new HttpError(401, 'The email or password is not correct.', 'invalid_credentials');
  if (!user) {
    // Same work as a real check, so the answer time does not reveal which emails have an account.
    await verifyPassword(String(password ?? ''), await dummyHash());
    throw generic;
  }
  if (!(await checkPassword(db, user, password))) throw generic;
  const sessionToken = await createSession(db, user.id);
  const actor = (await actorFromSession(db, sessionToken))!;
  return { sessionToken, actor };
}

let dummy: Promise<string> | undefined;
const dummyHash = () => (dummy ??= hashPassword(newToken()));

/**
 * Checks a user's password with the shared lockout: 5 wrong passwords lock the account for 15 minutes.
 * Used by sign-in and by accepting an invitation with an existing account (security review 2026-12-07),
 * so the invitation form cannot be used to guess a password without limit.
 */
export async function checkPassword(q: Queryable, user: { id: string; password_hash: string; failed_logins: number; locked_until: string | null }, password: unknown): Promise<boolean> {
  if (user.locked_until && new Date(user.locked_until) > new Date()) {
    throw new HttpError(429, 'Too many failed attempts. Try again in 15 minutes.', 'locked');
  }
  if (!(await verifyPassword(String(password ?? ''), user.password_hash))) {
    const failed = user.failed_logins + 1;
    await q.query(
      `UPDATE users SET failed_logins = CASE WHEN $2::int >= ${MAX_FAILED} THEN 0 ELSE $2::int END,
              locked_until = CASE WHEN $2::int >= ${MAX_FAILED} THEN now() + interval '${LOCK_MINUTES} minutes' ELSE NULL END
        WHERE id = $1`,
      [user.id, failed],
    );
    return false;
  }
  await q.query(`UPDATE users SET failed_logins = 0, locked_until = NULL WHERE id = $1`, [user.id]);
  return true;
}

export async function createSession(q: Queryable, userId: string): Promise<string> {
  const token = newToken();
  await q.query(
    `INSERT INTO sessions (id_hash, user_id, csrf_token, expires_at) VALUES ($1, $2, $3, now() + interval '${SESSION_HOURS} hours')`,
    [sha256(token), userId, newToken()],
  );
  return token;
}

export async function signOut(db: Db, sessionToken: string | undefined): Promise<void> {
  if (sessionToken) await db.query('DELETE FROM sessions WHERE id_hash = $1', [sha256(sessionToken)]);
}

/** Loads the signed-in user fresh on every request, so a revocation takes effect at once. */
export async function actorFromSession(q: Queryable, sessionToken: string | undefined): Promise<Actor | null> {
  if (!sessionToken) return null;
  const { rows } = await q.query<{ user_id: string; csrf_token: string; full_name: string; email: string; platform_permissions: string[] }>(
    `SELECT s.user_id, s.csrf_token, u.full_name, u.email, u.platform_permissions
       FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.id_hash = $1 AND s.expires_at > now()`,
    [sha256(sessionToken)],
  );
  const row = rows[0];
  if (!row) return null;
  return {
    userId: row.user_id,
    fullName: row.full_name,
    email: row.email,
    platformPermissions: row.platform_permissions,
    memberships: await loadMemberships(q, row.user_id),
    csrfToken: row.csrf_token,
  };
}

export async function recordSignIn(q: Queryable, actor: Actor): Promise<void> {
  await audit(q, { actor, entityType: 'user', entityId: actor.userId, action: 'signed_in' });
}
