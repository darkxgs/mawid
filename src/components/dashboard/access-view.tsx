"use client";

import { useActionState, useState, useTransition } from "react";
import type { ActionResult } from "@/app/dashboard/actions";
import { invite, removeAccess, saveTenant, setRole, withdrawInvite } from "@/app/dashboard/access/actions";
import { Badge, Button, Field, Input, Select, Spinner } from "@/components/ui";
import { ROLE_HINT, ROLE_LABEL } from "@/lib/permissions";
import { PageHeader } from "./common";

type Person = { id: string; name: string; email: string; role: "reception" | "doctor" };
type Pending = { id: string; email: string; role: "reception" | "doctor"; createdAt: string };

export function AccessView({
  tenantId,
  microsoftReady,
  signInUrl,
  owner,
  people,
  pending,
}: {
  tenantId: string | null;
  microsoftReady: boolean;
  signInUrl: string;
  owner: { name: string; email: string } | null;
  people: Person[];
  pending: Pending[];
}) {
  return (
    <div className="px-4 py-6 sm:px-8 sm:py-8">
      <PageHeader
        title="Access"
        description="Who can open this dashboard and what each person can do. Staff sign in with their work Microsoft account; the owner keeps their email and password."
      />
      <div className="mt-6 grid max-w-3xl gap-6">
        <MicrosoftPanel tenantId={tenantId} ready={microsoftReady} />
        <InvitePanel disabled={!tenantId} signInUrl={signInUrl} />
        <TeamPanel owner={owner} people={people} pending={pending} />
      </div>
    </div>
  );
}

function Notice({ state }: { state: ActionResult | null }) {
  if (!state) return null;
  return state.ok ? (
    state.message ? <p className="text-[13.5px] text-sea-deep">{state.message}</p> : null
  ) : (
    <p role="alert" className="rounded-control bg-rose-soft px-3 py-2 text-[13.5px] text-rose">
      {state.error}
    </p>
  );
}

function MicrosoftPanel({ tenantId, ready }: { tenantId: string | null; ready: boolean }) {
  const [state, action, pending] = useActionState<ActionResult | null, FormData>(saveTenant, null);
  const field = state && !state.ok ? state.fields?.tenantId : undefined;
  return (
    <section className="rounded-panel border border-mist bg-card p-5 sm:p-6" aria-labelledby="ms-title">
      <div className="flex flex-wrap items-center gap-2">
        <h2 id="ms-title" className="text-[15px] font-medium">
          Sign in with Microsoft
        </h2>
        <Badge tone={tenantId ? "confirmed" : "neutral"}>{tenantId ? "On" : "Off"}</Badge>
      </div>
      <p className="mt-1 text-[13.5px] leading-relaxed text-muted">
        Paste your organisation&apos;s Directory (tenant) ID from the Microsoft Entra admin center, under Overview. Only accounts in that directory
        can sign in, and only if you invited their email below.
      </p>
      {!ready ? (
        <p className="mt-3 rounded-control bg-saffron-soft px-3 py-2 text-[13px] text-ink">
          This server has no Microsoft app keys yet (MICROSOFT_CLIENT_ID and MICROSOFT_CLIENT_SECRET), so the sign-in button stays hidden until they are set.
        </p>
      ) : null}
      <form action={action} className="mt-4 grid gap-3">
        <Field label="Directory (tenant) ID" htmlFor="tenantId" error={field}>
          <Input id="tenantId" name="tenantId" defaultValue={tenantId ?? ""} placeholder="00000000-0000-0000-0000-000000000000" dir="ltr" className="font-mono text-[13.5px]" aria-invalid={!!field} />
        </Field>
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" variant="dark" disabled={pending}>
            {pending ? <Spinner /> : null}
            Save
          </Button>
          <span className="text-[13px] text-muted">Leave it empty and save to turn Microsoft sign-in off.</span>
        </div>
        <Notice state={state && state.ok ? state : null} />
      </form>
    </section>
  );
}

function InvitePanel({ disabled, signInUrl }: { disabled: boolean; signInUrl: string }) {
  const [state, action, pending] = useActionState<ActionResult | null, FormData>(invite, null);
  const [role, setRoleValue] = useState<"reception" | "doctor">("reception");
  return (
    <section className="rounded-panel border border-mist bg-card p-5 sm:p-6" aria-labelledby="invite-title">
      <h2 id="invite-title" className="text-[15px] font-medium">
        Invite a team member
      </h2>
      <p className="mt-1 text-[13.5px] leading-relaxed text-muted">
        {disabled
          ? "Turn on Microsoft sign-in first. Invited people use it to get in."
          : `They sign in at ${signInUrl} with "Sign in with Microsoft", using the same email.`}
      </p>
      <form action={action} className="mt-4 grid gap-3 sm:grid-cols-[minmax(0,1fr)_180px_auto] sm:items-end">
        <Field label="Work email" htmlFor="inv-email">
          <Input id="inv-email" name="email" type="email" autoComplete="off" dir="ltr" disabled={disabled} required />
        </Field>
        <Field label="Role" htmlFor="inv-role">
          <Select id="inv-role" name="role" value={role} onChange={(e) => setRoleValue(e.target.value as "reception" | "doctor")} disabled={disabled}>
            <option value="reception">{ROLE_LABEL.reception}</option>
            <option value="doctor">{ROLE_LABEL.doctor}</option>
          </Select>
        </Field>
        <Button type="submit" disabled={disabled || pending}>
          {pending ? <Spinner /> : null}
          Invite
        </Button>
      </form>
      <p className="mt-2 text-[13px] text-muted">{ROLE_HINT[role]}</p>
      <div className="mt-3">
        <Notice state={state} />
      </div>
    </section>
  );
}

function TeamPanel({ owner, people, pending }: { owner: { name: string; email: string } | null; people: Person[]; pending: Pending[] }) {
  const [busy, start] = useTransition();
  const [result, setResult] = useState<ActionResult | null>(null);
  const act = (fn: () => Promise<ActionResult>) => start(async () => setResult(await fn()));
  return (
    <section className="rounded-panel border border-mist bg-card p-5 sm:p-6" aria-labelledby="team-title">
      <div className="flex items-center gap-2">
        <h2 id="team-title" className="text-[15px] font-medium">
          People with access
        </h2>
        {busy ? <Spinner /> : null}
      </div>
      <ul className="mt-4 divide-y divide-mist">
        {owner ? (
          <li className="flex flex-wrap items-center gap-3 py-3">
            <div className="min-w-0 flex-1">
              <p className="truncate text-[14px] font-medium">{owner.name}</p>
              <p className="truncate text-[13px] text-muted">{owner.email}</p>
            </div>
            <Badge>{ROLE_LABEL.owner}</Badge>
          </li>
        ) : null}
        {people.map((p) => (
          <li key={p.id} className="flex flex-wrap items-center gap-3 py-3">
            <div className="min-w-0 flex-1">
              <p className="truncate text-[14px] font-medium">{p.name}</p>
              <p className="truncate text-[13px] text-muted">{p.email}</p>
            </div>
            <Select aria-label={`Role for ${p.name}`} value={p.role} className="h-9 w-40" disabled={busy} onChange={(e) => act(() => setRole(p.id, e.target.value))}>
              <option value="reception">{ROLE_LABEL.reception}</option>
              <option value="doctor">{ROLE_LABEL.doctor}</option>
            </Select>
            <Button variant="ghost" size="sm" disabled={busy} onClick={() => act(() => removeAccess(p.id))}>
              Remove
            </Button>
          </li>
        ))}
        {pending.map((i) => (
          <li key={i.id} className="flex flex-wrap items-center gap-3 py-3">
            <div className="min-w-0 flex-1">
              <p className="truncate text-[14px]">{i.email}</p>
              <p className="text-[13px] text-muted">Invited as {ROLE_LABEL[i.role].toLowerCase()}, hasn&apos;t signed in yet</p>
            </div>
            <Badge tone="held">Invited</Badge>
            <Button variant="ghost" size="sm" disabled={busy} onClick={() => act(() => withdrawInvite(i.id))}>
              Withdraw
            </Button>
          </li>
        ))}
      </ul>
      {!people.length && !pending.length ? <p className="mt-1 text-[13.5px] text-muted">Only you, for now.</p> : null}
      {result && !result.ok ? (
        <p role="alert" className="mt-3 rounded-control bg-rose-soft px-3 py-2 text-[13.5px] text-rose">
          {result.error}
        </p>
      ) : null}
    </section>
  );
}
