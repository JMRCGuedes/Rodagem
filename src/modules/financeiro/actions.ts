"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { query, queryOne, transaction } from "@/lib/db";
import { requireFinanceiro } from "@/lib/auth";
import { dataOpc, eDuplicado, lerForm, textoOpc, validar, type EstadoAcao } from "@/lib/form";
import { guardarAnexo, lerFicheiro, TIPOS_DOCUMENTO } from "@/lib/anexos";
import { LISTA_CATEGORIAS_CUSTO, LISTA_CATEGORIAS_FIXO } from "./comum";

const UUID = /^[0-9a-f-]{36}$/;
const dinheiro = (msg: string) =>
  z.string({ required_error: msg }).transform((v, ctx) => {
    const n = Number(v.replace(/\s/g, "").replace(",", "."));
    if (!Number.isFinite(n) || n < 0) {
      ctx.addIssue({ code: "custom", message: msg });
      return z.NEVER;
    }
    return Math.round(n * 100) / 100;
  });
const dinheiroOpc = (msg: string) => dinheiro(msg).optional();
const uuidOpc = () => z.string().regex(UUID, "Seleção inválida.").optional();

function revalidarFinanceiro() {
  for (const p of ["/financeiro/custos", "/financeiro/fixos", "/financeiro/rentabilidade", "/financeiro/evolucao"]) revalidatePath(p);
}

async function pertence(empresaId: string, tabela: "veiculos" | "servicos" | "motoristas", id: string | undefined) {
  if (!id) return true;
  return Boolean(await queryOne(`SELECT 1 FROM ${tabela} WHERE empresa_id=$1 AND id=$2`, [empresaId, id]));
}

const schemaCusto = z.object({
  categoria: z.enum(LISTA_CATEGORIAS_CUSTO as [string, ...string[]], { errorMap: () => ({ message: "Escolhe a categoria." }) }),
  veiculo_id: uuidOpc(),
  servico_id: uuidOpc(),
  data: z.string({ required_error: "Indica a data." }).regex(/^\d{4}-\d{2}-\d{2}$/, "Data inválida."),
  valor: dinheiro("Indica o valor sem IVA."),
  iva: dinheiroOpc("IVA inválido."),
  litros: dinheiroOpc("Litros inválidos."),
  km: z.coerce.number().int().min(0).optional(),
  descricao: textoOpc(),
  fornecedor: textoOpc(),
});

/** Registo de um custo pelo escritório, com recibo opcional (foto ou PDF). */
export async function criarCusto(_prev: EstadoAcao, fd: FormData): Promise<EstadoAcao> {
  const u = await requireFinanceiro();
  const v = validar(schemaCusto, lerForm(fd));
  if (!v.ok) return { erro: v.erro };
  const d = v.dados;
  if (!(await pertence(u.empresaId, "veiculos", d.veiculo_id))) return { erro: "Camião não encontrado." };
  if (!(await pertence(u.empresaId, "servicos", d.servico_id))) return { erro: "Serviço não encontrado." };
  const ficheiro = await lerFicheiro(fd, "recibo", { tipos: TIPOS_DOCUMENTO, maxBytes: 5_000_000 });
  if (ficheiro && "erro" in ficheiro) return { erro: ficheiro.erro };

  await transaction(async (c) => {
    const anexoId = ficheiro
      ? await guardarAnexo(c, { empresaId: u.empresaId, tipo: "recibo", mime: ficheiro.mime, dados: ficheiro.dados, utilizadorId: u.id })
      : null;
    await c.query(
      `INSERT INTO custos (empresa_id, veiculo_id, servico_id, data, categoria, descricao, fornecedor, valor, iva, litros, km,
                           origem, conferido, anexo_id, utilizador_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'manual',true,$12,$13)`,
      [u.empresaId, d.veiculo_id ?? null, d.servico_id ?? null, d.data, d.categoria, d.descricao ?? null, d.fornecedor ?? null,
       d.valor, d.iva ?? 0, d.litros ?? null, d.km ?? null, anexoId, u.id]
    );
  });
  revalidarFinanceiro();
  return { ok: "Custo registado." };
}

/** Conferir um abastecimento enviado pelo motorista (pode corrigir valores). */
export async function conferirCusto(id: string, _prev: EstadoAcao, fd: FormData): Promise<EstadoAcao> {
  const u = await requireFinanceiro();
  if (!UUID.test(id)) return { erro: "Custo inválido." };
  const v = validar(
    z.object({ valor: dinheiro("Valor inválido."), iva: dinheiroOpc("IVA inválido."), litros: dinheiroOpc("Litros inválidos.") }),
    lerForm(fd)
  );
  if (!v.ok) return { erro: v.erro };
  const r = await queryOne<{ id: string }>(
    `UPDATE custos SET valor=$3, iva=COALESCE($4, iva), litros=COALESCE($5, litros), conferido=true
      WHERE empresa_id=$1 AND id=$2 RETURNING id`,
    [u.empresaId, id, v.dados.valor, v.dados.iva ?? null, v.dados.litros ?? null]
  );
  if (!r) return { erro: "Custo não encontrado." };
  revalidarFinanceiro();
  revalidatePath("/painel");
  return { ok: "Conferido." };
}

export async function apagarCusto(id: string, _prev: EstadoAcao, _fd: FormData): Promise<EstadoAcao> {
  const u = await requireFinanceiro();
  if (!UUID.test(id)) return { erro: "Custo inválido." };
  await transaction(async (c) => {
    const r = await c.query<{ anexo_id: string | null }>("DELETE FROM custos WHERE empresa_id=$1 AND id=$2 RETURNING anexo_id", [u.empresaId, id]);
    const anexo = r.rows[0]?.anexo_id;
    if (anexo) await c.query("DELETE FROM anexos WHERE empresa_id=$1 AND id=$2", [u.empresaId, anexo]);
  });
  revalidarFinanceiro();
  return { ok: "Custo apagado." };
}

const schemaFixo = z.object({
  categoria: z.enum(LISTA_CATEGORIAS_FIXO as [string, ...string[]], { errorMap: () => ({ message: "Escolhe a categoria." }) }),
  veiculo_id: uuidOpc(),
  descricao: textoOpc(),
  valor_mensal: dinheiro("Indica o valor mensal."),
  inicio: z.string({ required_error: "Indica desde quando." }).regex(/^\d{4}-\d{2}-\d{2}$/, "Data inválida."),
  fim: dataOpc(),
});

export async function criarFixo(_prev: EstadoAcao, fd: FormData): Promise<EstadoAcao> {
  const u = await requireFinanceiro();
  const v = validar(schemaFixo, lerForm(fd));
  if (!v.ok) return { erro: v.erro };
  const d = v.dados;
  if (d.fim && d.fim < d.inicio) return { erro: "O fim não pode ser antes do início." };
  if (!(await pertence(u.empresaId, "veiculos", d.veiculo_id))) return { erro: "Camião não encontrado." };
  await query(
    `INSERT INTO custos_fixos (empresa_id, veiculo_id, categoria, descricao, valor_mensal, inicio, fim)
     VALUES ($1,$2,$3,$4,$5,$6,$7)`,
    [u.empresaId, d.veiculo_id ?? null, d.categoria, d.descricao ?? null, d.valor_mensal, d.inicio, d.fim ?? null]
  );
  revalidarFinanceiro();
  return { ok: "Custo fixo guardado." };
}

/** Terminar um custo fixo (ex.: fim do leasing) a partir de uma data, mantendo o histórico. */
export async function terminarFixo(id: string, _prev: EstadoAcao, fd: FormData): Promise<EstadoAcao> {
  const u = await requireFinanceiro();
  if (!UUID.test(id)) return { erro: "Inválido." };
  const v = validar(z.object({ fim: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Data inválida.") }), lerForm(fd));
  if (!v.ok) return { erro: v.erro };
  const r = await queryOne<{ id: string }>(
    "UPDATE custos_fixos SET fim=$3 WHERE empresa_id=$1 AND id=$2 AND inicio <= $3 RETURNING id",
    [u.empresaId, id, v.dados.fim]
  );
  if (!r) return { erro: "A data de fim tem de ser depois do início." };
  revalidarFinanceiro();
  return { ok: "Custo fixo terminado." };
}

export async function apagarFixo(id: string, _prev: EstadoAcao, _fd: FormData): Promise<EstadoAcao> {
  const u = await requireFinanceiro();
  if (!UUID.test(id)) return { erro: "Inválido." };
  await query("DELETE FROM custos_fixos WHERE empresa_id=$1 AND id=$2", [u.empresaId, id]);
  revalidarFinanceiro();
  return { ok: "Apagado." };
}

// ───────────────────────── Faturação e recebimentos (#13) ─────────────────────────

function revalidarFaturacao() {
  for (const p of ["/financeiro/receber", "/financeiro/rentabilidade", "/financeiro/evolucao", "/painel", "/servicos"]) revalidatePath(p);
}

const DATA = /^\d{4}-\d{2}-\d{2}$/;

/** Emite uma fatura para serviços entregues de um cliente; os serviços passam a "faturado". */
export async function emitirFatura(_prev: EstadoAcao, fd: FormData): Promise<EstadoAcao> {
  const u = await requireFinanceiro();
  const ids = [...new Set(fd.getAll("servico_id").map(String).filter((s) => UUID.test(s)))];
  if (ids.length === 0) return { erro: "Escolhe pelo menos um serviço." };
  const v = validar(
    z.object({
      numero: z.string({ required_error: "Indica o número da fatura." }).min(1, "Indica o número da fatura.").max(40, "Número demasiado longo."),
      data_emissao: z.string({ required_error: "Indica a data da fatura." }).regex(DATA, "Data inválida."),
      prazo_dias: z.coerce.number({ invalid_type_error: "Prazo inválido." }).int("Prazo inválido.").min(0, "Prazo inválido.").max(365, "Prazo até 365 dias.").optional(),
      valor: dinheiroOpc("Valor inválido."),
      notas: textoOpc(),
    }),
    lerForm(fd)
  );
  if (!v.ok) return { erro: v.erro };
  const d = v.dados;

  const servicos = await query<{ id: string; cliente_id: string | null; preco: string | null; prazo: number | null }>(
    `SELECT s.id, s.cliente_id, s.preco, cl.prazo_pagamento_dias AS prazo
       FROM servicos s LEFT JOIN clientes cl ON cl.id = s.cliente_id
      WHERE s.empresa_id=$1 AND s.id = ANY($2::uuid[]) AND s.estado='entregue' AND s.fatura_id IS NULL`,
    [u.empresaId, ids]
  );
  if (servicos.length !== ids.length) return { erro: "Algum serviço já foi faturado ou não está entregue. Atualiza a página." };
  const clientes = new Set(servicos.map((s) => s.cliente_id));
  if (clientes.size > 1) return { erro: "Uma fatura só pode ter serviços do mesmo cliente." };
  const soma = servicos.reduce((t, s) => t + Number(s.preco ?? 0), 0);
  const valor = d.valor ?? Math.round(soma * 100) / 100;
  if (valor <= 0) return { erro: "Indica o valor da fatura (os serviços não têm preço)." };
  const prazo = d.prazo_dias ?? servicos[0]!.prazo ?? 90;

  try {
    await transaction(async (c) => {
      const f = await c.query<{ id: string }>(
        `INSERT INTO faturas (empresa_id, cliente_id, numero, data_emissao, prazo_dias, data_vencimento, valor, notas, utilizador_id)
         VALUES ($1,$2,$3,$4::date,$5,$4::date + $5::int,$6,$7,$8) RETURNING id`,
        [u.empresaId, servicos[0]!.cliente_id, d.numero, d.data_emissao, prazo, valor, d.notas ?? null, u.id]
      );
      const faturaId = f.rows[0]!.id;
      await c.query("UPDATE servicos SET fatura_id=$3, estado='faturado' WHERE empresa_id=$1 AND id = ANY($2::uuid[])", [u.empresaId, ids, faturaId]);
      for (const id of ids) {
        await c.query(
          "INSERT INTO eventos_servico (empresa_id, servico_id, tipo, descricao, utilizador_id) VALUES ($1,$2,'estado',$3,$4)",
          [u.empresaId, id, `Faturado (fatura ${d.numero})`, u.id]
        );
      }
    });
  } catch (e) {
    if (eDuplicado(e)) return { erro: `Já existe uma fatura com o número ${d.numero}.` };
    throw e;
  }
  revalidarFaturacao();
  return { ok: `Fatura ${d.numero} registada.` };
}

/** Regista um pagamento (total ou parcial) de uma fatura. */
export async function registarRecebimento(faturaId: string, _prev: EstadoAcao, fd: FormData): Promise<EstadoAcao> {
  const u = await requireFinanceiro();
  if (!UUID.test(faturaId)) return { erro: "Fatura inválida." };
  const v = validar(
    z.object({ data: z.string().regex(DATA, "Data inválida.").optional(), valor: dinheiroOpc("Valor inválido."), notas: textoOpc() }),
    lerForm(fd)
  );
  if (!v.ok) return { erro: v.erro };
  const f = await queryOne<{ divida: string }>(
    `SELECT f.valor - COALESCE((SELECT sum(valor) FROM recebimentos WHERE fatura_id=f.id), 0) AS divida
       FROM faturas f WHERE f.empresa_id=$1 AND f.id=$2`,
    [u.empresaId, faturaId]
  );
  if (!f) return { erro: "Fatura não encontrada." };
  const divida = Number(f.divida);
  if (divida <= 0) return { erro: "Esta fatura já está paga." };
  const valor = v.dados.valor ?? divida;
  if (valor <= 0) return { erro: "Indica o valor recebido." };
  if (valor > divida + 0.005) return { erro: `O valor é maior do que o que falta receber (${divida.toLocaleString("pt-PT", { style: "currency", currency: "EUR" })}).` };
  await query(
    `INSERT INTO recebimentos (empresa_id, fatura_id, data, valor, notas, utilizador_id)
     VALUES ($1,$2,COALESCE($3::date, (now() AT TIME ZONE 'Europe/Lisbon')::date),$4,$5,$6)`,
    [u.empresaId, faturaId, v.dados.data ?? null, valor, v.dados.notas ?? null, u.id]
  );
  revalidarFaturacao();
  return { ok: valor >= divida - 0.005 ? "Fatura paga." : "Pagamento parcial registado." };
}

/** Apaga uma fatura registada por engano: os serviços voltam a "entregue". */
export async function apagarFatura(id: string, _prev: EstadoAcao, _fd: FormData): Promise<EstadoAcao> {
  const u = await requireFinanceiro();
  if (!UUID.test(id)) return { erro: "Fatura inválida." };
  await transaction(async (c) => {
    await c.query("UPDATE servicos SET fatura_id=NULL, estado='entregue' WHERE empresa_id=$1 AND fatura_id=$2", [u.empresaId, id]);
    await c.query("DELETE FROM faturas WHERE empresa_id=$1 AND id=$2", [u.empresaId, id]);
  });
  revalidarFaturacao();
  return { ok: "Fatura apagada." };
}
