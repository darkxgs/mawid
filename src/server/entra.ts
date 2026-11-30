import "server-only";
import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from "jose";
import type { EntraClaims } from "./team";

// Sign in with Microsoft Entra ID (work and school accounts) using the
// OpenID Connect authorization code flow with PKCE.
//
// The app is registered once as a multi-tenant app ("organizations"). Each
// clinic then says which Entra tenant it trusts (Access page), and
// resolveEntraLogin only lets people from that tenant in.

const AUTHORITY = "https://login.microsoftonline.com/organizations/oauth2/v2.0";
const JWKS_URL = "https://login.microsoftonline.com/common/discovery/v2.0/keys";

export type EntraConfig = { clientId: string; clientSecret: string };

export function entraConfig(): EntraConfig | null {
  const clientId = process.env.MICROSOFT_CLIENT_ID;
  const clientSecret = process.env.MICROSOFT_CLIENT_SECRET;
  return clientId && clientSecret ? { clientId, clientSecret } : null;
}

const b64url = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64url");
const random = (n = 32) => b64url(crypto.getRandomValues(new Uint8Array(n)));

export async function pkcePair() {
  const verifier = random(48);
  const challenge = b64url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));
  return { verifier, challenge };
}

export function newState() {
  return { state: random(), nonce: random() };
}

export function authorizeUrl(cfg: EntraConfig, p: { redirectUri: string; state: string; nonce: string; challenge: string; loginHint?: string }) {
  const url = new URL(`${AUTHORITY}/authorize`);
  url.search = new URLSearchParams({
    client_id: cfg.clientId,
    response_type: "code",
    response_mode: "query",
    redirect_uri: p.redirectUri,
    scope: "openid profile email",
    state: p.state,
    nonce: p.nonce,
    code_challenge: p.challenge,
    code_challenge_method: "S256",
    prompt: "select_account",
    ...(p.loginHint ? { login_hint: p.loginHint } : {}),
  }).toString();
  return url.toString();
}

export async function exchangeCode(
  cfg: EntraConfig,
  p: { code: string; verifier: string; redirectUri: string },
  fetchImpl: typeof fetch = fetch,
): Promise<string> {
  const res = await fetchImpl(`${AUTHORITY}/token`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: cfg.clientId,
      client_secret: cfg.clientSecret,
      grant_type: "authorization_code",
      code: p.code,
      redirect_uri: p.redirectUri,
      code_verifier: p.verifier,
      scope: "openid profile email",
    }),
  });
  const body = (await res.json().catch(() => ({}))) as { id_token?: string; error?: string };
  if (!res.ok || !body.id_token) throw new EntraError("token_exchange", body.error);
  return body.id_token;
}

export class EntraError extends Error {
  constructor(
    public code: "token_exchange" | "invalid_token" | "wrong_issuer" | "nonce_mismatch" | "personal_account",
    detail?: string,
  ) {
    super(detail ? `${code}: ${detail}` : code);
  }
}

let remoteKeys: JWTVerifyGetKey | undefined;
const microsoftKeys = () => (remoteKeys ??= createRemoteJWKSet(new URL(JWKS_URL)));

const CONSUMER_TENANT = "9188040d-6c67-4c5b-b112-36a304b66dad";

/**
 * Verifies an ID token from Microsoft and returns who signed in.
 * Checks the signature against Microsoft's published keys, the audience (our
 * client id), expiry, the nonce we sent, and that the issuer is exactly the
 * tenant named inside the token, as Microsoft's multi-tenant guidance requires.
 */
export async function verifyIdToken(
  idToken: string,
  opts: { clientId: string; nonce: string; keys?: JWTVerifyGetKey; now?: Date },
): Promise<EntraClaims> {
  let payload;
  try {
    ({ payload } = await jwtVerify(idToken, opts.keys ?? microsoftKeys(), {
      audience: opts.clientId,
      algorithms: ["RS256"],
      clockTolerance: 60,
      currentDate: opts.now,
    }));
  } catch (e) {
    throw new EntraError("invalid_token", e instanceof Error ? e.message : undefined);
  }
  const tid = typeof payload.tid === "string" ? payload.tid.toLowerCase() : "";
  const oid = typeof payload.oid === "string" ? payload.oid.toLowerCase() : "";
  if (!tid || !oid || payload.iss !== `https://login.microsoftonline.com/${tid}/v2.0`) throw new EntraError("wrong_issuer");
  if (payload.nonce !== opts.nonce) throw new EntraError("nonce_mismatch");
  if (tid === CONSUMER_TENANT) throw new EntraError("personal_account");

  const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
  const email = str(payload.email) ?? (str(payload.preferred_username)?.includes("@") ? str(payload.preferred_username) : null);
  return { tenantId: tid, objectId: oid, email, name: str(payload.name) ?? email ?? "Microsoft user" };
}
