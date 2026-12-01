import "server-only";
import { query } from "@/lib/db";
import { diasAte } from "@/lib/formato";
import { estadoDescargas } from "@/modules/tacografo/queries";
import { resumoAlertasFaturas } from "@/modules/financeiro/faturas";

export type Gravidade = "expirado" | "urgente" | "proximo";

export type Alerta = {
  chave: string;
  categoria: "documento" | "tacografo" | "fatura";
  sujeito: string; // matrícula, nome do motorista ou "Empresa"
  titulo: string;
  dataLimite: string;
  dias: number;
  gravidade: Gravidade;
  link: string;
};

export const HORIZONTE_DIAS = 30;

export function gravidade(dias: number): Gravidade {
  if (dias < 0) return "expirado";
  if (dias <= 7) return "urgente";
  return "proximo";
}

/**
 * Alertas calculados no momento a partir das validades e das descargas do tacógrafo.
 * Não há tabela de alertas: a fonte de verdade são as próprias datas.
 */
export async function listarAlertas(
  empresaId: string,
  horizonte = HORIZONTE_DIAS,
  opcoes: { incluirFaturas?: boolean } = {}
): Promise<Alerta[]> {
  const [docs, descargas, faturas] = await Promise.all([
    query<{
      id: string;
      tipo: string;
      data_validade: string;
      veiculo_id: string | null;
      motorista_id: string | null;
      matricula: string | null;
      motorista: string | null;
    }>(
      `SELECT d.id, d.tipo, d.data_validade, d.veiculo_id, d.motorista_id, v.matricula, m.nome AS motorista
         FROM documentos d
         LEFT JOIN veiculos v ON v.id = d.veiculo_id
         LEFT JOIN motoristas m ON m.id = d.motorista_id
        WHERE d.empresa_id = $1
          AND d.data_validade IS NOT NULL
          AND d.data_validade <= (now() AT TIME ZONE 'Europe/Lisbon')::date + $2::int
          AND (d.veiculo_id IS NULL OR v.estado <> 'inativo')
          AND (d.motorista_id IS NULL OR m.ativo)`,
      [empresaId, horizonte]
    ),
    estadoDescargas(empresaId),
    opcoes.incluirFaturas ? resumoAlertasFaturas(empresaId) : Promise.resolve([]),
  ]);

  const alertas: Alerta[] = [
    ...docs.map((d) => {
      const dias = diasAte(d.data_validade);
      return {
        chave: `doc-${d.id}`,
        categoria: "documento" as const,
        sujeito: d.matricula ?? d.motorista ?? "Empresa",
        titulo: d.tipo,
        dataLimite: d.data_validade,
        dias,
        gravidade: gravidade(dias),
        link: d.veiculo_id ? `/frota/${d.veiculo_id}` : d.motorista_id ? `/motoristas/${d.motorista_id}` : "/empresa",
      };
    }),
    ...descargas
      .filter((t) => t.dias <= Math.min(horizonte, 14))
      .map((t) => ({
        chave: `taco-${t.origem}-${t.id}`,
        categoria: "tacografo" as const,
        sujeito: t.nome,
        titulo: t.origem === "cartao" ? "Descarga do cartão de condutor" : "Descarga da unidade do tacógrafo",
        dataLimite: t.proxima,
        dias: t.dias,
        gravidade: t.ultima ? gravidade(t.dias) : ("expirado" as Gravidade),
        link: "/tacografo",
      })),
    // #14 — faturas vencidas ou a vencer nos próximos 7 dias (só para quem vê o financeiro).
    ...faturas.map((f) => ({
      chave: `fat-${f.id}`,
      categoria: "fatura" as const,
      sujeito: f.cliente ?? "Cliente",
      titulo: `Fatura ${f.numero} · ${f.divida.toLocaleString("pt-PT", { style: "currency", currency: "EUR" })}`,
      dataLimite: f.data_vencimento,
      dias: f.dias,
      gravidade: f.dias < -30 ? ("expirado" as Gravidade) : f.dias < 0 ? ("urgente" as Gravidade) : ("proximo" as Gravidade),
      link: "/financeiro/receber",
    })),
  ];
  return alertas.sort((a, b) => a.dias - b.dias);
}

export function textoDias(a: Pick<Alerta, "dias"> & { categoria?: Alerta["categoria"] }) {
  if (a.categoria === "fatura") {
    if (a.dias < 0) return `vencida há ${Math.abs(a.dias)} ${Math.abs(a.dias) === 1 ? "dia" : "dias"}`;
    if (a.dias === 0) return "vence hoje";
    return `vence em ${a.dias} ${a.dias === 1 ? "dia" : "dias"}`;
  }
  if (a.dias < 0) return `expirou há ${Math.abs(a.dias)} ${Math.abs(a.dias) === 1 ? "dia" : "dias"}`;
  if (a.dias === 0) return "expira hoje";
  if (a.dias === 1) return "expira amanhã";
  return `faltam ${a.dias} dias`;
}
