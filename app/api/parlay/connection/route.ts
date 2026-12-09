import { env } from "cloudflare:workers";
import { getChatGPTUser } from "@/app/chatgpt-auth";
import { database } from "@/lib/group";
import { ComboError, parseKalshiCredentials } from "@/lib/kalshi-combo";
import { connectionChanged, encryptKalshiConnection, getKalshiConnection, kalshiConnectionStatus, verifyKalshiCredentials, writeKalshiConnection } from "@/lib/kalshi-connection";

const headers = { "Cache-Control": "no-store" };
const invalid = () => new ComboError("invalid_request", "Send a valid Kalshi connection request.", 400);

async function account() {
  const user = await getChatGPTUser();
  if (!user) throw new ComboError("sign_in_required", "Sign in with ChatGPT to manage your Kalshi connection.", 401);
  return { userId: user.userId, db: database() };
}

function errorResponse(error: unknown) {
  const problem = error instanceof ComboError ? error : new ComboError("unavailable", "The Kalshi connection could not be accessed. Try again shortly.");
  return Response.json({ error: problem.message, code: problem.code }, { status: problem.status, headers });
}

async function parseChange(request: Request) {
  if (request.headers.get("origin") !== new URL(request.url).origin || request.headers.get("sec-fetch-site") === "cross-site") {
    throw new ComboError("invalid_origin", "Manage your Kalshi connection from the group website.", 403);
  }
  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json" || !request.body) throw invalid();
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let bytes = 0;
  let text = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    bytes += value.byteLength;
    if (bytes > 16_384) {
      await reader.cancel();
      throw new ComboError("invalid_request", "The Kalshi key submission is too large.", 413);
    }
    text += decoder.decode(value, { stream: true });
  }
  let data: Record<string, unknown>;
  try { data = JSON.parse(text + decoder.decode()); }
  catch { throw invalid(); }
  if (!data || typeof data !== "object" || Array.isArray(data)) throw invalid();
  const { revision } = data;
  if (revision !== null && (typeof revision !== "string" || !/^[a-f0-9-]{36}$/.test(revision))) throw invalid();
  return { data, revision };
}

export async function GET() {
  try {
    const { userId, db } = await account();
    return Response.json(kalshiConnectionStatus(await getKalshiConnection(db, userId), env), { headers });
  } catch (error) { return errorResponse(error); }
}

export async function PUT(request: Request) {
  try {
    const { userId, db } = await account();
    const { data, revision } = await parseChange(request);
    if (Object.keys(data).length !== 3 || typeof data.keyId !== "string" || typeof data.privateKey !== "string") throw invalid();
    const keyId = data.keyId.trim();
    const privateKey = data.privateKey.trim().replaceAll("\\n", "\n");
    const record = await getKalshiConnection(db, userId);
    if (revision !== (record?.revision ?? null)) throw connectionChanged();
    let credentials;
    try { credentials = parseKalshiCredentials(keyId, privateKey); }
    catch { throw new ComboError("invalid_key", "Enter a valid Kalshi key ID and an unencrypted RSA or Ed25519 private key in PEM format.", 400); }
    const encrypted = encryptKalshiConnection(userId, keyId, privateKey, env);
    await verifyKalshiCredentials(credentials);
    const saved = await writeKalshiConnection(db, userId, revision, encrypted);
    return Response.json(kalshiConnectionStatus(saved, env), { headers });
  } catch (error) { return errorResponse(error); }
}

export async function DELETE(request: Request) {
  try {
    const { userId, db } = await account();
    const { data, revision } = await parseChange(request);
    if (Object.keys(data).length !== 1) throw invalid();
    const record = await getKalshiConnection(db, userId);
    if (revision !== (record?.revision ?? null)) throw connectionChanged();
    const removed = record?.encrypted ? await writeKalshiConnection(db, userId, revision, null) : record;
    return Response.json(kalshiConnectionStatus(removed, env), { headers });
  } catch (error) { return errorResponse(error); }
}
