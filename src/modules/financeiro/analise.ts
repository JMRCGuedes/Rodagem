import "server-only";
import { query } from "@/lib/db";
import { kmEntre, orcamentoGeocode } from "@/lib/geo";
import { CATEGORIAS_CUSTO, CATEGORIAS_FIXO, fixoNoMes, limitesMes, somarMeses, type CategoriaCusto, type CategoriaFixo } from "./comum";
import { listarFixos, type Fixo } from "./custos";

/** Dia (Lisboa) em que a receita de um serviço conta: entrega, senão carga. */
const DIA_RECEITA = "(COALESCE(s.data_entrega, s.data_carga, s.criado_em) AT TIME ZONE 'Europe/Lisbon')::date";
const RECEITA_VALIDA = "s.estado IN ('entregue','faturado') AND s.preco IS NOT NULL";

type Totais = { receitas: number; servicos: number; variaveis: Map<string, number>; fixos: Map<string, number> };

function novoTotais(): Totais {
  return { receitas: 0, servicos: 0, variaveis: new Map(), fixos: new Map() };
}
const somaMapa = (m: Map<string, number>) => [...m.values()].reduce((a, b) => a + b, 0);
const adicionar = (m: Map<string, number>, k: string, v: number) => m.set(k, (m.get(k) ?? 0) + v);

/** Receitas e custos de um mês, por veículo. A chave "" junta custos sem camião, de reboques e gerais. */
async function totaisPorVeiculo(empresaId: string, mes: string, fixos: Fixo[], tipos: Map<string, string>) {
  const { inicio, fim } = limitesMes(mes);
  const [rec, cus] = await Promise.all([
    query<{ trator_id: string | null; n: number; total: string }>(
      `SELECT s.trator_id, count(*)::int AS n, sum(s.preco)::text AS total FROM servicos s
        WHERE s.empresa_id=$1 AND ${RECEITA_VALIDA} AND ${DIA_RECEITA} >= $2 AND ${DIA_RECEITA} < $3
        GROUP BY s.trator_id`,
      [empresaId, inicio, fim]
    ),
    query<{ veiculo_id: string | null; categoria: string; total: string }>(
      `SELECT veiculo_id, categoria, sum(valor)::text AS total FROM custos
        WHERE empresa_id=$1 AND data >= $2 AND data < $3 GROUP BY veiculo_id, categoria`,
      [empresaId, inicio, fim]
    ),
  ]);
  const mapa = new Map<string, Totais>();
  const chave = (id: string | null) => (id && (tipos.get(id) === "trator" || tipos.get(id) === "rigido") ? id : "");
  const obter = (k: string) => mapa.get(k) ?? mapa.set(k, novoTotais()).get(k)!;
  for (const r of rec) {
    const t = obter(chave(r.trator_id));
    t.receitas += Number(r.total);
    t.servicos += r.n;
  }
  for (const c of cus) adicionar(obter(chave(c.veiculo_id)).variaveis, c.categoria, Number(c.total));
  for (const f of fixos) {
    const v = fixoNoMes(f, mes);
    if (v) adicionar(obter(chave(f.veiculo_id)).fixos, f.categoria, v);
  }
  return mapa;
}

export type LinhaRentabilidade = {
  id: string;
  matricula: string;
  motorista: string | null;
  servicos: number;
  receitas: number;
  custos: number;
  margem: number;
  margemPct: number | null;
  margemAnterior: number;
  km: number | null;
  kmVazio: number | null;
  eurKm: number | null;
  custoKm: number | null;
  decomposicao: { nome: string; valor: number; tipo: "receita" | "variavel" | "fixo" }[];
  categorias: Map<string, number>;
};

/** Estima e guarda os km dos serviços que ainda não os têm (limite de pedidos de geocodificação por página). */
async function garantirKm(servicos: { id: string; origem: string; destino: string; km: number | null }[], podePedir: () => boolean) {
  for (const s of servicos) {
    if (s.km !== null) continue;
    const km = await kmEntre(s.origem, s.destino, podePedir());
    if (km !== null) {
      s.km = km;
      await query("UPDATE servicos SET km=$2 WHERE id=$1", [s.id, km]);
    }
  }
}

export async function rentabilidade(empresaId: string, mes: string) {
  const [veiculos, fixos] = await Promise.all([
    query<{ id: string; matricula: string; tipo: string; estado: string; motorista: string | null }>(
      `SELECT v.id, v.matricula, v.tipo, v.estado, m.nome AS motorista FROM veiculos v
         LEFT JOIN motoristas m ON m.id = v.motorista_habitual_id WHERE v.empresa_id=$1 ORDER BY v.matricula`,
      [empresaId]
    ),
    listarFixos(empresaId),
  ]);
  const tipos = new Map(veiculos.map((v) => [v.id, v.tipo]));
  const [atual, anterior] = await Promise.all([
    totaisPorVeiculo(empresaId, mes, fixos, tipos),
    totaisPorVeiculo(empresaId, somarMeses(mes, -1), fixos, tipos),
  ]);

  // Quilómetros: com carga (origem → destino) e em vazio (destino de um serviço → origem do seguinte).
  const { inicio, fim } = limitesMes(mes);
  const servicosMes = await query<{ id: string; trator_id: string; origem: string; destino: string; km: number | null }>(
    `SELECT s.id, s.trator_id, s.origem, s.destino, s.km FROM servicos s
      WHERE s.empresa_id=$1 AND ${RECEITA_VALIDA} AND s.trator_id IS NOT NULL AND ${DIA_RECEITA} >= $2 AND ${DIA_RECEITA} < $3
      ORDER BY s.trator_id, COALESCE(s.data_carga, s.criado_em)`,
    [empresaId, inicio, fim]
  );
  const podePedir = orcamentoGeocode(8);
  await garantirKm(servicosMes, podePedir);
  const kmPorVeiculo = new Map<string, { km: number | null; vazio: number | null }>();
  for (const v of veiculos) {
    const lista = servicosMes.filter((s) => s.trator_id === v.id);
    if (!lista.length) continue;
    let km: number | null = 0;
    let vazio: number | null = 0;
    for (const [i, s] of lista.entries()) {
      km = km !== null && s.km !== null ? km + s.km : null;
      if (i > 0 && vazio !== null) {
        const k = await kmEntre(lista[i - 1]!.destino, s.origem, podePedir());
        vazio = k === null ? null : vazio + k;
      }
    }
    kmPorVeiculo.set(v.id, { km, vazio });
  }

  const linhas: LinhaRentabilidade[] = [];
  for (const v of veiculos) {
    if (v.tipo !== "trator" && v.tipo !== "rigido") continue;
    const t = atual.get(v.id);
    const a = anterior.get(v.id);
    if (!t && v.estado === "inativo") continue;
    const tt = t ?? novoTotais();
    const custos = somaMapa(tt.variaveis) + somaMapa(tt.fixos);
    const margem = tt.receitas - custos;
    const kmv = kmPorVeiculo.get(v.id);
    const kmTotal = kmv && kmv.km !== null ? kmv.km + (kmv.vazio ?? 0) : null;
    const categorias = new Map<string, number>([...tt.variaveis]);
    for (const [k, val] of tt.fixos) adicionar(categorias, `fixo:${k}`, val);
    linhas.push({
      id: v.id,
      matricula: v.matricula,
      motorista: v.motorista,
      servicos: tt.servicos,
      receitas: tt.receitas,
      custos,
      margem,
      margemPct: tt.receitas ? (margem / tt.receitas) * 100 : null,
      margemAnterior: a ? a.receitas - somaMapa(a.variaveis) - somaMapa(a.fixos) : 0,
      km: kmTotal,
      kmVazio: kmv?.vazio ?? null,
      eurKm: kmTotal ? tt.receitas / kmTotal : null,
      custoKm: kmTotal ? custos / kmTotal : null,
      decomposicao: [
        { nome: "Receitas", valor: tt.receitas, tipo: "receita" as const },
        ...[...tt.variaveis].map(([k, val]) => ({ nome: CATEGORIAS_CUSTO[k as CategoriaCusto] ?? k, valor: val, tipo: "variavel" as const })),
        ...[...tt.fixos].map(([k, val]) => ({ nome: CATEGORIAS_FIXO[k as CategoriaFixo] ?? k, valor: val, tipo: "fixo" as const })),
      ]
        .filter((d) => d.valor > 0 || d.tipo === "receita")
        .sort((x, y) => (x.tipo === "receita" ? -1 : y.tipo === "receita" ? 1 : y.valor - x.valor)),
      categorias,
    });
  }
  linhas.sort((x, y) => y.margem - x.margem);

  const gerais = atual.get("") ?? novoTotais();
  const custosGerais = somaMapa(gerais.variaveis) + somaMapa(gerais.fixos);
  const totalReceitas = linhas.reduce((s, l) => s + l.receitas, 0) + gerais.receitas;
  const totalCustos = linhas.reduce((s, l) => s + l.custos, 0) + custosGerais;
  const totalVariaveis = [...atual.values()].reduce((s, t) => s + somaMapa(t.variaveis), 0);
  const kmFrota = linhas.reduce((s, l) => s + (l.km ?? 0), 0);
  const vazioFrota = linhas.reduce((s, l) => s + (l.kmVazio ?? 0), 0);
  const margemAnteriorTotal = [...anterior.values()].reduce((s, t) => s + t.receitas - somaMapa(t.variaveis) - somaMapa(t.fixos), 0);

  return {
    linhas,
    custosGerais,
    receitasSemCamiao: gerais.receitas,
    total: {
      receitas: totalReceitas,
      custos: totalCustos,
      variaveis: totalVariaveis,
      fixos: totalCustos - totalVariaveis,
      margem: totalReceitas - totalCustos,
      margemAnterior: margemAnteriorTotal,
      servicos: linhas.reduce((s, l) => s + l.servicos, 0) + gerais.servicos,
      eurKm: kmFrota ? linhas.reduce((s, l) => s + (l.km ? l.receitas : 0), 0) / kmFrota : null,
      custoKm: kmFrota ? linhas.reduce((s, l) => s + (l.km ? l.custos : 0), 0) / kmFrota : null,
      vazioPct: kmFrota ? (vazioFrota / kmFrota) * 100 : null,
    },
  };
}

/** Frases que explicam porque um camião ficou acima ou abaixo dos outros. Regras simples, não IA. */
export function explicarCamiao(l: LinhaRentabilidade, todos: LinhaRentabilidade[], frota: { eurKm: number | null; vazioPct: number | null }) {
  const motivos: { bom: boolean; texto: string }[] = [];
  const f = (v: number, c = 2) => v.toLocaleString("pt-PT", { minimumFractionDigits: c, maximumFractionDigits: c });
  const ativos = todos.filter((x) => x.servicos > 0);
  const mediaServicos = ativos.length ? ativos.reduce((s, x) => s + x.servicos, 0) / ativos.length : 0;
  const mediaMargemPct = ativos.length ? ativos.reduce((s, x) => s + (x.margemPct ?? 0), 0) / ativos.length : 0;

  if (l.servicos === 0) motivos.push({ bom: false, texto: "Sem serviços entregues neste mês: só teve custos." });
  else if (mediaServicos && l.servicos < mediaServicos * 0.6)
    motivos.push({ bom: false, texto: `Só ${l.servicos} serviços (média da frota: ${f(mediaServicos, 1)}). Esteve parado ou na oficina?` });

  if (l.km && l.kmVazio !== null && frota.vazioPct !== null) {
    const p = (l.kmVazio / l.km) * 100;
    if (p > frota.vazioPct + 5) motivos.push({ bom: false, texto: `${f(p, 0)}% dos km em vazio (média da frota: ${f(frota.vazioPct, 0)}%). Procurar cargas de retorno.` });
    else if (p < frota.vazioPct - 5) motivos.push({ bom: true, texto: `Poucos km em vazio: ${f(p, 0)}% (média ${f(frota.vazioPct, 0)}%).` });
  }
  if (l.eurKm && frota.eurKm) {
    if (l.eurKm < frota.eurKm * 0.92) motivos.push({ bom: false, texto: `Preço médio de ${f(l.eurKm)} €/km, abaixo da média de ${f(frota.eurKm)} €/km.` });
    else if (l.eurKm > frota.eurKm * 1.08) motivos.push({ bom: true, texto: `Bom preço: ${f(l.eurKm)} €/km (média ${f(frota.eurKm)} €/km).` });
  }
  const manut = (l.categorias.get("manutencao") ?? 0) + (l.categorias.get("pneus") ?? 0);
  if (l.custos && manut / l.custos > 0.12) motivos.push({ bom: false, texto: `Manutenção e pneus: ${f(manut, 0)} € neste mês.` });
  const multas = l.categorias.get("multas") ?? 0;
  if (multas > 0) motivos.push({ bom: false, texto: `Multas: ${f(multas, 0)} €.` });
  if (l.receitas && l.km === null) motivos.push({ bom: false, texto: "Distâncias ainda por calcular: abre a página mais tarde para ver €/km." });
  if (!motivos.length && l.margemPct !== null)
    motivos.push({ bom: l.margemPct >= mediaMargemPct, texto: l.margemPct >= mediaMargemPct ? "Margem acima da média da frota." : "Margem um pouco abaixo da média, sem uma causa única." });
  return motivos;
}

/* ---------- Evolução (#12) ---------- */

export async function evolucao(empresaId: string, mesFinal: string) {
  const primeiro = somarMeses(mesFinal, -11);
  const inicioAnterior = somarMeses(mesFinal, -23);
  const { inicio } = limitesMes(primeiro);
  const { fim } = limitesMes(mesFinal);
  const [rec, cus, cli, recAnterior, fixos] = await Promise.all([
    query<{ mes: string; total: string }>(
      `SELECT to_char(${DIA_RECEITA}, 'YYYY-MM') AS mes, sum(s.preco)::text AS total FROM servicos s
        WHERE s.empresa_id=$1 AND ${RECEITA_VALIDA} AND ${DIA_RECEITA} >= $2 AND ${DIA_RECEITA} < $3 GROUP BY 1`,
      [empresaId, inicio, fim]
    ),
    query<{ mes: string; categoria: string; total: string }>(
      `SELECT to_char(data, 'YYYY-MM') AS mes, categoria, sum(valor)::text AS total FROM custos
        WHERE empresa_id=$1 AND data >= $2 AND data < $3 GROUP BY 1, 2`,
      [empresaId, inicio, fim]
    ),
    query<{ cliente: string | null; total: string }>(
      `SELECT c.nome AS cliente, sum(s.preco)::text AS total FROM servicos s LEFT JOIN clientes c ON c.id = s.cliente_id
        WHERE s.empresa_id=$1 AND ${RECEITA_VALIDA} AND ${DIA_RECEITA} >= $2 AND ${DIA_RECEITA} < $3
        GROUP BY c.nome ORDER BY sum(s.preco) DESC`,
      [empresaId, inicio, fim]
    ),
    query<{ total: string | null }>(
      `SELECT sum(s.preco)::text AS total FROM servicos s
        WHERE s.empresa_id=$1 AND ${RECEITA_VALIDA} AND ${DIA_RECEITA} >= $2 AND ${DIA_RECEITA} < $3`,
      [empresaId, limitesMes(inicioAnterior).inicio, inicio]
    ),
    listarFixos(empresaId),
  ]);

  const meses = Array.from({ length: 12 }, (_, i) => somarMeses(primeiro, i)).map((mes) => {
    const receitas = Number(rec.find((r) => r.mes === mes)?.total ?? 0);
    const variaveis = cus.filter((c) => c.mes === mes).reduce((s, c) => s + Number(c.total), 0);
    const fixosMes = fixos.reduce((s, f) => s + fixoNoMes(f, mes), 0);
    const custos = variaveis + fixosMes;
    return { mes, receitas, custos, margem: receitas - custos };
  });

  const categorias = new Map<string, number>();
  for (const c of cus.filter((x) => x.mes === mesFinal)) adicionar(categorias, CATEGORIAS_CUSTO[c.categoria as CategoriaCusto] ?? c.categoria, Number(c.total));
  for (const f of fixos) {
    const v = fixoNoMes(f, mesFinal);
    if (v) adicionar(categorias, CATEGORIAS_FIXO[f.categoria as CategoriaFixo] ?? f.categoria, v);
  }

  const totalReceitas = meses.reduce((s, m) => s + m.receitas, 0);
  const clientes = cli.map((c) => ({ nome: c.cliente ?? "Sem cliente", total: Number(c.total) }));
  return {
    meses,
    categorias: [...categorias.entries()].sort((a, b) => b[1] - a[1]),
    clientes,
    totalReceitas,
    totalMargem: meses.reduce((s, m) => s + m.margem, 0),
    receitasAnteriores: Number(recAnterior[0]?.total ?? 0),
  };
}
