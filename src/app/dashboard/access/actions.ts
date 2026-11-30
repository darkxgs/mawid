"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import type { ActionResult } from "@/app/dashboard/actions";
import { requireAccess } from "@/server/auth";
import { AccessError, changeRole, inviteMember, isTenantId, removeMember, revokeInvite, setEntraTenant } from "@/server/team";

const DENIED: ActionResult = { ok: false, error: "Only the clinic owner can change who has access." };

const ERRORS: Record<AccessError["code"], string> = {
  invalid_email: "Enter a valid email address.",
  already_member: "That person already has access.",
  already_invited: "That email already has an open invite.",
  not_found: "That person or invite is no longer here.",
  is_owner: "The owner's access can't be changed.",
};

async function owner() {
  const ctx = await requireAccess("access.manage");
  return ctx.allowed ? ctx : null;
}

async function run(fn: () => Promise<unknown>, message?: string): Promise<ActionResult> {
  try {
    await fn();
  } catch (e) {
    if (e instanceof AccessError) return { ok: false, error: ERRORS[e.code] };
    throw e;
  }
  refresh();
  return { ok: true, message };
}

const Role = z.enum(["reception", "doctor"]);

export async function invite(_: ActionResult | null, form: FormData): Promise<ActionResult> {
  const ctx = await owner();
  if (!ctx) return DENIED;
  const role = Role.safeParse(form.get("role"));
  if (!role.success) return { ok: false, error: "Pick a role." };
  const email = String(form.get("email") ?? "");
  return run(async () => inviteMember(ctx.db, ctx.business.id, await ctx.actor(), { email, role: role.data }), `Invited ${email.trim().toLowerCase()}.`);
}

export async function withdrawInvite(inviteId: string): Promise<ActionResult> {
  const ctx = await owner();
  if (!ctx) return DENIED;
  return run(async () => revokeInvite(ctx.db, ctx.business.id, await ctx.actor(), inviteId));
}

export async function setRole(userId: string, role: string): Promise<ActionResult> {
  const ctx = await owner();
  if (!ctx) return DENIED;
  const r = Role.safeParse(role);
  if (!r.success) return { ok: false, error: "Pick a role." };
  return run(async () => changeRole(ctx.db, ctx.business.id, await ctx.actor(), userId, r.data));
}

export async function removeAccess(userId: string): Promise<ActionResult> {
  const ctx = await owner();
  if (!ctx) return DENIED;
  return run(async () => removeMember(ctx.db, ctx.business.id, await ctx.actor(), userId));
}

export async function saveTenant(_: ActionResult | null, form: FormData): Promise<ActionResult> {
  const ctx = await owner();
  if (!ctx) return DENIED;
  const raw = String(form.get("tenantId") ?? "").trim();
  if (raw && !isTenantId(raw)) {
    return { ok: false, error: "Check the highlighted field.", fields: { tenantId: "Paste the Directory (tenant) ID: 36 characters, like 72f988bf-86f1-41af-91ab-2d7cd011db47." } };
  }
  return run(async () => setEntraTenant(ctx.db, ctx.business.id, await ctx.actor(), raw || null), raw ? "Microsoft sign-in is on." : "Microsoft sign-in is off.");
}
