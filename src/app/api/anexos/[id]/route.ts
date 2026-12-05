import { getUtilizador } from "@/lib/auth";
import { queryOne } from "@/lib/db";
import { eEscritorio } from "@/lib/perfis";

export const dynamic = "force-dynamic";

/**
 * Devolve uma fotografia ou PDF, só a utilizadores da mesma empresa.
 * O motorista só vê os anexos dos seus serviços ou os que ele próprio enviou (talões).
 */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) return new Response("Não encontrado", { status: 404 });
  const u = await getUtilizador();
  if (!u) return new Response("Sem sessão", { status: 401 });

  const a = await queryOne<{ mime: string; dados: Buffer; motorista_id: string | null; utilizador_id: string | null }>(
    `SELECT a.mime, a.dados, s.motorista_id, a.utilizador_id
       FROM anexos a LEFT JOIN servicos s ON s.id = a.servico_id
      WHERE a.id = $1 AND a.empresa_id = $2`,
    [id, u.empresaId]
  );
  if (!a) return new Response("Não encontrado", { status: 404 });
  const dono = a.utilizador_id === u.id || (a.motorista_id !== null && a.motorista_id === u.motoristaId);
  if (!eEscritorio(u) && !dono) return new Response("Não encontrado", { status: 404 });

  return new Response(new Uint8Array(a.dados), {
    headers: {
      "Content-Type": a.mime,
      "Cache-Control": "private, max-age=86400",
      "Content-Disposition": "inline",
      "X-Content-Type-Options": "nosniff",
      // O visualizador de PDF do Chrome não abre em páginas com "sandbox".
      ...(a.mime === "application/pdf" ? {} : { "Content-Security-Policy": "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox" }),
    },
  });
}
