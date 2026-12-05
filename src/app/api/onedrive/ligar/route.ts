import { randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { getUtilizador } from "@/lib/auth";
import { eGerente } from "@/lib/perfis";
import { urlPublica } from "@/lib/url";
import { onedriveConfigurado, urlAutorizacao } from "@/modules/onedrive/graph";

export const dynamic = "force-dynamic";

/** O gerente inicia a ligação: vai ao login da Microsoft e volta a /api/onedrive/callback. */
export async function GET(req: Request) {
  const u = await getUtilizador();
  const base = urlPublica(req);
  if (!u) return Response.redirect(`${base}/login`, 303);
  if (!eGerente(u)) return new Response("Só o gerente pode ligar o OneDrive.", { status: 403 });
  if (!onedriveConfigurado()) return Response.redirect(`${base}/arquivo/configurar?erro=config`, 303);
  const state = randomBytes(24).toString("base64url");
  (await cookies()).set("rodagem_onedrive_state", state, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/api/onedrive",
    maxAge: 600,
  });
  return Response.redirect(urlAutorizacao(`${base}/api/onedrive/callback`, state), 303);
}
