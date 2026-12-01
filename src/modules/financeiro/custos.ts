import "server-only";
import { query } from "@/lib/db";
import { fixoNoMes, limitesMes } from "./comum";

export type CustoLinha = {
  id: string;
  data: string;
  categoria: string;
  descricao: string | null;
  fornecedor: string | null;
  valor: string;
  iva: string;
  litros: string | null;
  km: number | null;
  pago_por: string;
  origem: string;
  conferido: boolean;
  anexo_id: string | null;
  anexo_mime: string | null;
  veiculo_id: string | null;
  matricula: string | null;
  motorista: string | null;
  servico_id: string | null;
  servico_numero: number | null;
  registado_por: string | null;
};

export async function listarCustos(
  empresaId: string,
  f: { mes: string; categoria?: string; veiculoId?: string; porConferir?: boolean }
) {
  const { inicio, fim } = limitesMes(f.mes);
  const cond = ["c.empresa_id = $1"];
  const params: unknown[] = [empresaId];
  if (f.porConferir) cond.push("NOT c.conferido");
  else {
    params.push(inicio, fim);
    cond.push(`c.data >= $${params.length - 1} AND c.data < $${params.length}`);
  }
  if (f.categoria) {
    params.push(f.categoria);
    cond.push(`c.categoria = $${params.length}`);
  }
  if (f.veiculoId) {
    params.push(f.veiculoId);
    cond.push(`c.veiculo_id = $${params.length}`);
  }
  return query<CustoLinha>(
    `SELECT c.id, c.data, c.categoria, c.descricao, c.fornecedor, c.valor, c.iva, c.litros, c.km, c.pago_por, c.origem,
            c.conferido, c.anexo_id, a.mime AS anexo_mime, c.veiculo_id, v.matricula, m.nome AS motorista,
            c.servico_id, s.numero AS servico_numero, u.nome AS registado_por
       FROM custos c
       LEFT JOIN veiculos v ON v.id = c.veiculo_id
       LEFT JOIN motoristas m ON m.id = c.motorista_id
       LEFT JOIN servicos s ON s.id = c.servico_id
       LEFT JOIN utilizadores u ON u.id = c.utilizador_id
       LEFT JOIN anexos a ON a.id = c.anexo_id
      WHERE ${cond.join(" AND ")}
      ORDER BY c.data DESC, c.criado_em DESC
      LIMIT 500`,
    params
  );
}

export async function totaisCustosMes(empresaId: string, mes: string) {
  const { inicio, fim } = limitesMes(mes);
  return query<{ categoria: string; total: string }>(
    `SELECT categoria, sum(valor)::text AS total FROM custos
      WHERE empresa_id=$1 AND data >= $2 AND data < $3 GROUP BY categoria`,
    [empresaId, inicio, fim]
  );
}

export type Fixo = {
  id: string;
  veiculo_id: string | null;
  matricula: string | null;
  categoria: string;
  descricao: string | null;
  valor_mensal: string;
  inicio: string;
  fim: string | null;
};

export async function listarFixos(empresaId: string) {
  return query<Fixo>(
    `SELECT f.id, f.veiculo_id, v.matricula, f.categoria, f.descricao, f.valor_mensal, f.inicio, f.fim
       FROM custos_fixos f LEFT JOIN veiculos v ON v.id = f.veiculo_id
      WHERE f.empresa_id=$1
      ORDER BY (f.fim IS NOT NULL AND f.fim < current_date), v.matricula NULLS LAST, f.categoria`,
    [empresaId]
  );
}

/** Soma dos custos fixos ativos num mês, por categoria. */
export function fixosDoMes(fixos: Fixo[], mes: string) {
  const porCategoria = new Map<string, number>();
  let total = 0;
  for (const f of fixos) {
    const v = fixoNoMes(f, mes);
    if (!v) continue;
    total += v;
    porCategoria.set(f.categoria, (porCategoria.get(f.categoria) ?? 0) + v);
  }
  return { total, porCategoria };
}

export async function contarPorConferir(empresaId: string) {
  const r = await query<{ n: number }>("SELECT count(*)::int AS n FROM custos WHERE empresa_id=$1 AND NOT conferido", [empresaId]);
  return r[0]?.n ?? 0;
}
