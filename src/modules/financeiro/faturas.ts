import "server-only";
import { query } from "@/lib/db";

/** Fatura com o que já foi recebido e os dias até/depois do vencimento (negativo = vencida). */
export type Fatura = {
  id: string;
  numero: string;
  cliente_id: string | null;
  cliente: string | null;
  telefone: string | null;
  email: string | null;
  data_emissao: string;
  data_vencimento: string;
  prazo_dias: number;
  valor: number;
  recebido: number;
  divida: number;
  dias: number;
  servicos: number;
  ultimo_recebimento: string | null;
  notas: string | null;
};

const SQL_FATURAS = `
  SELECT f.id, f.numero, f.cliente_id, cl.nome AS cliente, cl.telefone, cl.email,
         f.data_emissao, f.data_vencimento, f.prazo_dias, f.valor::float8 AS valor, f.notas,
         COALESCE(r.total, 0)::float8 AS recebido,
         (f.valor - COALESCE(r.total, 0))::float8 AS divida,
         (f.data_vencimento - (now() AT TIME ZONE 'Europe/Lisbon')::date)::int AS dias,
         r.ultimo AS ultimo_recebimento,
         (SELECT count(*)::int FROM servicos s WHERE s.fatura_id = f.id) AS servicos
    FROM faturas f
    LEFT JOIN clientes cl ON cl.id = f.cliente_id
    LEFT JOIN LATERAL (SELECT sum(valor) AS total, max(data) AS ultimo FROM recebimentos WHERE fatura_id = f.id) r ON true
   WHERE f.empresa_id = $1`;

/** Faturas por receber (em dívida), as mais atrasadas primeiro. */
export async function faturasEmAberto(empresaId: string) {
  return query<Fatura>(`${SQL_FATURAS} AND f.valor > COALESCE(r.total, 0) ORDER BY f.data_vencimento, f.numero`, [empresaId]);
}

/** Faturas pagas nos últimos 90 dias (para consulta). */
export async function faturasPagasRecentes(empresaId: string) {
  return query<Fatura>(
    `${SQL_FATURAS} AND f.valor <= COALESCE(r.total, 0) AND r.ultimo >= (now() - interval '90 days')::date
     ORDER BY r.ultimo DESC LIMIT 15`,
    [empresaId]
  );
}

export async function todasFaturas(empresaId: string) {
  return query<Fatura>(`${SQL_FATURAS} ORDER BY f.data_emissao DESC, f.numero DESC`, [empresaId]);
}

/** Serviços entregues ainda sem fatura, agrupados por cliente. */
export type ServicoPorFaturar = {
  id: string;
  numero: number;
  cliente_id: string | null;
  cliente: string | null;
  prazo: number;
  origem: string;
  destino: string;
  data_entrega: string | null;
  preco: number | null;
  dias_desde: number | null;
};

export async function servicosPorFaturar(empresaId: string) {
  return query<ServicoPorFaturar>(
    `SELECT s.id, s.numero, s.cliente_id, cl.nome AS cliente, COALESCE(cl.prazo_pagamento_dias, 90) AS prazo,
            s.origem, s.destino, (s.data_entrega AT TIME ZONE 'Europe/Lisbon')::date AS data_entrega, s.preco::float8 AS preco,
            ((now() AT TIME ZONE 'Europe/Lisbon')::date
              - (COALESCE(s.data_entrega, s.data_carga, s.criado_em) AT TIME ZONE 'Europe/Lisbon')::date)::int AS dias_desde
       FROM servicos s LEFT JOIN clientes cl ON cl.id = s.cliente_id
      WHERE s.empresa_id = $1 AND s.estado = 'entregue' AND s.fatura_id IS NULL
      ORDER BY cl.nome NULLS LAST, s.data_entrega NULLS LAST, s.numero`,
    [empresaId]
  );
}

export function agruparPorCliente(lista: ServicoPorFaturar[]) {
  const grupos = new Map<string, { clienteId: string | null; cliente: string; prazo: number; servicos: ServicoPorFaturar[]; total: number; semPreco: number }>();
  for (const s of lista) {
    const k = s.cliente_id ?? "";
    const g = grupos.get(k) ?? { clienteId: s.cliente_id, cliente: s.cliente ?? "Sem cliente", prazo: s.prazo, servicos: [], total: 0, semPreco: 0 };
    g.servicos.push(s);
    if (s.preco === null) g.semPreco++;
    else g.total += s.preco;
    grupos.set(k, g);
  }
  return [...grupos.values()];
}

/** Resumo por cliente: prazo combinado, dívida, vencido e quantos dias demora, em média, a pagar. */
export type ResumoCliente = {
  id: string;
  nome: string;
  prazo: number;
  divida: number;
  vencido: number;
  faturas_abertas: number;
  media_dias: number | null;
};

export async function resumoPorCliente(empresaId: string) {
  return query<ResumoCliente>(
    `WITH f AS (
       SELECT f.*, COALESCE(r.total, 0) AS recebido, r.ultimo
         FROM faturas f
         LEFT JOIN LATERAL (SELECT sum(valor) AS total, max(data) AS ultimo FROM recebimentos WHERE fatura_id = f.id) r ON true
        WHERE f.empresa_id = $1
     )
     SELECT cl.id, cl.nome, cl.prazo_pagamento_dias AS prazo,
            COALESCE(sum(f.valor - f.recebido) FILTER (WHERE f.valor > f.recebido), 0)::float8 AS divida,
            COALESCE(sum(f.valor - f.recebido) FILTER (WHERE f.valor > f.recebido
                       AND f.data_vencimento < (now() AT TIME ZONE 'Europe/Lisbon')::date), 0)::float8 AS vencido,
            count(*) FILTER (WHERE f.valor > f.recebido)::int AS faturas_abertas,
            round(avg(f.ultimo - f.data_emissao) FILTER (WHERE f.valor <= f.recebido AND f.ultimo IS NOT NULL))::int AS media_dias
       FROM clientes cl
       JOIN f ON f.cliente_id = cl.id
      WHERE cl.empresa_id = $1
      GROUP BY cl.id
      ORDER BY vencido DESC, divida DESC, cl.nome`,
    [empresaId]
  );
}

/** Antiguidade da dívida: a vencer e escalões de atraso. */
export function antiguidade(faturas: Fatura[]) {
  const escaloes = [
    { nome: "A vencer", cor: "var(--ok)", valor: 0 },
    { nome: "1–30 dias", cor: "#e8a317", valor: 0 },
    { nome: "31–60 dias", cor: "#e0701b", valor: 0 },
    { nome: "+60 dias", cor: "var(--err)", valor: 0 },
  ];
  for (const f of faturas) {
    const atraso = -f.dias;
    const i = atraso <= 0 ? 0 : atraso <= 30 ? 1 : atraso <= 60 ? 2 : 3;
    escaloes[i]!.valor += f.divida;
  }
  return escaloes;
}

/** Texto do lembrete de pagamento para enviar ao cliente. */
export function textoLembrete(f: Fatura, empresa: string) {
  const valor = f.divida.toLocaleString("pt-PT", { style: "currency", currency: "EUR" });
  const venc = new Date(f.data_vencimento + "T12:00:00Z").toLocaleDateString("pt-PT");
  const atraso = -f.dias;
  return [
    "Bom dia,",
    "",
    atraso > 0
      ? `A fatura ${f.numero}, no valor de ${valor}, venceu a ${venc} (há ${atraso} dias) e ainda não registámos o pagamento.`
      : `Lembramos que a fatura ${f.numero}, no valor de ${valor}, vence a ${venc}.`,
    "Podem confirmar a data prevista de pagamento? Se já pagaram, agradecemos o comprovativo.",
    "",
    "Obrigado,",
    empresa,
  ].join("\n");
}

/** Contagens para alertas e painel. */
export async function resumoAlertasFaturas(empresaId: string) {
  return query<{ id: string; numero: string; cliente: string | null; divida: number; dias: number; data_vencimento: string }>(
    `${SQL_FATURAS} AND f.valor > COALESCE(r.total, 0)
       AND f.data_vencimento <= (now() AT TIME ZONE 'Europe/Lisbon')::date + 7
     ORDER BY f.data_vencimento`,
    [empresaId]
  );
}
