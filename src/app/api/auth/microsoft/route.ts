import { type NextRequest, NextResponse } from "next/server";
import { saveSsoFlow } from "@/server/auth";
import { authorizeUrl, entraConfig, newState, pkcePair } from "@/server/entra";
import { appUrl } from "@/lib/messages";

/** Starts "Sign in with Microsoft": remembers state, nonce and the PKCE verifier, then sends the person to Microsoft. */
export async function GET(req: NextRequest) {
  const cfg = entraConfig();
  if (!cfg) return NextResponse.redirect(new URL("/login?sso=unavailable", appUrl()));
  const nextParam = req.nextUrl.searchParams.get("next") ?? "";
  const next = nextParam.startsWith("/dashboard") ? nextParam : "/dashboard";
  const { state, nonce } = newState();
  const { verifier, challenge } = await pkcePair();
  await saveSsoFlow({ state, nonce, verifier, next });
  const hint = req.nextUrl.searchParams.get("email") ?? undefined;
  return NextResponse.redirect(
    authorizeUrl(cfg, { redirectUri: `${appUrl()}/api/auth/microsoft/callback`, state, nonce, challenge, loginHint: hint }),
  );
}
