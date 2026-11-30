// Microsoft ID token checks, with a locally generated signing key standing in
// for Microsoft's published keys.
import { beforeAll, describe, expect, it } from "vitest";
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT, type JWTVerifyGetKey } from "jose";
import { authorizeUrl, EntraError, exchangeCode, pkcePair, verifyIdToken } from "@/server/entra";

const CLIENT = "11111111-2222-3333-4444-555555555555";
const TENANT = "72f988bf-86f1-41af-91ab-2d7cd011db47";
const OID = "00000000-0000-0000-0000-0000000000aa";
const NONCE = "nonce-123";

let keys: JWTVerifyGetKey;
let sign: (claims: Record<string, unknown>, opts?: { exp?: string; key?: CryptoKey }) => Promise<string>;
let otherKey: CryptoKey;

beforeAll(async () => {
  const { publicKey, privateKey } = await generateKeyPair("RS256");
  otherKey = (await generateKeyPair("RS256")).privateKey;
  keys = createLocalJWKSet({ keys: [{ ...(await exportJWK(publicKey)), kid: "k1", alg: "RS256" }] });
  sign = (claims, opts = {}) =>
    new SignJWT({ tid: TENANT, oid: OID, nonce: NONCE, name: "Lina Haddad", email: "lina@clinic.com", ...claims })
      .setProtectedHeader({ alg: "RS256", kid: "k1" })
      .setIssuer((claims.iss as string) ?? `https://login.microsoftonline.com/${(claims.tid as string) ?? TENANT}/v2.0`)
      .setAudience((claims.aud as string) ?? CLIENT)
      .setIssuedAt()
      .setExpirationTime(opts.exp ?? "1h")
      .sign(opts.key ?? privateKey);
});

const verify = (token: string) => verifyIdToken(token, { clientId: CLIENT, nonce: NONCE, keys });
const code = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    return e instanceof EntraError ? e.code : "other";
  }
  return "ok";
};

describe("verifyIdToken", () => {
  it("returns the tenant, object id, email and name", async () => {
    expect(await verify(await sign({}))).toEqual({ tenantId: TENANT, objectId: OID, email: "lina@clinic.com", name: "Lina Haddad" });
  });

  it("falls back to preferred_username for the email", async () => {
    const claims = await verify(await sign({ email: undefined, preferred_username: "lina@clinic.onmicrosoft.com" }));
    expect(claims.email).toBe("lina@clinic.onmicrosoft.com");
  });

  it("has no email when neither claim holds one", async () => {
    expect((await verify(await sign({ email: undefined, preferred_username: "LINA" }))).email).toBeNull();
  });

  it("rejects a token for another app", async () => {
    expect(await code(verify(await sign({ aud: "someone-else" })))).toBe("invalid_token");
  });

  it("rejects a token signed with an unknown key", async () => {
    expect(await code(verify(await sign({}, { key: otherKey })))).toBe("invalid_token");
  });

  it("rejects an expired token", async () => {
    expect(await code(verify(await sign({}, { exp: "-10m" })))).toBe("invalid_token");
  });

  it("rejects an issuer that doesn't match the tenant inside the token", async () => {
    expect(await code(verify(await sign({ iss: "https://login.microsoftonline.com/00000000-0000-0000-0000-000000000001/v2.0" })))).toBe("wrong_issuer");
  });

  it("rejects a token without the nonce we sent", async () => {
    expect(await code(verify(await sign({ nonce: "replayed" })))).toBe("nonce_mismatch");
  });

  it("rejects personal Microsoft accounts", async () => {
    expect(await code(verify(await sign({ tid: "9188040d-6c67-4c5b-b112-36a304b66dad" })))).toBe("personal_account");
  });
});

describe("authorization request", () => {
  it("sends PKCE, state and nonce to the organizations endpoint", async () => {
    const { verifier, challenge } = await pkcePair();
    expect(verifier).toMatch(/^[\w-]{43,128}$/);
    const url = new URL(authorizeUrl({ clientId: CLIENT, clientSecret: "s" }, { redirectUri: "https://app/cb", state: "st", nonce: "nn", challenge }));
    expect(url.origin + url.pathname).toBe("https://login.microsoftonline.com/organizations/oauth2/v2.0/authorize");
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      client_id: CLIENT,
      response_type: "code",
      code_challenge: challenge,
      code_challenge_method: "S256",
      state: "st",
      nonce: "nn",
    });
    expect(url.searchParams.has("client_secret")).toBe(false);
  });

  it("exchanges the code with the verifier and surfaces Microsoft's error", async () => {
    let sent: URLSearchParams | undefined;
    const ok = (async (_: unknown, init?: RequestInit) => {
      sent = init?.body as URLSearchParams;
      return Response.json({ id_token: "tok" });
    }) as typeof fetch;
    expect(await exchangeCode({ clientId: CLIENT, clientSecret: "s" }, { code: "c", verifier: "v", redirectUri: "https://app/cb" }, ok)).toBe("tok");
    expect(sent?.get("code_verifier")).toBe("v");

    const bad = (async () => Response.json({ error: "invalid_grant" }, { status: 400 })) as typeof fetch;
    expect(await code(exchangeCode({ clientId: CLIENT, clientSecret: "s" }, { code: "c", verifier: "v", redirectUri: "x" }, bad))).toBe("token_exchange");
  });
});
