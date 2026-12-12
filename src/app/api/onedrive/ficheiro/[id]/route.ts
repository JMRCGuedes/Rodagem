import { getUtilizador } from "@/lib/auth";
import { podeVerArquivo } from "@/lib/perfis";
import { ErroOneDrive, itemPartilhado, obterLigacao, urlDescarga } from "@/modules/onedrive/graph";

export const dynamic = "force-dynamic";

/** Tipos que o browser mostra com segurança dentro da página; o resto é descarregado. */
const VER = /^(application\/pdf|image\/(png|jpe?g|gif|webp|heic)|text\/plain)$/i;

/**
 * Entrega um ficheiro da pasta partilhada, passando pelo Rodagem: o utilizador não precisa
 * da conta Microsoft e só chega a ficheiros dentro da pasta escolhida pelo gerente.
 */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const u = await getUtilizador();
  if (!u) return new Response("Sem sessão", { status: 401 });
  if (!podeVerArquivo(u)) return new Response("Não encontrado", { status: 404 });
  const l = await obterLigacao(u.empresaId);
  if (!l) return new Response("O OneDrive não está ligado.", { status: 404 });

  try {
    const item = await itemPartilhado(u.empresaId, id, l);
    if (item.pasta) return new Response("É uma pasta.", { status: 400 });
    const { url } = await urlDescarga(u.empresaId, item.id);
    if (!url) return new Response("Ficheiro indisponível.", { status: 404 });
    const r = await fetch(url, { cache: "no-store" });
    if (!r.ok || !r.body) return new Response("O OneDrive não entregou o ficheiro.", { status: 502 });

    const mime = item.mime ?? r.headers.get("content-type") ?? "application/octet-stream";
    const descarregar = new URL(req.url).searchParams.has("descarregar") || !VER.test(mime);
    const nomeAscii = item.nome.normalize("NFD").replace(/[^\x20-\x7e]/g, "").replace(/["\\]/g, "") || "ficheiro";
    const headers = new Headers({
      "Content-Type": VER.test(mime) ? mime : "application/octet-stream",
      "Content-Disposition": `${descarregar ? "attachment" : "inline"}; filename="${nomeAscii}"; filename*=UTF-8''${encodeURIComponent(item.nome)}`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    });
    // O visualizador de PDF do Chrome não abre em páginas com "sandbox"; nos restantes tipos fica.
    if (!/pdf/i.test(mime)) headers.set("Content-Security-Policy", "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox");
    const tamanho = r.headers.get("content-length");
    if (tamanho) headers.set("Content-Length", tamanho);
    return new Response(r.body, { headers });
  } catch (e) {
    if (e instanceof ErroOneDrive) return new Response(e.message, { status: e.estado === 401 ? 502 : e.estado });
    throw e;
  }
}
