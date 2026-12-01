import { getUtilizador } from "@/lib/auth";
import { podeVerFinanceiro } from "@/lib/perfis";
import { CATEGORIAS_CUSTO, mesValido, type CategoriaCusto } from "@/modules/financeiro/comum";
import { listarCustos } from "@/modules/financeiro/custos";
import { servicosPorFaturar, todasFaturas } from "@/modules/financeiro/faturas";
import { evolucao } from "@/modules/financeiro/analise";
import { referencia } from "@/modules/servicos/estados";

export const dynamic = "force-dynamic";

type Celula = string | number | null | undefined;

/** CSV para Excel em PT: separador ";", vírgula decimal e BOM para os acentos. */
function csv(cabecalho: string[], linhas: Celula[][]) {
  const cel = (v: Celula) => {
    if (v === null || v === undefined) return "";
    let t = typeof v === "number" ? String(Math.round(v * 100) / 100).replace(".", ",") : String(v);
    if (/^[=+\-@]/.test(t) && typeof v !== "number") t = `'${t}`; // evita fórmulas injetadas
    return /[;"\n\r]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
  };
  return "﻿" + [cabecalho, ...linhas].map((l) => l.map(cel).join(";")).join("\r\n");
}

function resposta(nome: string, corpo: string) {
  return new Response(corpo, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${nome}"`,
      "Cache-Control": "no-store",
    },
  });
}

export async function GET(req: Request, { params }: { params: Promise<{ tipo: string }> }) {
  const { tipo } = await params;
  const u = await getUtilizador();
  if (!u) return new Response("Sem sessão", { status: 401 });
  if (!podeVerFinanceiro(u)) return new Response("Sem permissão", { status: 403 });
  const url = new URL(req.url);
  const mes = mesValido(url.searchParams.get("mes"));

  if (tipo === "custos") {
    const custos = await listarCustos(u.empresaId, { mes });
    return resposta(
      `custos-${mes}.csv`,
      csv(
        ["Data", "Categoria", "Camião", "Motorista", "Descrição", "Fornecedor", "Valor sem IVA", "IVA", "Total", "Litros", "Km", "Pago por", "Origem", "Conferido"],
        custos.map((c) => [
          c.data,
          CATEGORIAS_CUSTO[c.categoria as CategoriaCusto] ?? c.categoria,
          c.matricula,
          c.motorista,
          c.descricao,
          c.fornecedor,
          Number(c.valor),
          Number(c.iva),
          Number(c.valor) + Number(c.iva),
          c.litros !== null ? Number(c.litros) : null,
          c.km,
          c.pago_por,
          c.origem,
          c.conferido ? "sim" : "não",
        ])
      )
    );
  }

  if (tipo === "faturas") {
    const faturas = await todasFaturas(u.empresaId);
    return resposta(
      "faturas.csv",
      csv(
        ["Número", "Cliente", "Emissão", "Prazo (dias)", "Vencimento", "Valor", "Recebido", "Em dívida", "Estado", "Último pagamento"],
        faturas.map((f) => [
          f.numero,
          f.cliente,
          f.data_emissao,
          f.prazo_dias,
          f.data_vencimento,
          f.valor,
          f.recebido,
          f.divida,
          f.divida <= 0 ? "paga" : f.dias < 0 ? `vencida há ${-f.dias} dias` : "a vencer",
          f.ultimo_recebimento,
        ])
      )
    );
  }

  if (tipo === "porfaturar") {
    const lista = await servicosPorFaturar(u.empresaId);
    return resposta(
      "por-faturar.csv",
      csv(
        ["Serviço", "Cliente", "Origem", "Destino", "Entrega", "Preço"],
        lista.map((s) => [referencia(s.numero), s.cliente, s.origem, s.destino, s.data_entrega, s.preco])
      )
    );
  }

  if (tipo === "evolucao") {
    const e = await evolucao(u.empresaId, mes);
    return resposta(
      `evolucao-ate-${mes}.csv`,
      csv(["Mês", "Receitas", "Custos", "Margem"], e.meses.map((m) => [m.mes, m.receitas, m.custos, m.margem]))
    );
  }

  return new Response("Não encontrado", { status: 404 });
}
