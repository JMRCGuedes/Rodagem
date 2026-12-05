import { timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { getUtilizador } from "@/lib/auth";
import { eGerente } from "@/lib/perfis";
import { urlPublica } from "@/lib/url";
import { concluirLigacao, ErroOneDrive } from "@/modules/onedrive/graph";

export const dynamic = "force-dynamic";

function igual(a: string, b: string) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** Regresso do login Microsoft: valida o state, troca o código por tokens e guarda a ligação. */
export async function GET(req: Request) {
  const base = urlPublica(req);
  const destino = (q: string) => Response.redirect(`${base}/arquivo/configurar?${q}`, 303);
  const u = await getUtilizador();
  if (!u) return Response.redirect(`${base}/login`, 303);
  if (!eGerente(u)) return new Response("Só o gerente pode ligar o OneDrive.", { status: 403 });

  const url = new URL(req.url);
  const jar = await cookies();
  const esperado = jar.get("rodagem_onedrive_state")?.value;
  jar.delete({ name: "rodagem_onedrive_state", path: "/api/onedrive" });
  const state = url.searchParams.get("state") ?? "";
  if (!esperado || !igual(state, esperado)) return destino("erro=state");
  if (url.searchParams.get("error")) return destino(url.searchParams.get("error") === "access_denied" ? "erro=recusado" : "erro=microsoft");
  const code = url.searchParams.get("code");
  if (!code) return destino("erro=microsoft");

  try {
    await concluirLigacao(u.empresaId, u.id, code, `${base}/api/onedrive/callback`);
  } catch (e) {
    console.error("[onedrive] falha a ligar:", e instanceof Error ? e.message : e);
    return destino(e instanceof ErroOneDrive ? "erro=microsoft" : "erro=interno");
  }
  return destino("ligado=1");
}
