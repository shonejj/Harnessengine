/**
 * Encrypted secret store (AES-256-GCM). The key comes from HE_SECRET_KEY
 * (32 bytes, base64). In development a key is generated once into
 * .data/secret.key. Secret values never leave the server.
 */
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { eq, like } from 'drizzle-orm';
import { db, schema } from '../../db';

let cachedKey: Buffer | undefined;
function key(): Buffer {
  if (cachedKey) return cachedKey;
  const fromEnv = process.env.HE_SECRET_KEY;
  if (fromEnv) return (cachedKey = Buffer.from(fromEnv, 'base64'));
  const file = resolve(process.cwd(), '.data/secret.key');
  if (!existsSync(file)) {
    mkdirSync(resolve(process.cwd(), '.data'), { recursive: true });
    writeFileSync(file, randomBytes(32).toString('base64'), { mode: 0o600 });
  }
  return (cachedKey = Buffer.from(readFileSync(file, 'utf8').trim(), 'base64'));
}

export function encrypt(plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key(), iv);
  const data = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return ['v1', iv.toString('base64'), cipher.getAuthTag().toString('base64'), data.toString('base64')].join(':');
}

export function decrypt(blob: string): string {
  const [, iv, tag, data] = blob.split(':');
  const decipher = createDecipheriv('aes-256-gcm', key(), Buffer.from(iv, 'base64'));
  decipher.setAuthTag(Buffer.from(tag, 'base64'));
  return Buffer.concat([decipher.update(Buffer.from(data, 'base64')), decipher.final()]).toString('utf8');
}

export async function setSecret(k: string, value: string) {
  if (!value) return deleteSecret(k);
  const v = encrypt(value);
  await db
    .insert(schema.secrets)
    .values({ key: k, value: v })
    .onConflictDoUpdate({ target: schema.secrets.key, set: { value: v, updatedAt: new Date() } });
}

export async function deleteSecret(k: string) {
  await db.delete(schema.secrets).where(eq(schema.secrets.key, k));
}

export async function getSecret(k: string): Promise<string | undefined> {
  const row = await db.query.secrets.findFirst({ where: eq(schema.secrets.key, k) });
  return row ? decrypt(row.value) : undefined;
}

/** All secrets under a prefix, keyed by the remainder of the key. */
export async function getSecrets(prefix: string): Promise<Record<string, string>> {
  const rows = await db.select().from(schema.secrets).where(like(schema.secrets.key, `${prefix}%`));
  return Object.fromEntries(rows.map((r) => [r.key.slice(prefix.length), decrypt(r.value)]));
}

/** Safe preview for the UI: which keys are set, with the last 4 characters. */
export async function describeSecrets(prefix: string): Promise<Record<string, { set: true; hint: string; updatedAt: string }>> {
  const rows = await db.select().from(schema.secrets).where(like(schema.secrets.key, `${prefix}%`));
  return Object.fromEntries(
    rows.map((r) => {
      const plain = decrypt(r.value);
      return [r.key.slice(prefix.length), { set: true as const, hint: plain.length > 8 ? `••••${plain.slice(-4)}` : '••••', updatedAt: r.updatedAt.toISOString() }];
    }),
  );
}
