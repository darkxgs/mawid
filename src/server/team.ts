import "server-only";
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import type { DB } from "@/db";
import { auditLog, businesses, identities, invites, members, users, type MemberRole } from "@/db/schema";
import type { Role } from "@/lib/permissions";
import { newId } from "@/lib/id";

export type Actor = { userId: string | null; name: string };

/** The role a signed-in user has in a business, or null if they have none. */
export async function roleIn(db: DB, businessId: string, userId: string): Promise<Role | null> {
  const [biz] = await db.select({ ownerId: businesses.ownerId }).from(businesses).where(eq(businesses.id, businessId)).limit(1);
  if (!biz) return null;
  if (biz.ownerId === userId) return "owner";
  const [m] = await db
    .select({ role: members.role })
    .from(members)
    .where(and(eq(members.businessId, businessId), eq(members.userId, userId)))
    .limit(1);
  return m?.role ?? null;
}

export async function userName(db: DB, userId: string) {
  const [u] = await db.select({ name: users.name }).from(users).where(eq(users.id, userId)).limit(1);
  return u?.name ?? "Unknown";
}

/* ----------------------------- audit ------------------------------ */

export async function audit(db: DB, businessId: string, actor: Actor, entry: { action: string; targetId?: string | null; summary: string }) {
  await db.insert(auditLog).values({
    id: newId("aud"),
    businessId,
    actorId: actor.userId,
    actorName: actor.name,
    action: entry.action,
    targetId: entry.targetId ?? null,
    summary: entry.summary,
  });
}

export async function listAudit(db: DB, businessId: string, limit = 200) {
  return db.select().from(auditLog).where(eq(auditLog.businessId, businessId)).orderBy(desc(auditLog.createdAt), desc(auditLog.id)).limit(limit);
}

/* --------------------------- team access -------------------------- */

export class AccessError extends Error {
  constructor(public code: "invalid_email" | "already_member" | "already_invited" | "not_found" | "is_owner") {
    super(code);
  }
}

const normalEmail = (e: string) => e.trim().toLowerCase();
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function listTeamAccess(db: DB, businessId: string) {
  const [owner] = await db
    .select({ id: users.id, name: users.name, email: users.email })
    .from(businesses)
    .innerJoin(users, eq(users.id, businesses.ownerId))
    .where(eq(businesses.id, businessId))
    .limit(1);
  const people = await db
    .select({ id: users.id, name: users.name, email: users.email, role: members.role, since: members.createdAt })
    .from(members)
    .innerJoin(users, eq(users.id, members.userId))
    .where(eq(members.businessId, businessId))
    .orderBy(members.createdAt);
  const pending = await db
    .select()
    .from(invites)
    .where(and(eq(invites.businessId, businessId), isNull(invites.acceptedAt)))
    .orderBy(invites.createdAt);
  return { owner, people, pending };
}

export async function inviteMember(db: DB, businessId: string, actor: Actor, input: { email: string; role: MemberRole }) {
  const email = normalEmail(input.email);
  if (!EMAIL.test(email)) throw new AccessError("invalid_email");
  const [existing] = await db
    .select({ id: users.id })
    .from(users)
    .leftJoin(members, and(eq(members.userId, users.id), eq(members.businessId, businessId)))
    .leftJoin(businesses, and(eq(businesses.id, businessId), eq(businesses.ownerId, users.id)))
    .where(and(eq(sql`lower(${users.email})`, email), sql`(${members.userId} IS NOT NULL OR ${businesses.id} IS NOT NULL)`))
    .limit(1);
  if (existing) throw new AccessError("already_member");
  const [open] = await db
    .select({ id: invites.id })
    .from(invites)
    .where(and(eq(invites.businessId, businessId), eq(sql`lower(${invites.email})`, email), isNull(invites.acceptedAt)))
    .limit(1);
  if (open) throw new AccessError("already_invited");
  const id = newId("inv");
  await db.insert(invites).values({ id, businessId, email, role: input.role, invitedBy: actor.userId });
  await audit(db, businessId, actor, { action: "access.invite", targetId: id, summary: `Invited ${email} as ${input.role}` });
  return id;
}

export async function revokeInvite(db: DB, businessId: string, actor: Actor, inviteId: string) {
  const [row] = await db
    .delete(invites)
    .where(and(eq(invites.id, inviteId), eq(invites.businessId, businessId), isNull(invites.acceptedAt)))
    .returning();
  if (!row) throw new AccessError("not_found");
  await audit(db, businessId, actor, { action: "access.revoke", targetId: inviteId, summary: `Withdrew the invite for ${row.email}` });
}

export async function changeRole(db: DB, businessId: string, actor: Actor, userId: string, role: MemberRole) {
  const [row] = await db
    .update(members)
    .set({ role })
    .where(and(eq(members.businessId, businessId), eq(members.userId, userId)))
    .returning();
  if (!row) throw new AccessError((await roleIn(db, businessId, userId)) === "owner" ? "is_owner" : "not_found");
  await audit(db, businessId, actor, { action: "access.role", targetId: userId, summary: `Changed ${await userName(db, userId)} to ${role}` });
}

export async function removeMember(db: DB, businessId: string, actor: Actor, userId: string) {
  const name = await userName(db, userId);
  const [row] = await db.delete(members).where(and(eq(members.businessId, businessId), eq(members.userId, userId))).returning();
  if (!row) throw new AccessError((await roleIn(db, businessId, userId)) === "owner" ? "is_owner" : "not_found");
  await audit(db, businessId, actor, { action: "access.remove", targetId: userId, summary: `Removed ${name}'s access` });
}

const TENANT_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// Personal Microsoft accounts (outlook.com, hotmail.com) all share this tenant.
export const CONSUMER_TENANT = "9188040d-6c67-4c5b-b112-36a304b66dad";

export function isTenantId(v: string) {
  return TENANT_ID.test(v) && v.toLowerCase() !== CONSUMER_TENANT;
}

export async function setEntraTenant(db: DB, businessId: string, actor: Actor, tenantId: string | null) {
  const value = tenantId ? tenantId.toLowerCase() : null;
  await db.update(businesses).set({ entraTenantId: value }).where(eq(businesses.id, businessId));
  await audit(db, businessId, actor, {
    action: "access.sso",
    summary: value ? `Turned on Microsoft sign-in for directory ${value}` : "Turned off Microsoft sign-in",
  });
}

/* ------------------------ Microsoft sign-in ----------------------- */

export type EntraClaims = { tenantId: string; objectId: string; email: string | null; name: string };

export type EntraOutcome =
  | { ok: true; userId: string; businessId: string; role: Role; firstSignIn: boolean }
  | { ok: false; reason: "no_email" | "not_invited" };

/**
 * Turns a verified Microsoft identity into a session.
 *
 * Only businesses that trust the person's tenant are considered, so an account
 * from another organisation (or a personal Microsoft account) with the same
 * email address can never take over an invite. Returning users are matched by
 * their immutable tenant + object id, not by email.
 */
export async function resolveEntraLogin(db: DB, claims: EntraClaims): Promise<EntraOutcome> {
  const tenant = claims.tenantId.toLowerCase();
  const subject = `${tenant}:${claims.objectId.toLowerCase()}`;

  const [known] = await db
    .select({ userId: identities.userId })
    .from(identities)
    .where(and(eq(identities.provider, "entra"), eq(identities.subject, subject)))
    .limit(1);

  if (known) {
    const access = await db
      .select({ businessId: businesses.id, ownerId: businesses.ownerId, role: members.role })
      .from(businesses)
      .leftJoin(members, and(eq(members.businessId, businesses.id), eq(members.userId, known.userId)))
      .where(
        and(eq(businesses.entraTenantId, tenant), sql`(${businesses.ownerId} = ${known.userId} OR ${members.userId} IS NOT NULL)`),
      )
      .limit(1);
    const hit = access[0];
    if (hit) {
      return { ok: true, userId: known.userId, businessId: hit.businessId, role: hit.ownerId === known.userId ? "owner" : hit.role!, firstSignIn: false };
    }
  }

  if (!claims.email) return { ok: false, reason: "no_email" };
  const email = normalEmail(claims.email);

  const [invite] = await db
    .select({ id: invites.id, businessId: invites.businessId, role: invites.role })
    .from(invites)
    .innerJoin(businesses, eq(businesses.id, invites.businessId))
    .where(and(eq(sql`lower(${invites.email})`, email), isNull(invites.acceptedAt), eq(businesses.entraTenantId, tenant)))
    .orderBy(invites.createdAt)
    .limit(1);
  if (!invite) return { ok: false, reason: "not_invited" };

  const userId = await db.transaction(async (tx) => {
    let id = known?.userId;
    if (!id) {
      const [byEmail] = await tx.select({ id: users.id }).from(users).where(eq(sql`lower(${users.email})`, email)).limit(1);
      id = byEmail?.id ?? newId("usr");
      if (!byEmail) await tx.insert(users).values({ id, email, name: claims.name || email, passwordHash: null });
      await tx.insert(identities).values({ provider: "entra", subject, userId: id }).onConflictDoNothing();
    }
    await tx.insert(members).values({ businessId: invite.businessId, userId: id, role: invite.role }).onConflictDoNothing();
    await tx.update(invites).set({ acceptedAt: new Date() }).where(eq(invites.id, invite.id));
    return id;
  });
  await audit(db, invite.businessId, { userId, name: claims.name || email }, {
    action: "access.join",
    targetId: userId,
    summary: `${claims.name || email} signed in with Microsoft for the first time and joined as ${invite.role}`,
  });
  return { ok: true, userId, businessId: invite.businessId, role: invite.role, firstSignIn: true };
}
