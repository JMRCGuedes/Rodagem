import Link from "next/link";
import type { Metadata } from "next";
import { requireFinanceiro } from "@/lib/auth";
import { dataPt, hojeLisboa } from "@/lib/formato";
import { eur } from "@/modules/financeiro/comum";
import {
  agruparPorCliente,
  antiguidade,
  faturasEmAberto,
  faturasPagasRecentes,
  resumoPorCliente,
  servicosPorFaturar,
  textoLembrete,
  type Fatura,
} from "@/modules/financeiro/faturas";
import { apagarFatura, emitirFatura, registarRecebimento } from "@/modules/financeiro/actions";
import { linkWhatsApp } from "@/modules/cargas/proposta";
import { referencia } from "@/modules/servicos/estados";
import { ActionForm } from "@/components/ActionForm";
import { Topo, Vazio } from "@/components/ui";

export const metadata: Metadata = { title: "Contas a receber" };

function EstadoFatura({ f }: { f: Fatura }) {
  if (f.dias < 0) return <span className="tag tag-erro">vencida há {-f.dias} d</span>;
  if (f.dias <= 7) return <span className="tag tag-aviso">vence {f.dias === 0 ? "hoje" : `em ${f.dias} d`}</span>;
  return <span className="tag tag-neutro">vence {dataPt(f.data_vencimento)}</span>;
}

function AcoesFatura({ f, empresa, hoje }: { f: Fatura; empresa: string; hoje: string }) {
  const texto = textoLembrete(f, empresa);
  const whatsapp = linkWhatsApp(f.telefone, texto);
  const email = f.email ? `mailto:${f.email}?subject=${encodeURIComponent(`Fatura ${f.numero}`)}&body=${encodeURIComponent(texto)}` : null;
  return (
    <div className="acoes">
      <details className="menu-detalhe">
        <summary className="btn btn-secundario btn-pequeno">Lembrar</summary>
        <div className="detalhe-painel">
          <div className="lembrete">{texto}</div>
          <div className="acoes" style={{ marginTop: 8 }}>
            {whatsapp && (
              <a className="btn btn-primario btn-pequeno" href={whatsapp} target="_blank" rel="noreferrer">
                WhatsApp
              </a>
            )}
            {email && (
              <a className="btn btn-secundario btn-pequeno" href={email}>
                Email
              </a>
            )}
            {!whatsapp && !email && <span className="small muted">O cliente não tem telefone nem email. Copia o texto.</span>}
          </div>
        </div>
      </details>
      <details className="menu-detalhe">
        <summary className="btn btn-primario btn-pequeno">Pago</summary>
        <div className="detalhe-painel">
          <ActionForm action={registarRecebimento.bind(null, f.id)} submitLabel="Registar pagamento">
            <div className="campos">
              <label>
                Valor recebido (€)
                <input name="valor" inputMode="decimal" placeholder={f.divida.toFixed(2).replace(".", ",")} />
              </label>
              <label>
                Data
                <input name="data" type="date" defaultValue={hoje} max={hoje} />
              </label>
            </div>
            <p className="small muted">Deixa o valor vazio se pagou tudo ({eur(f.divida, 2)}).</p>
          </ActionForm>
        </div>
      </details>
    </div>
  );
}

/** #13 — faturas, pagamentos (normalmente a 90 dias) e o que falta faturar. */
export default async function Receber() {
  const u = await requireFinanceiro();
  const hoje = hojeLisboa();
  const [abertas, pagas, clientes, porFaturar] = await Promise.all([
    faturasEmAberto(u.empresaId),
    faturasPagasRecentes(u.empresaId),
    resumoPorCliente(u.empresaId),
    servicosPorFaturar(u.empresaId),
  ]);

  const emDivida = abertas.reduce((s, f) => s + f.divida, 0);
  const vencidas = abertas.filter((f) => f.dias < 0);
  const vencido = vencidas.reduce((s, f) => s + f.divida, 0);
  const proximas = abertas.filter((f) => f.dias >= 0 && f.dias <= 30);
  const aReceber30 = proximas.reduce((s, f) => s + f.divida, 0);
  const grupos = agruparPorCliente(porFaturar);
  const totalPorFaturar = grupos.reduce((s, g) => s + g.total, 0);
  const escaloes = antiguidade(abertas);
  const comMedia = clientes.filter((c) => c.media_dias !== null);
  const mediaGeral = comMedia.length ? Math.round(comMedia.reduce((s, c) => s + c.media_dias!, 0) / comMedia.length) : null;

  return (
    <>
      <Topo
        sobretitulo="Financeiro"
        titulo="Contas a receber"
        acoes={
          <a href="/api/export/faturas" className="btn btn-secundario">
            Exportar faturas
          </a>
        }
      />

      <div className="kpis">
        <div className="kpi">
          <div className="kpi-rotulo">Em dívida</div>
          <div className="kpi-valor">{eur(emDivida)}</div>
          <div className="kpi-sub">{abertas.length} faturas por receber</div>
        </div>
        <div className={`kpi${vencido > 0 ? " alerta" : ""}`}>
          <div className="kpi-rotulo">Vencido</div>
          <div className="kpi-valor">{eur(vencido)}</div>
          <div className="kpi-sub">{vencidas.length} faturas fora de prazo</div>
        </div>
        <div className="kpi">
          <div className="kpi-rotulo">A receber em 30 dias</div>
          <div className="kpi-valor">{eur(aReceber30)}</div>
          <div className="kpi-sub">{proximas.length} faturas vencem</div>
        </div>
        <div className="kpi">
          <div className="kpi-rotulo">Por faturar</div>
          <div className="kpi-valor">{eur(totalPorFaturar)}</div>
          <div className="kpi-sub">
            {porFaturar.length} serviços entregues{mediaGeral !== null ? ` · pagam em ${mediaGeral} d em média` : ""}
          </div>
        </div>
      </div>

      {emDivida > 0 && (
        <section className="cartao">
          <div className="cartao-cab">
            <h2>Antiguidade da dívida</h2>
            <div className="legenda">
              {escaloes.map((e) => (
                <span key={e.nome}>
                  <i style={{ background: e.cor }} /> {e.nome} · {eur(e.valor)}
                </span>
              ))}
            </div>
          </div>
          <div className="antiguidade" role="img" aria-label="Dívida por antiguidade">
            {escaloes
              .filter((e) => e.valor > 0)
              .map((e) => (
                <div key={e.nome} style={{ flex: e.valor, background: e.cor }} title={`${e.nome}: ${eur(e.valor)}`} />
              ))}
          </div>
        </section>
      )}

      <div className="fin-layout">
        <div className="fin-principal" style={{ display: "flex", flexDirection: "column", gap: 18 }}>
          <section className="cartao">
            <h2 style={{ marginBottom: 10 }}>Faturas por receber</h2>
            {abertas.length === 0 ? (
              <Vazio>Nenhuma fatura em dívida.</Vazio>
            ) : (
              <div className="tabela-wrap">
                <table className="responsiva">
                  <thead>
                    <tr>
                      <th>Fatura</th>
                      <th>Cliente</th>
                      <th>Emitida</th>
                      <th className="num">Em dívida</th>
                      <th>Estado</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {abertas.map((f) => (
                      <tr key={f.id}>
                        <td>
                          <strong>{f.numero}</strong>
                          <div className="muted small">{f.servicos} serviços</div>
                        </td>
                        <td data-label="Cliente">{f.cliente ?? "—"}</td>
                        <td className="col-opc">
                          {dataPt(f.data_emissao)}
                          <div className="muted small">{f.prazo_dias} dias</div>
                        </td>
                        <td className="num" data-label="Em dívida">
                          <strong>{eur(f.divida, 2)}</strong>
                          {f.recebido > 0 && <div className="muted small">de {eur(f.valor, 2)}</div>}
                        </td>
                        <td data-label="Estado">
                          <EstadoFatura f={f} />
                        </td>
                        <td className="col-fim">
                          <AcoesFatura f={f} empresa={u.empresaNome} hoje={hoje} />
                          <details className="menu-detalhe" style={{ marginTop: 6 }}>
                            <summary className="small muted">mais</summary>
                            <div className="detalhe-painel">
                              <ActionForm
                                action={apagarFatura.bind(null, f.id)}
                                submitLabel="Apagar fatura"
                                variante="perigo"
                                confirmar={`Apagar a fatura ${f.numero}? Os serviços voltam a "entregue" e os pagamentos registados são apagados.`}
                              >
                                <span className="small muted">Registada por engano? Os serviços voltam a ficar por faturar.</span>
                              </ActionForm>
                            </div>
                          </details>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="cartao">
            <h2 style={{ marginBottom: 4 }}>Por faturar</h2>
            <p className="muted small" style={{ marginBottom: 12 }}>
              Serviços entregues sem fatura. Regista aqui a fatura que emitiste no programa de faturação (o Rodagem não emite faturas certificadas).
            </p>
            {grupos.length === 0 ? (
              <Vazio>Tudo faturado.</Vazio>
            ) : (
              grupos.map((g) => (
                <details key={g.clienteId ?? "sem"} className="grupo-faturar" open={grupos.length <= 3}>
                  <summary>
                    <strong>{g.cliente}</strong>
                    <span className="muted small">
                      {g.servicos.length} serviços · {eur(g.total)}
                      {g.semPreco ? ` · ${g.semPreco} sem preço` : ""}
                    </span>
                  </summary>
                  <ActionForm action={emitirFatura} submitLabel="Registar fatura" limparAoGuardar>
                    <div className="checks" style={{ flexDirection: "column", gap: 2 }}>
                      {g.servicos.map((s) => (
                        <label key={s.id} className="check">
                          <input type="checkbox" name="servico_id" value={s.id} defaultChecked={g.servicos.length <= 10} />
                          <span>
                            <Link href={`/servicos/${s.id}`}>{referencia(s.numero)}</Link> · {s.origem} → {s.destino}{" "}
                            <span className="muted small">
                              {s.data_entrega ? `entregue ${dataPt(s.data_entrega)}` : ""}
                              {s.dias_desde !== null && s.dias_desde > 30 ? ` · há ${s.dias_desde} dias` : ""}
                            </span>{" "}
                            <strong>{s.preco !== null ? eur(s.preco, 2) : "sem preço"}</strong>
                          </span>
                        </label>
                      ))}
                    </div>
                    <div className="campos campos-3">
                      <label>
                        N.º da fatura
                        <input name="numero" required placeholder="FT 2026/123" />
                      </label>
                      <label>
                        Data
                        <input name="data_emissao" type="date" defaultValue={hoje} required />
                      </label>
                      <label>
                        Prazo (dias)
                        <input name="prazo_dias" type="number" min={0} max={365} defaultValue={g.prazo} />
                      </label>
                    </div>
                    <label>
                      Valor sem IVA (€) <span className="ajuda">vazio = soma dos serviços escolhidos</span>
                      <input name="valor" inputMode="decimal" placeholder={g.servicos.length <= 10 ? g.total.toFixed(2).replace(".", ",") : "soma dos escolhidos"} />
                    </label>
                  </ActionForm>
                </details>
              ))
            )}
          </section>
        </div>

        <aside className="fin-lateral">
          <section className="cartao">
            <h2 style={{ marginBottom: 10 }}>Por cliente</h2>
            {clientes.length === 0 ? (
              <Vazio>Sem faturas registadas.</Vazio>
            ) : (
              clientes.map((c) => (
                <div key={c.id} className="fin-linha" style={{ alignItems: "flex-start" }}>
                  <span>
                    <Link href={`/clientes/${c.id}`} style={{ color: "inherit" }}>
                      <strong>{c.nome}</strong>
                    </Link>
                    <div className="muted small">
                      prazo {c.prazo} d
                      {c.media_dias !== null && (
                        <>
                          {" · paga em "}
                          <span className={c.media_dias > c.prazo + 5 ? "texto-erro" : undefined}>{c.media_dias} d</span>
                        </>
                      )}
                    </div>
                  </span>
                  <span style={{ textAlign: "right" }}>
                    <strong>{eur(c.divida)}</strong>
                    {c.vencido > 0 && <div className="small texto-erro">{eur(c.vencido)} vencido</div>}
                  </span>
                </div>
              ))
            )}
          </section>

          {pagas.length > 0 && (
            <section className="cartao">
              <h2 style={{ marginBottom: 10 }}>Pagas recentemente</h2>
              {pagas.map((f) => (
                <div key={f.id} className="fin-linha">
                  <span>
                    {f.numero} <span className="muted small">· {f.cliente ?? "—"}</span>
                  </span>
                  <span className="small">
                    <strong>{eur(f.valor)}</strong> <span className="muted">{f.ultimo_recebimento ? dataPt(f.ultimo_recebimento) : ""}</span>
                  </span>
                </div>
              ))}
            </section>
          )}
        </aside>
      </div>
    </>
  );
}
