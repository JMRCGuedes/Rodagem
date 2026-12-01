import type { Metadata } from "next";
import { requireFinanceiro } from "@/lib/auth";
import { capitalizar, eur, mesAtual, mesValido, pct, rotuloMes, rotuloMesCurto } from "@/modules/financeiro/comum";
import { evolucao } from "@/modules/financeiro/analise";
import { MesNav } from "@/components/financeiro/MesNav";
import { Topo, Vazio } from "@/components/ui";

export const metadata: Metadata = { title: "Evolução" };

/** Arredonda o máximo do eixo para um valor "redondo" (10 k, 20 k, 50 k, 100 k…). */
function topoEixo(v: number) {
  if (v <= 0) return 1000;
  const base = 10 ** Math.floor(Math.log10(v));
  for (const m of [1, 1.5, 2, 3, 5, 7.5, 10]) if (v <= m * base) return m * base;
  return 10 * base;
}
const k = (v: number) => (Math.abs(v) >= 1000 ? `${(v / 1000).toLocaleString("pt-PT", { maximumFractionDigits: 1 })} k€` : `${Math.round(v)} €`);

/** #12 — o que a empresa ganha e perde ao longo do tempo. */
export default async function Evolucao({ searchParams }: { searchParams: Promise<{ mes?: string }> }) {
  const u = await requireFinanceiro();
  const sp = await searchParams;
  const mes = mesValido(sp.mes);
  const e = await evolucao(u.empresaId, mes);
  const semDados = e.meses.every((m) => m.receitas === 0 && m.custos === 0);

  const topo = topoEixo(Math.max(...e.meses.map((m) => Math.max(m.receitas, m.custos))));
  const topoMargem = topoEixo(Math.max(...e.meses.map((m) => Math.abs(m.margem)), 1));
  // O mês em curso ainda não terminou: não entra no melhor/pior mês.
  const emCurso = e.meses[11]!.mes === mesAtual();
  const ativos = e.meses.filter((m, i) => (m.receitas || m.custos) && !(emCurso && i === 11));
  const melhor = [...ativos].sort((a, b) => b.margem - a.margem)[0];
  const pior = [...ativos].sort((a, b) => a.margem - b.margem)[0];
  const ultimo = e.meses[11]!;
  const penultimo = e.meses[10]!;
  const variacaoAno = e.receitasAnteriores ? ((e.totalReceitas - e.receitasAnteriores) / e.receitasAnteriores) * 100 : null;
  const maxCat = Math.max(...e.categorias.map(([, v]) => v), 1);
  const topClientes = e.clientes.slice(0, 5);
  const outros = e.clientes.slice(5).reduce((s, c) => s + c.total, 0);
  if (outros > 0) topClientes.push({ nome: "Outros", total: outros });
  const maxCli = Math.max(...topClientes.map((c) => c.total), 1);
  const principal = e.clientes[0];
  const pesoPrincipal = principal && e.totalReceitas ? (principal.total / e.totalReceitas) * 100 : 0;

  // Título do gráfico: a conclusão, não o tema.
  const titulo = emCurso
    ? `${capitalizar(rotuloMes(ultimo.mes))} ainda em curso: ${eur(ultimo.margem)} de margem até agora`
    : ultimo.margem < penultimo.margem
      ? `A margem caiu em ${rotuloMes(ultimo.mes)} face a ${rotuloMes(penultimo.mes)}`
      : `A margem subiu em ${rotuloMes(ultimo.mes)} face a ${rotuloMes(penultimo.mes)}`;

  const notas: { t: string; d: string }[] = [];
  notas.push({
    t: `${capitalizar(rotuloMes(ultimo.mes))}${emCurso ? " (até hoje)" : ""}: ${eur(ultimo.margem)}`,
    d: `Receitas de ${eur(ultimo.receitas)} e custos de ${eur(ultimo.custos)}. Mês anterior: ${eur(penultimo.margem)} de margem.`,
  });
  if (pior && pior.margem < 0) notas.push({ t: `Prejuízo em ${rotuloMes(pior.mes)}`, d: `${eur(pior.margem)}: os custos fixos não pararam e as receitas baixaram.` });
  if (pesoPrincipal >= 20 && principal)
    notas.push({ t: "Dependência de um cliente", d: `${principal.nome} vale ${pct(pesoPrincipal, 0)} das receitas dos últimos 12 meses.` });
  else if (melhor) notas.push({ t: `Melhor mês: ${rotuloMes(melhor.mes)}`, d: `${eur(melhor.margem)} de margem.` });

  return (
    <>
      <Topo
        sobretitulo={`Financeiro · ${rotuloMes(e.meses[0]!.mes)} a ${rotuloMes(mes)}`}
        titulo="Evolução"
        acoes={
          <>
            <MesNav base="/financeiro/evolucao" mes={mes} />
            <a href={`/api/export/evolucao?mes=${mes}`} className="btn btn-secundario">
              Exportar dados
            </a>
          </>
        }
      />

      <div className="kpis">
        <div className="kpi">
          <div className="kpi-rotulo">Receitas · 12 meses</div>
          <div className="kpi-valor">{eur(e.totalReceitas)}</div>
          <div className="kpi-sub">{variacaoAno !== null ? `${variacaoAno >= 0 ? "+" : ""}${pct(variacaoAno, 0)} face aos 12 meses anteriores` : "sem histórico anterior"}</div>
        </div>
        <div className="kpi">
          <div className="kpi-rotulo">Margem · 12 meses</div>
          <div className={`kpi-valor ${e.totalMargem >= 0 ? "texto-ok" : "texto-erro"}`}>{eur(e.totalMargem)}</div>
          <div className="kpi-sub">{e.totalReceitas ? `${pct((e.totalMargem / e.totalReceitas) * 100)} das receitas` : "—"}</div>
        </div>
        <div className="kpi">
          <div className="kpi-rotulo">Melhor mês</div>
          <div className="kpi-valor">{melhor ? capitalizar(rotuloMes(melhor.mes).split(" ")[0]!) : "—"}</div>
          <div className="kpi-sub">{melhor ? `${eur(melhor.margem)} de margem` : ""}</div>
        </div>
        <div className="kpi">
          <div className="kpi-rotulo">Pior mês</div>
          <div className={`kpi-valor ${pior && pior.margem < 0 ? "texto-erro" : ""}`}>{pior ? capitalizar(rotuloMes(pior.mes).split(" ")[0]!) : "—"}</div>
          <div className="kpi-sub">{pior ? `${eur(pior.margem)} de margem` : ""}</div>
        </div>
      </div>

      {semDados ? (
        <section className="cartao">
          <Vazio>Ainda não há receitas nem custos registados. Os gráficos aparecem à medida que os serviços são entregues e os custos registados.</Vazio>
        </section>
      ) : (
        <>
          <div className="fin-layout">
            <section className="cartao fin-principal">
              <div className="cartao-cab">
                <h2>{titulo}</h2>
                <div className="legenda">
                  <span>
                    <i className="cor-receita" /> Receitas
                  </span>
                  <span>
                    <i className="cor-custo" /> Custos
                  </span>
                </div>
              </div>

              <div className="grafico" role="img" aria-label="Receitas e custos por mês nos últimos 12 meses">
                <div className="grafico-eixo" style={{ height: 200 }}>
                  <span>{k(topo)}</span>
                  <span>{k((topo * 2) / 3)}</span>
                  <span>{k(topo / 3)}</span>
                  <span>0</span>
                </div>
                <div className="grafico-colunas" style={{ height: 200 }}>
                  {e.meses.map((m) => (
                    <div key={m.mes} className="grafico-par" title={`${rotuloMes(m.mes)}: receitas ${eur(m.receitas)}, custos ${eur(m.custos)}`}>
                      <div className="cor-receita" style={{ height: `${(m.receitas / topo) * 200}px` }} />
                      <div className="cor-custo" style={{ height: `${(m.custos / topo) * 200}px` }} />
                    </div>
                  ))}
                </div>
              </div>

              <div className="grafico" style={{ marginTop: 18 }} role="img" aria-label="Margem por mês">
                <div className="grafico-eixo" style={{ height: 110 }}>
                  <span>+{k(topoMargem)}</span>
                  <span>0</span>
                  <span>−{k(topoMargem)}</span>
                </div>
                <div className="grafico-margem" style={{ height: 110 }}>
                  {e.meses.map((m) => {
                    const h = `${Math.min(55, (Math.abs(m.margem) / topoMargem) * 55)}px`;
                    return (
                      <div key={m.mes}>
                        <div className="metade cima" style={{ height: 55 }}>
                          {m.margem > 0 && <small className="texto-ok">{k(m.margem)}</small>}
                          <div style={{ height: m.margem > 0 ? h : 0, background: "var(--ok)", borderRadius: "3px 3px 0 0" }} />
                        </div>
                        <div className="metade" style={{ height: 55 }}>
                          <div style={{ height: m.margem < 0 ? h : 0, background: "var(--err)", borderRadius: "0 0 3px 3px" }} />
                          {m.margem < 0 && <small className="texto-erro">−{k(Math.abs(m.margem))}</small>}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
              <div className="grafico" style={{ marginTop: 4 }}>
                <span className="grafico-eixo">Margem</span>
                <div className="grafico-meses">
                  {e.meses.map((m, i) => (
                    <span key={m.mes} style={i === 11 ? { color: "var(--ink)", fontWeight: 700 } : undefined}>
                      {rotuloMesCurto(m.mes)}
                    </span>
                  ))}
                </div>
              </div>
            </section>

            <div className="fin-lateral">
              <section className="cartao">
                <h2>Custos de {rotuloMes(mes)}</h2>
                <p className="muted small" style={{ marginBottom: 10 }}>
                  {e.categorias[0] ? `${e.categorias[0][0]} é o maior custo.` : "Sem custos registados."}
                </p>
                {e.categorias.map(([nome, v]) => (
                  <div key={nome} className="decomp">
                    <span>{nome}</span>
                    <div className="barra-h">
                      <div style={{ width: `${(v / maxCat) * 100}%` }} />
                    </div>
                    <strong>{eur(v)}</strong>
                  </div>
                ))}
              </section>

              <section className="cartao">
                <h2>Receitas por cliente · 12 meses</h2>
                <p className="muted small" style={{ marginBottom: 10 }}>
                  {principal ? `${principal.nome}: ${pct(pesoPrincipal, 0)} das receitas.` : "Sem receitas."}
                </p>
                {topClientes.map((c, i) => (
                  <div key={c.nome} className="decomp">
                    <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{c.nome}</span>
                    <div className="barra-h">
                      <div style={{ width: `${(c.total / maxCli) * 100}%`, background: i === 0 && pesoPrincipal >= 20 ? "#e8a317" : undefined }} />
                    </div>
                    <strong>{e.totalReceitas ? pct((c.total / e.totalReceitas) * 100, 0) : "—"}</strong>
                  </div>
                ))}
              </section>
            </div>
          </div>

          <section className="cartao" style={{ marginTop: 18 }}>
            <h2 style={{ marginBottom: 10 }}>O que explica os números</h2>
            <div className="notas-grelha">
              {notas.map((n) => (
                <div key={n.t} className="small">
                  <strong style={{ display: "block", marginBottom: 2 }}>{n.t}</strong>
                  {n.d}
                </div>
              ))}
            </div>
          </section>
        </>
      )}
    </>
  );
}
