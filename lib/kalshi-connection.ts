// Server-only. The runtime encryption key is separate from the D1 ciphertext.
import { createCipheriv, createDecipheriv, randomBytes, randomUUID } from "node:crypto";
import { ComboError, comboConnection, comboCredentials, parseKalshiCredentials, signedHeaders, type Credentials } from "./kalshi-combo";
import type { ComboConnection } from "./parlay-handoff";

type ConnectionRecord = { revision: string; encrypted: string | null };

export function getKalshiConnection(db: D1Database, userId: string) {
  return db.prepare("SELECT revision, encrypted FROM kalshi_connections WHERE user_id=?").bind(userId).first<ConnectionRecord>();
}

export function connectionChanged() {
  return new ComboError("connection_changed", "Your Kalshi connection changed. Refresh its status and try again.", 409);
}

export async function writeKalshiConnection(db: D1Database, userId: string, previous: string | null, encrypted: string | null) {
  const revision = randomUUID();
  // Keep the new revision on removal so a stale save cannot restore a removed key.
  const statement = previous === null
    ? db.prepare("INSERT OR IGNORE INTO kalshi_connections (user_id,revision,encrypted) VALUES (?,?,?)").bind(userId, revision, encrypted)
    : db.prepare("UPDATE kalshi_connections SET revision=?,encrypted=? WHERE user_id=? AND revision=?").bind(revision, encrypted, userId, previous);
  const result = await statement.run();
  if (result.meta.changes !== 1) throw connectionChanged();
  return { revision, encrypted };
}

function encryptionKey(secrets: Cloudflare.Env) {
  const value = secrets.KALSHI_CONNECTION_ENCRYPTION_KEY;
  return value && /^[a-f0-9]{64}$/i.test(value) ? Buffer.from(value, "hex") : null;
}

const unavailable = () => new ComboError("personal_storage_unavailable", "Personal Kalshi connections are temporarily unavailable. Try again shortly.", 503);
const additionalData = (userId: string) => Buffer.from("fourth-and-ten:kalshi-connection:v1:" + userId);

export function kalshiConnectionStatus(record: ConnectionRecord | null, secrets: Cloudflare.Env): ComboConnection {
  const canSave = !!encryptionKey(secrets);
  const revision = record?.revision ?? null;
  if (record?.encrypted) {
    return { canSave, revision, personalSaved: true, source: "personal", configured: canSave,
      code: canSave ? "configured" : "personal_storage_unavailable",
      message: canSave ? "Your personal Kalshi key is saved." : unavailable().message };
  }
  const group = comboConnection(secrets);
  return { canSave, revision, personalSaved: false, source: group.configured ? "group" : null,
    configured: group.configured, code: group.code,
    message: group.configured ? "The organizer’s connection is available for the group ticket." : "Connect your Kalshi account to prepare the group parlay." };
}

export function encryptKalshiConnection(userId: string, keyId: string, privateKey: string, secrets: Cloudflare.Env) {
  const key = encryptionKey(secrets);
  if (!key) throw unavailable();
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(additionalData(userId));
  const encrypted = Buffer.concat([cipher.update(JSON.stringify([keyId, privateKey]), "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString("base64");
}

export function activeKalshiCredentials(userId: string, record: ConnectionRecord | null, secrets: Cloudflare.Env) {
  if (!record?.encrypted) return comboCredentials(secrets);
  const key = encryptionKey(secrets);
  if (!key) throw unavailable();
  try {
    const encrypted = Buffer.from(record.encrypted, "base64");
    const decipher = createDecipheriv("aes-256-gcm", key, encrypted.subarray(0, 12));
    decipher.setAAD(additionalData(userId));
    decipher.setAuthTag(encrypted.subarray(12, 28));
    const clear = Buffer.concat([decipher.update(encrypted.subarray(28)), decipher.final()]);
    const [keyId, privateKey] = JSON.parse(clear.toString("utf8"));
    return parseKalshiCredentials(keyId, privateKey);
  } catch {
    throw new ComboError("personal_key_unavailable", "Your saved Kalshi key could not be opened. Replace it in My Kalshi account.", 503);
  }
}

export async function verifyKalshiCredentials(credentials: Credentials) {
  const path = "/trade-api/v2/portfolio/balance";
  let response: Response;
  try {
    response = await fetch(`https://external-api.kalshi.com${path}`, {
      headers: signedHeaders(credentials, "GET", path), redirect: "manual", signal: AbortSignal.timeout(8000),
    });
  } catch {
    throw new ComboError("key_check_unavailable", "Kalshi could not verify this key right now. Try again shortly.");
  }
  // Only the HTTP status is needed. Never read or retain portfolio data.
  if (response.body) await response.body.cancel().catch(() => {});
  if (response.status === 200) return;
  if (response.status === 401 || response.status === 403) {
    throw new ComboError("key_rejected", "Kalshi rejected this key. Check the ID, private key, and read::portfolio_balance permission.", 422);
  }
  if (response.status === 429) throw new ComboError("rate_limited", "Kalshi is limiting key checks. Wait a moment before trying again.", 429);
  throw new ComboError("key_check_unavailable", "Kalshi could not verify this key right now. Try again shortly.");
}
