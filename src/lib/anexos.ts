import "server-only";
import type { PoolClient } from "pg";

export const TIPOS_IMAGEM = ["image/jpeg", "image/png", "image/webp"];
export const TIPOS_DOCUMENTO = [...TIPOS_IMAGEM, "application/pdf"];

/** Lê um ficheiro de um FormData e valida tipo e tamanho. Devolve null se não houver ficheiro. */
export async function lerFicheiro(
  fd: FormData,
  campo: string,
  opcoes: { tipos: string[]; maxBytes: number }
): Promise<{ erro: string } | { mime: string; dados: Buffer } | null> {
  const f = fd.get(campo);
  if (!f || typeof f === "string" || f.size === 0) return null;
  if (!opcoes.tipos.includes(f.type)) return { erro: "Tipo de ficheiro não suportado (usa foto JPEG/PNG ou PDF)." };
  if (f.size > opcoes.maxBytes) return { erro: `O ficheiro é demasiado grande (máximo ${Math.round(opcoes.maxBytes / 1_000_000)} MB).` };
  return { mime: f.type, dados: Buffer.from(await f.arrayBuffer()) };
}

export async function guardarAnexo(
  c: PoolClient,
  a: { empresaId: string; tipo: "guia" | "avaria" | "recibo" | "outro"; mime: string; dados: Buffer; utilizadorId: string; servicoId?: string | null }
): Promise<string> {
  const r = await c.query<{ id: string }>(
    `INSERT INTO anexos (empresa_id, servico_id, tipo, mime, tamanho, dados, utilizador_id)
     VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
    [a.empresaId, a.servicoId ?? null, a.tipo, a.mime, a.dados.length, a.dados, a.utilizadorId]
  );
  return r.rows[0]!.id;
}
