"use server";

import { revalidatePath } from "next/cache";
import { requireGerente } from "@/lib/auth";
import { query } from "@/lib/db";
import type { EstadoAcao } from "@/lib/form";
import { caminhoDe, ErroOneDrive, esquecerToken, obterItem, obterLigacao } from "./graph";

/** O gerente escolhe a pasta do OneDrive que o escritório passa a ver no Arquivo. */
export async function escolherPasta(id: string, _prev: EstadoAcao, _fd: FormData): Promise<EstadoAcao> {
  const u = await requireGerente();
  if (!/^[A-Za-z0-9!_.-]{1,200}$/.test(id)) return { erro: "Pasta inválida." };
  if (!(await obterLigacao(u.empresaId))) return { erro: "Liga primeiro o OneDrive." };
  try {
    const p = await obterItem(u.empresaId, id);
    if (!p.pasta) return { erro: "Escolhe uma pasta, não um ficheiro." };
    await query("UPDATE onedrive_ligacoes SET pasta_id=$2, pasta_nome=$3, pasta_caminho=$4, atualizado_em=now() WHERE empresa_id=$1", [
      u.empresaId,
      p.id,
      p.raiz ? "OneDrive (tudo)" : p.nome,
      caminhoDe(p),
    ]);
  } catch (e) {
    if (e instanceof ErroOneDrive) return { erro: e.message };
    throw e;
  }
  revalidatePath("/arquivo", "layout");
  return { ok: "Pasta partilhada com o escritório." };
}

/** Remove a ligação: o Rodagem apaga o acesso guardado (o gerente pode também retirá-lo na conta Microsoft). */
export async function desligarOneDrive(_prev: EstadoAcao, _fd: FormData): Promise<EstadoAcao> {
  const u = await requireGerente();
  await query("DELETE FROM onedrive_ligacoes WHERE empresa_id=$1", [u.empresaId]);
  esquecerToken(u.empresaId);
  revalidatePath("/arquivo", "layout");
  return { ok: "OneDrive desligado." };
}
