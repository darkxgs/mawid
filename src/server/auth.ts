import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { SignJWT, jwtVerify } from "jose";
import { getDb } from "@/db";
import { getBusinessById } from "./catalog";
import { roleIn, userName, type Actor } from "./team";
import { can, PAGE_PERMISSION, type Permission, type Role } from "@/lib/permissions";

const COOKIE = "mawid_session";
const MAX_AGE = 60 * 60 * 24 * 14;

function secret() {
  const s = process.env.AUTH_SECRET;
  if (!s && process.env.VERCEL_ENV === "production") {
    // Still works, but tell whoever reads the logs.
    console.warn("[auth] AUTH_SECRET is not set; using a fallback derived from the deployment.");
  }
  return new TextEncoder().encode(s ?? `mawid-dev-secret-${process.env.VERCEL_PROJECT_PRODUCTION_URL ?? "local"}`);
}

export type Session = { userId: string; businessId: string };

export async function createSession(s: Session) {
  const token = await new SignJWT({ bid: s.businessId })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(s.userId)
    .setIssuedAt()
    .setExpirationTime(`${MAX_AGE}s`)
    .sign(secret());
  (await cookies()).set(COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: MAX_AGE,
  });
}

export async function destroySession() {
  (await cookies()).delete(COOKIE);
}

export async function readSession(): Promise<Session | null> {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, secret(), { algorithms: ["HS256"] });
    if (!payload.sub || typeof payload.bid !== "string") return null;
    return { userId: payload.sub, businessId: payload.bid };
  } catch {
    return null;
  }
}

/**
 * For dashboard pages and actions: the signed-in person's business and role,
 * or /login. The role is read from the database on every request, so removing
 * someone or changing their role takes effect immediately.
 * With a permission, a page the role can't open sends them to the first one it can.
 */
export async function requireBusiness(permission?: Permission) {
  const session = await readSession();
  if (!session) redirect("/login");
  const db = await getDb();
  const [business, role] = await Promise.all([getBusinessById(db, session.businessId), roleIn(db, session.businessId, session.userId)]);
  if (!business || !role) redirect("/login");
  if (permission && !can(role, permission)) redirect(homeFor(role));
  const actor = async (): Promise<Actor> => ({ userId: session.userId, name: await userName(db, session.userId) });
  return { db, business, session, role, actor };
}

/** For server actions: like requireBusiness, but a missing permission is an error to show, not a redirect. */
export async function requireAccess(permission: Permission) {
  const ctx = await requireBusiness();
  return { ...ctx, allowed: can(ctx.role, permission) };
}

/** For route handlers: the business and role, or null. */
export async function sessionAccess(permission: Permission) {
  const session = await readSession();
  if (!session) return null;
  const db = await getDb();
  const [business, role] = await Promise.all([getBusinessById(db, session.businessId), roleIn(db, session.businessId, session.userId)]);
  if (!business || !role || !can(role, permission)) return null;
  return { db, business, session, role };
}

export function homeFor(role: Role) {
  const first = Object.entries(PAGE_PERMISSION).find(([, p]) => can(role, p));
  return first?.[0] ?? "/login";
}

/* ---------- short-lived state for the Microsoft sign-in round trip ---------- */

const FLOW_COOKIE = "mawid_sso";
const FLOW_PATH = "/api/auth/microsoft";

export type SsoFlow = { state: string; nonce: string; verifier: string; next: string };

export async function saveSsoFlow(flow: SsoFlow) {
  const token = await new SignJWT(flow).setProtectedHeader({ alg: "HS256" }).setIssuedAt().setExpirationTime("10m").sign(secret());
  (await cookies()).set(FLOW_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: FLOW_PATH,
    maxAge: 600,
  });
}

/** Reads and clears the flow cookie, so each sign-in attempt can be completed only once. */
export async function takeSsoFlow(): Promise<SsoFlow | null> {
  const jar = await cookies();
  const token = jar.get(FLOW_COOKIE)?.value;
  jar.delete({ name: FLOW_COOKIE, path: FLOW_PATH });
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, secret(), { algorithms: ["HS256"] });
    const { state, nonce, verifier, next } = payload as Record<string, unknown>;
    if (typeof state !== "string" || typeof nonce !== "string" || typeof verifier !== "string" || typeof next !== "string") return null;
    return { state, nonce, verifier, next };
  } catch {
    return null;
  }
}

export const SESSION_COOKIE = COOKIE;
