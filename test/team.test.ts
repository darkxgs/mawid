// Invites, roles and Microsoft sign-in against a real Postgres engine (PGlite).
import { beforeAll, describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { btree_gist } from "@electric-sql/pglite/contrib/btree_gist";
import { drizzle } from "drizzle-orm/pglite";
import * as schema from "@/db/schema";
import { runMigrations } from "@/db/migrate";
import type { DB } from "@/db";
import {
  AccessError,
  changeRole,
  inviteMember,
  isTenantId,
  listAudit,
  listTeamAccess,
  removeMember,
  resolveEntraLogin,
  revokeInvite,
  roleIn,
  setEntraTenant,
  type EntraClaims,
} from "@/server/team";

const TENANT = "72f988bf-86f1-41af-91ab-2d7cd011db47";
const OTHER_TENANT = "0b0b0b0b-1111-2222-3333-444444444444";
const OWNER = { userId: "u1", name: "Owner" };
let db: DB;

const claims = (over: Partial<EntraClaims> = {}): EntraClaims => ({
  tenantId: TENANT,
  objectId: "oid-lina",
  email: "Lina@Clinic.com",
  name: "Lina Haddad",
  ...over,
});
const errorCode = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    return e instanceof AccessError ? e.code : "other";
  }
  return "ok";
};

beforeAll(async () => {
  const client = await PGlite.create({ extensions: { btree_gist } });
  await runMigrations({ kind: "pglite", client }, { seed: false });
  db = drizzle(client, { schema }) as unknown as DB;
  await db.insert(schema.users).values({ id: "u1", email: "owner@clinic.com", name: "Owner", passwordHash: "x" });
  await db.insert(schema.businesses).values({ id: "b1", ownerId: "u1", slug: "t", name: "Test Clinic", timezone: "Asia/Dubai" });
  await db.insert(schema.users).values({ id: "u9", email: "boss@other.com", name: "Other Owner", passwordHash: "x" });
  await db.insert(schema.businesses).values({ id: "b2", ownerId: "u9", slug: "o", name: "Other Clinic", timezone: "Asia/Dubai" });
});

describe("tenant ids", () => {
  it("accepts a directory id and refuses personal accounts' tenant", () => {
    expect(isTenantId(TENANT)).toBe(true);
    expect(isTenantId("not-a-guid")).toBe(false);
    expect(isTenantId("9188040d-6c67-4c5b-b112-36a304b66dad")).toBe(false);
  });
});

describe("Microsoft sign-in and team access", () => {
  it("refuses everyone while the clinic hasn't turned Microsoft sign-in on", async () => {
    await inviteMember(db, "b1", OWNER, { email: "lina@clinic.com", role: "reception" });
    expect(await resolveEntraLogin(db, claims())).toEqual({ ok: false, reason: "not_invited" });
  });

  it("refuses a duplicate invite and a bad email", async () => {
    expect(await errorCode(inviteMember(db, "b1", OWNER, { email: " LINA@clinic.com ", role: "doctor" }))).toBe("already_invited");
    expect(await errorCode(inviteMember(db, "b1", OWNER, { email: "nope", role: "doctor" }))).toBe("invalid_email");
    expect(await errorCode(inviteMember(db, "b1", OWNER, { email: "owner@clinic.com", role: "doctor" }))).toBe("already_member");
  });

  it("refuses the right email from another organisation's directory", async () => {
    await setEntraTenant(db, "b1", OWNER, TENANT);
    expect(await resolveEntraLogin(db, claims({ tenantId: OTHER_TENANT }))).toEqual({ ok: false, reason: "not_invited" });
  });

  it("needs an email the first time", async () => {
    expect(await resolveEntraLogin(db, claims({ email: null }))).toEqual({ ok: false, reason: "no_email" });
  });

  it("turns an invite into a member on first sign-in", async () => {
    const first = await resolveEntraLogin(db, claims());
    expect(first).toMatchObject({ ok: true, businessId: "b1", role: "reception", firstSignIn: true });
    if (!first.ok) return;
    expect(await roleIn(db, "b1", first.userId)).toBe("reception");
    expect(await roleIn(db, "b2", first.userId)).toBeNull();

    const team = await listTeamAccess(db, "b1");
    expect(team.people.map((p) => p.email)).toEqual(["lina@clinic.com"]);
    expect(team.pending).toHaveLength(0);
  });

  it("recognises a returning person by tenant and object id, even if their email changed", async () => {
    const again = await resolveEntraLogin(db, claims({ email: "lina.haddad@clinic.com" }));
    expect(again).toMatchObject({ ok: true, role: "reception", firstSignIn: false });
  });

  it("lets the owner change a role, and never the owner's own", async () => {
    const { people } = await listTeamAccess(db, "b1");
    await changeRole(db, "b1", OWNER, people[0].id, "doctor");
    expect(await roleIn(db, "b1", people[0].id)).toBe("doctor");
    expect(await errorCode(changeRole(db, "b1", OWNER, "u1", "doctor"))).toBe("is_owner");
    expect(await errorCode(removeMember(db, "b1", OWNER, "u1"))).toBe("is_owner");
  });

  it("locks a removed person out", async () => {
    const { people } = await listTeamAccess(db, "b1");
    await removeMember(db, "b1", OWNER, people[0].id);
    expect(await roleIn(db, "b1", people[0].id)).toBeNull();
    expect(await resolveEntraLogin(db, claims())).toEqual({ ok: false, reason: "not_invited" });
  });

  it("withdraws an invite so it can't be used", async () => {
    const id = await inviteMember(db, "b1", OWNER, { email: "sam@clinic.com", role: "doctor" });
    await revokeInvite(db, "b1", OWNER, id);
    expect(await errorCode(revokeInvite(db, "b1", OWNER, id))).toBe("not_found");
    expect(await resolveEntraLogin(db, claims({ objectId: "oid-sam", email: "sam@clinic.com" }))).toEqual({ ok: false, reason: "not_invited" });
  });

  it("keeps one clinic's invites and log away from another", async () => {
    await setEntraTenant(db, "b2", { userId: "u9", name: "Other Owner" }, OTHER_TENANT);
    await inviteMember(db, "b2", { userId: "u9", name: "Other Owner" }, { email: "ali@other.com", role: "reception" });
    // Same email, but signing in from the first clinic's directory.
    expect(await resolveEntraLogin(db, claims({ objectId: "oid-x", email: "ali@other.com" }))).toEqual({ ok: false, reason: "not_invited" });
    expect((await listAudit(db, "b1")).some((r) => r.summary.includes("ali@other.com"))).toBe(false);
  });

  it("writes every access change to the activity log, newest first", async () => {
    const actions = (await listAudit(db, "b1")).map((r) => r.action);
    expect(actions).toEqual(["access.revoke", "access.invite", "access.remove", "access.role", "access.join", "access.sso", "access.invite"]);
  });
});
