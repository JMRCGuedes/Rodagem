import Link from "next/link";
import type { Metadata } from "next";
import { requireFinanceiro } from "@/lib/auth";
import { eur, mesValido, num, pct, rotuloMes } from "@/modules/financeiro/comum";
import { explicarCamiao, rentabilidade } from "@/modules/financeiro/analise";
import { MesNav } from "@/components/financeiro/MesNav";
import { Topo, Vazio } from "@/components/ui";

export const metadata: Metadata = { title: "Rentabilidade por camião" };

const UUID = /^[0-9a-f-]{36}$/;
const f2 = (v: number) => v.toLocaleString("pt-PT", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** #11 — quanto ganha (ou perde) cada camião num mês. */
export default async function Rentabilidade({ searchParams }: { searchParams: Promise<{ mes?: string; camiao?: string }> }) {
  const u = await requireFinanceiro();
  const sp = await searchParams;
  const mes = mesValido(sp.mes);
  const r = await rentabilidade(u.empresaId, mes);
  const { linhas, total } = r;

  // Camião em destaque: o escolhido, senão o de pior margem com atividade.
  const escolhido =
    (sp.camiao && UUID.test(sp.camiao) ? linhas.find((l) => l.id === sp.camiao) : undefined) ??
    [...linhas].filter((l) => l.receitas > 0 || l.custos > 0).sort((a, b) => a.margem - b.margem)[0];
  const motivos = escolhido ? explicarCamiao(escolhido, linhas, total) : [];
  const maxDecomp = escolhido ? Math.max(escolhido.receitas, ...escolhido.decomposicao.map((d) => d.valor), 1) : 1;
  const semDados = total.receitas === 0 && total.custos === 0;

  return (
    <>
      <Topo sobretitulo="Financeiro" titulo="Rentabilidade por camião" acoes={<MesNav base="/financeiro/rentabilidade" mes={mes} />} />

      <div className="kpis">
        <div className="kpi">
          <div className="kpi-rotulo">Receitas</div>
          <div className="kpi-valor">{eur(total.receitas)}</div>
          <div className="kpi-sub">{total.servicos} serviços entregues</div>
        </div>
        <div className="kpi">
          <div className="kpi-rotulo">Custos</div>
          <div className="kpi-valor">{eur(total.custos)}</div>
          <div className="kpi-sub">
            {eur(total.variaveis)} variáveis + {eur(total.fixos)} fixos
          </div>
        </div>
        <div className={`kpi${total.margem < 0 ? " alerta" : ""}`}>
          <div className="kpi-rotulo">Margem</div>
          <div className={`kpi-valor ${total.margem >= 0 ? "texto-ok" : "texto-erro"}`}>{eur(total.margem)}</div>
          <div className="kpi-sub">
            {total.receitas ? pct((total.margem / total.receitas) * 100) : "—"} · mês anterior {eur(total.margemAnterior)}
          </div>
        </div>
        <div className="kpi">
          <div className="kpi-rotulo">€/km faturado</div>
          <div className="kpi-valor">{total.eurKm ? `${f2(total.eurKm)} €` : "—"}</div>
          <div className="kpi-sub">{total.custoKm ? `custo médio ${f2(total.custoKm)} €/km` : "distâncias estimadas"}</div>
        </div>
      </div>

      {semDados ? (
        <section className="cartao">
          <Vazio>
            Sem receitas nem custos em {rotuloMes(mes)}. As receitas vêm dos serviços entregues com preço; os custos, da página{" "}
            <Link href="/financeiro/custos">Custos</Link>.
          </Vazio>
        </section>
      ) : (
        <div className="fin-layout">
          <section className="cartao fin-principal">
            <div className="tabela-wrap">
              <table className="responsiva">
                <thead>
                  <tr>
                    <th>Camião</th>
                    <th className="num">Serviços</th>
                    <th className="num">Km</th>
                    <th className="num">Receitas</th>
                    <th className="num">Custos</th>
                    <th className="num">Margem</th>
                    <th>Margem %</th>
                    <th className="num">€/km</th>
                  </tr>
                </thead>
                <tbody>
                  {linhas.map((l) => {
                    const p = l.margemPct ?? (l.custos ? -100 : 0);
                    const largura = `${Math.min(100, (Math.abs(p) / 25) * 100)}%`;
                    const delta = l.margem - l.margemAnterior;
                    return (
                      <tr key={l.id} className={escolhido?.id === l.id ? "selecionada" : undefined}>
                        <td>
                          <Link href={`/financeiro/rentabilidade?mes=${mes}&camiao=${l.id}`} style={{ color: "inherit" }}>
                            <strong>{l.matricula}</strong>
                          </Link>
                          <div className="muted small">{l.motorista ?? "sem motorista habitual"}</div>
                        </td>
                        <td className="num" data-label="Serviços">
                          {l.servicos}
                        </td>
                        <td className="num col-opc">
                          {l.km !== null ? `≈ ${num(l.km)}` : "—"}
                          {l.km && l.kmVazio !== null ? <div className="muted small">{Math.round((l.kmVazio / l.km) * 100)}% vazio</div> : null}
                        </td>
                        <td className="num" data-label="Receitas">
                          {eur(l.receitas)}
                        </td>
                        <td className="num muted" data-label="Custos">
                          {eur(l.custos)}
                        </td>
                        <td className="num" data-label="Margem">
                          <strong className={l.margem >= 0 ? "texto-ok" : "texto-erro"}>{eur(l.margem)}</strong>
                          <div className={`small ${delta >= 0 ? "texto-ok" : "texto-erro"}`}>
                            {delta >= 0 ? "▲" : "▼"} {eur(Math.abs(delta))}
                          </div>
                        </td>
                        <td className="col-opc">
                          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                            <div className="margem-barra" aria-hidden="true">
                              <div>{p < 0 && <div className="neg" style={{ width: largura }} />}</div>
                              <div>{p > 0 && <div className="pos" style={{ width: largura }} />}</div>
                            </div>
                            <span className={`small ${p >= 0 ? "texto-ok" : "texto-erro"}`} style={{ minWidth: 48, textAlign: "right", fontWeight: 600 }}>
                              {l.margemPct !== null ? pct(l.margemPct) : "—"}
                            </span>
                          </div>
                        </td>
                        <td className="num col-fim">
                          {l.eurKm ? `${f2(l.eurKm)} €` : "—"}
                          {l.custoKm ? <div className="muted small">custo {f2(l.custoKm)} €</div> : null}
                        </td>
                      </tr>
                    );
                  })}
                  {(r.custosGerais > 0 || r.receitasSemCamiao > 0) && (
                    <tr>
                      <td>
                        <strong>Gerais</strong>
                        <div className="muted small">reboques, escritório, sem camião</div>
                      </td>
                      <td className="num">—</td>
                      <td className="num col-opc">—</td>
                      <td className="num">{eur(r.receitasSemCamiao)}</td>
                      <td className="num muted">{eur(r.custosGerais)}</td>
                      <td className="num">
                        <strong className="texto-erro">{eur(r.receitasSemCamiao - r.custosGerais)}</strong>
                      </td>
                      <td className="col-opc" />
                      <td className="num col-fim">—</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <p className="small muted" style={{ marginTop: 12 }}>
              Receitas: preço dos serviços entregues no mês em que o camião foi o trator. Custos: os do camião mais a parte mensal dos custos fixos. Km
              estimados (com carga e em vazio entre serviços). Variação face ao mês anterior.
            </p>
          </section>

          {escolhido && (
            <aside className="fin-lateral">
              <section className="cartao">
                <div className="cartao-cab" style={{ alignItems: "flex-start" }}>
                  <div>
                    <div className="muted small">{escolhido.motorista ?? "sem motorista habitual"}</div>
                    <h2 style={{ fontSize: 18 }}>{escolhido.matricula}</h2>
                  </div>
                  <span className={`tag ${escolhido.margem >= 0 ? "tag-ok" : "tag-erro"}`}>{eur(escolhido.margem)}</span>
                </div>
                <h3 className="muted" style={{ margin: "6px 0 8px" }}>
                  Para onde foi o dinheiro
                </h3>
                {escolhido.decomposicao.map((d) => (
                  <div key={d.nome + d.tipo} className="decomp">
                    <span>
                      {d.nome}
                      {d.tipo === "fixo" ? " (fixo)" : ""}
                    </span>
                    <div className="barra-h">
                      <div style={{ width: `${(d.valor / maxDecomp) * 100}%`, background: d.tipo === "receita" ? "var(--ok)" : d.tipo === "fixo" ? "#7c5cd6" : "var(--accent)" }} />
                    </div>
                    <strong>{eur(d.valor)}</strong>
                  </div>
                ))}
                <h3 className="muted" style={{ margin: "16px 0 8px" }}>
                  O que explica o resultado
                </h3>
                <ul className="motivos">
                  {motivos.map((m) => (
                    <li key={m.texto} className={m.bom ? "bom" : undefined}>
                      <span aria-hidden="true">{m.bom ? "✓" : "!"}</span>
                      {m.texto}
                    </li>
                  ))}
                </ul>
                <div className="acoes" style={{ marginTop: 16 }}>
                  <Link href="/cargas" className="btn btn-primario btn-pequeno">
                    Procurar cargas
                  </Link>
                  <Link href={`/financeiro/custos?mes=${mes}&camiao=${escolhido.id}`} className="btn btn-secundario btn-pequeno">
                    Ver custos
                  </Link>
                </div>
              </section>
            </aside>
          )}
        </div>
      )}
    </>
  );
}
