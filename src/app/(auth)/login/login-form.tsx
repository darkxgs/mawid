"use client";

import { useSearchParams } from "next/navigation";
import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import { Button, buttonClass, Field, Input, Spinner } from "@/components/ui";
import { demoLogin, login } from "../actions";

const SSO_ERRORS: Record<string, string> = {
  not_invited: "Your Microsoft account isn't on this clinic's team yet. Ask the clinic owner to invite you with this email.",
  no_email: "Your Microsoft account didn't share an email address, so we couldn't match it to an invite.",
  personal_account: "Use your work or school Microsoft account. Personal accounts (Outlook, Hotmail) can't sign in here.",
  cancelled: "Microsoft sign-in was cancelled.",
  expired: "That sign-in link expired. Try again.",
  unavailable: "Microsoft sign-in isn't set up on this server.",
  failed: "Microsoft sign-in didn't work. Try again, or ask your clinic owner.",
};

export function LoginForm({ microsoft }: { microsoft: boolean }) {
  const params = useSearchParams();
  const next = params.get("next") ?? "";
  const ssoError = SSO_ERRORS[params.get("sso") ?? ""];
  const [state, action, pending] = useActionState(login, null);
  return (
    <div className="mt-8">
      <form action={demoLogin}>
        <input type="hidden" name="next" value={next} />
        <DemoButton />
      </form>
      <p className="mt-3 text-[13px] leading-relaxed text-muted">
        Opens Noor Dental Clinic, a sample clinic with months of bookings already in it. Anything you change there is visible to other visitors.
      </p>

      {ssoError ? (
        <p role="alert" className="mt-6 rounded-control bg-rose-soft px-3 py-2.5 text-[14px] text-rose">
          {ssoError}
        </p>
      ) : null}

      {microsoft ? (
        <>
          <a href={`/api/auth/microsoft${next ? `?next=${encodeURIComponent(next)}` : ""}`} className={buttonClass("outline", "lg", "mt-6 w-full")}>
            <MicrosoftMark />
            Sign in with Microsoft
          </a>
          <p className="mt-3 text-[13px] leading-relaxed text-muted">For clinic staff your owner has invited. Use your work account.</p>
        </>
      ) : null}

      <div className="my-8 flex items-center gap-3 text-[13px] text-faint">
        <span className="h-px flex-1 bg-mist" />
        or with your account
        <span className="h-px flex-1 bg-mist" />
      </div>

      <form action={action} className="grid gap-4">
        <input type="hidden" name="next" value={next} />
        <Field label="Email" htmlFor="email">
          <Input id="email" name="email" type="email" autoComplete="email" defaultValue={state?.values?.email} required />
        </Field>
        <Field label="Password" htmlFor="password">
          <Input id="password" name="password" type="password" autoComplete="current-password" required />
        </Field>
        {state?.error ? (
          <p role="alert" className="rounded-control bg-rose-soft px-3 py-2.5 text-[14px] text-rose">
            {state.error}
          </p>
        ) : null}
        <Button type="submit" variant="dark" size="lg" disabled={pending}>
          {pending ? <Spinner /> : null}
          Sign in
        </Button>
      </form>
    </div>
  );
}

function DemoButton() {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" size="lg" className="w-full" disabled={pending}>
      {pending ? <Spinner /> : null}
      Open the demo clinic
    </Button>
  );
}

function MicrosoftMark() {
  return (
    <svg viewBox="0 0 21 21" className="size-4" aria-hidden>
      <rect x="1" y="1" width="9" height="9" fill="#f25022" />
      <rect x="11" y="1" width="9" height="9" fill="#7fba00" />
      <rect x="1" y="11" width="9" height="9" fill="#00a4ef" />
      <rect x="11" y="11" width="9" height="9" fill="#ffb900" />
    </svg>
  );
}
