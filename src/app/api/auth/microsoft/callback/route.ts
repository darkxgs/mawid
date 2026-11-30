import { type NextRequest, NextResponse } from "next/server";
import { getDb } from "@/db";
import { createSession, homeFor, takeSsoFlow } from "@/server/auth";
import { EntraError, entraConfig, exchangeCode, verifyIdToken } from "@/server/entra";
import { resolveEntraLogin } from "@/server/team";
import { can, PAGE_PERMISSION } from "@/lib/permissions";
import { appUrl } from "@/lib/messages";

const fail = (reason: string) => NextResponse.redirect(new URL(`/login?sso=${reason}`, appUrl()));

/** Microsoft sends the person back here with a one-time code. */
export async function GET(req: NextRequest) {
  const cfg = entraConfig();
  if (!cfg) return fail("unavailable");
  const q = req.nextUrl.searchParams;
  const flow = await takeSsoFlow();

  // The person cancelled, or their organisation blocked the app.
  if (q.get("error")) return fail(q.get("error") === "access_denied" ? "cancelled" : "failed");
  // State must match what we set before leaving, or this is not the sign-in we started.
  if (!flow || !q.get("code") || q.get("state") !== flow.state) return fail("expired");

  try {
    const idToken = await exchangeCode(cfg, { code: q.get("code")!, verifier: flow.verifier, redirectUri: `${appUrl()}/api/auth/microsoft/callback` });
    const claims = await verifyIdToken(idToken, { clientId: cfg.clientId, nonce: flow.nonce });
    const outcome = await resolveEntraLogin(await getDb(), claims);
    if (!outcome.ok) return fail(outcome.reason);
    await createSession({ userId: outcome.userId, businessId: outcome.businessId });
    const target = PAGE_PERMISSION[flow.next] && can(outcome.role, PAGE_PERMISSION[flow.next]) ? flow.next : homeFor(outcome.role);
    return NextResponse.redirect(new URL(target, appUrl()));
  } catch (e) {
    if (e instanceof EntraError) {
      console.warn("[sso] Microsoft sign-in failed:", e.message);
      return fail(e.code === "personal_account" ? "personal_account" : "failed");
    }
    throw e;
  }
}
