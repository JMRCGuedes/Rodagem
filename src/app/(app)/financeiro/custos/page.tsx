import Link from "next/link";
import type { Metadata } from "next";
import { requireFinanceiro } from "@/lib/auth";
import { query } from "@/lib/db";
import { dataPt, hojeLisboa } from "@/lib/formato";
import {
  CATEGORIAS_CUSTO,
  CATEGORIAS_FIXO,
  COR_CATEGORIA,
  eur,
  LISTA_CATEGORIAS_CUSTO,
  mesValido,
  num,
  type CategoriaCusto,
  type CategoriaFixo,
} from "@/modules/financeiro/comum";
import { contarPorConferir, fixosDoMes, listarCustos, listarFixos, totaisCustosMes } from "@/modules/financeiro/custos";
import { apagarCusto, conferirCusto, criarCusto } from "@/modules/financeiro/actions";
import { referencia } from "@/modules/servicos/estados";
import { ActionForm } from "@/components/ActionForm";
import { MesNav } from "@/components/financeiro/MesNav";
import { Topo, Vazio } from "@/components/ui";

export const metadata: Metadata = { title: "Custos" };

const UUID = /^[0-9a-f-]{36}$/;

export default async function Custos({
  searchParams,
}: {
  searchParams: Promise<{ mes?: string; categoria?: string; camiao?: string; conferir?: string }>;
}) {
  const u = await requireFinanceiro();
  const sp = await searchParams;
  const mes = mesValido(sp.mes);
  const categoria = sp.categoria && sp.categoria in CATEGORIAS_CUSTO ? sp.categoria : undefined;
  const veiculoId = sp.camiao && UUID.test(sp.camiao) ? sp.camiao : undefined;
  const porConferir = sp.conferir === "1";

  const [custos, totais, fixos, nConferir, veiculos, servicos] = await Promise.all([
    listarCustos(u.empresaId, { mes, categoria, veiculoId, porConferir }),
    totaisCustosMes(u.empresaId, mes),
    listarFixos(u.empresaId),
    contarPorConferir(u.empresaId),
    query<{ id: string; matricula: string }>("SELECT id, matricula FROM veiculos WHERE empresa_id=$1 AND estado <> 'inativo' ORDER BY matricula", [u.empresaId]),
    query<{ id: string; numero: number; origem: string; destino: string }>(
      `SELECT id, numero, origem, destino FROM servicos WHERE empresa_id=$1 AND estado <> 'cancelado'
        ORDER BY COALESCE(data_carga, criado_em) DESC LIMIT 40`,
      [u.empresaId]
    ),
  ]);

  const t = (c: string) => Number(totais.find((x) => x.categoria === c)?.total ?? 0);
  const variaveis = totais.reduce((s, x) => s + Number(x.total), 0);
  const fx = fixosDoMes(fixos, mes);
  const kpis = [
    { rotulo: "Custos variáveis", valor: eur(variaveis), sub: `+ ${eur(fx.total)} de custos fixos`, cor: "#0f172a" },
    { rotulo: "Combustível e AdBlue", valor: eur(t("combustivel") + t("adblue")), sub: variaveis ? `${Math.round(((t("combustivel") + t("adblue")) / variaveis) * 100)}% dos variáveis` : "—", cor: "#2453c7" },
    { rotulo: "Portagens", valor: eur(t("portagens")), sub: "Via Verde e estrangeiro", cor: "#7c5cd6" },
    { rotulo: "Manutenção e pneus", valor: eur(t("manutencao") + t("pneus")), sub: "reparações, revisões, pneus", cor: "#e8a317" },
  ];

  const filtroUrl = (c?: string) => {
    const p = new URLSearchParams({ mes });
    if (c) p.set("categoria", c);
    if (veiculoId) p.set("camiao", veiculoId);
    return `/financeiro/custos?${p}`;
  };

  return (
    <>
      <Topo
        sobretitulo="Financeiro"
        titulo="Custos"
        acoes={
          <>
            <MesNav base="/financeiro/custos" mes={mes} extra={{ categoria, camiao: veiculoId }} />
            <a href={`/api/export/custos?mes=${mes}`} className="btn btn-secundario">
              Exportar CSV
            </a>
          </>
        }
      />

      <div className="kpis">
        {kpis.map((k) => (
          <div key={k.rotulo} className="kpi">
            <div className="kpi-rotulo">
              <span className="ponto" style={{ background: k.cor }} aria-hidden="true" />
              {k.rotulo}
            </div>
            <div className="kpi-valor">{k.valor}</div>
            <div className="kpi-sub">{k.sub}</div>
          </div>
        ))}
      </div>

      <div className="fin-layout">
        <section className="cartao fin-principal">
          <div className="cartao-cab">
            <nav className="filtros" aria-label="Categoria" style={{ marginBottom: 0 }}>
              <Link href={filtroUrl()} className={`filtro${!categoria && !porConferir ? " ativo" : ""}`}>
                Todos
              </Link>
              {(["combustivel", "portagens", "manutencao", "pneus", "ajudas_custo", "multas"] as CategoriaCusto[]).map((c) => (
                <Link key={c} href={filtroUrl(c)} className={`filtro${categoria === c && !porConferir ? " ativo" : ""}`}>
                  {CATEGORIAS_CUSTO[c]}
                </Link>
              ))}
              {nConferir > 0 && (
                <Link href={`/financeiro/custos?mes=${mes}&conferir=1`} className={`filtro${porConferir ? " ativo" : ""}`}>
                  Por conferir <strong style={{ marginLeft: 6 }}>{nConferir}</strong>
                </Link>
              )}
            </nav>
            <form method="get" className="fin-filtro-camiao">
              <input type="hidden" name="mes" value={mes} />
              {categoria && <input type="hidden" name="categoria" value={categoria} />}
              <label className="sr-only" htmlFor="f-camiao">
                Camião
              </label>
              <select id="f-camiao" name="camiao" defaultValue={veiculoId ?? ""}>
                <option value="">Todos os camiões</option>
                {veiculos.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.matricula}
                  </option>
                ))}
              </select>
              <button type="submit" className="btn btn-secundario btn-pequeno">
                Filtrar
              </button>
            </form>
          </div>

          {porConferir && (
            <p className="alerta alerta-info" style={{ marginBottom: 12 }}>
              Abastecimentos registados pelos motoristas. Confere a foto do talão, corrige se for preciso e carrega em Conferido.
            </p>
          )}

          {custos.length === 0 ? (
            <Vazio>{porConferir ? "Nada por conferir." : "Sem custos neste mês."}</Vazio>
          ) : (
            <div className="tabela-wrap">
              <table className="responsiva">
                <thead>
                  <tr>
                    <th>Data</th>
                    <th>Camião</th>
                    <th>Categoria</th>
                    <th>Descrição</th>
                    <th>Origem</th>
                    <th className="num">Valor s/ IVA</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {custos.map((c) => {
                    const [bg, fg] = COR_CATEGORIA[c.categoria] ?? ["#f1f3f6", "#475569"];
                    return (
                      <tr key={c.id}>
                        <td className="mono small muted">{dataPt(c.data)}</td>
                        <td>
                          <strong>{c.matricula ?? "Geral"}</strong>
                        </td>
                        <td>
                          <span className="tag" style={{ background: bg, color: fg }}>
                            {CATEGORIAS_CUSTO[c.categoria as CategoriaCusto] ?? c.categoria}
                          </span>
                        </td>
                        <td>
                          {c.descricao ?? c.fornecedor ?? "—"}
                          <div className="muted small">
                            {[
                              c.litros ? `${num(Number(c.litros), 1)} l` : null,
                              c.km ? `${num(c.km)} km` : null,
                              c.servico_id && c.servico_numero ? referencia(c.servico_numero) : null,
                              c.pago_por === "motorista" ? "pago pelo motorista (reembolsar)" : null,
                            ]
                              .filter(Boolean)
                              .join(" · ")}
                          </div>
                        </td>
                        <td className="small col-opc">
                          {c.origem === "motorista" ? `${c.motorista ?? "Motorista"} · talão` : c.origem === "importado" ? "Importado" : "Manual"}
                          {!c.conferido && <span className="tag tag-aviso" style={{ marginLeft: 6 }}>por conferir</span>}
                          {c.anexo_id && (
                            <div>
                              <a href={`/api/anexos/${c.anexo_id}`} target="_blank" rel="noopener">
                                Ver recibo
                              </a>
                            </div>
                          )}
                        </td>
                        <td className="num col-fim">
                          <strong>{eur(Number(c.valor), 2)}</strong>
                          {Number(c.iva) > 0 && <div className="muted small">IVA {eur(Number(c.iva), 2)}</div>}
                        </td>
                        <td style={{ minWidth: 110 }}>
                          <details>
                            <summary className="small">{c.conferido ? "Editar" : "Conferir"}</summary>
                            <ActionForm action={conferirCusto.bind(null, c.id)} submitLabel={c.conferido ? "Guardar" : "Conferido"}>
                              <label>
                                Valor s/ IVA (€)
                                <input name="valor" defaultValue={c.valor} inputMode="decimal" required />
                              </label>
                              <label>
                                IVA (€)
                                <input name="iva" defaultValue={c.iva} inputMode="decimal" />
                              </label>
                              {c.litros !== null && (
                                <label>
                                  Litros
                                  <input name="litros" defaultValue={c.litros} inputMode="decimal" />
                                </label>
                              )}
                            </ActionForm>
                            <div style={{ marginTop: 8 }}>
                              <ActionForm action={apagarCusto.bind(null, c.id)} submitLabel="Apagar" variante="perigo" confirmar="Apagar este custo?">
                                {null}
                              </ActionForm>
                            </div>
                          </details>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <aside className="fin-lateral">
          <section className="cartao">
            <h2 style={{ marginBottom: 12 }}>Registar custo</h2>
            <ActionForm action={criarCusto} submitLabel="Guardar custo" limparAoGuardar>
              <div className="campos">
                <label>
                  Categoria
                  <select name="categoria" required defaultValue="">
                    <option value="" disabled>
                      Escolher…
                    </option>
                    {LISTA_CATEGORIAS_CUSTO.map((c) => (
                      <option key={c} value={c}>
                        {CATEGORIAS_CUSTO[c]}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Camião
                  <select name="veiculo_id" defaultValue={veiculoId ?? ""}>
                    <option value="">Geral (sem camião)</option>
                    {veiculos.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.matricula}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Data
                  <input name="data" type="date" defaultValue={hojeLisboa()} required />
                </label>
                <label>
                  Valor s/ IVA (€)
                  <input name="valor" inputMode="decimal" required placeholder="0,00" />
                </label>
                <label>
                  IVA (€)
                  <input name="iva" inputMode="decimal" placeholder="0,00" />
                </label>
                <label>
                  Fornecedor
                  <input name="fornecedor" placeholder="Galp, Via Verde, oficina…" />
                </label>
                <label className="campo-largo">
                  Descrição
                  <input name="descricao" />
                </label>
                <label className="campo-largo">
                  Serviço <span className="ajuda">opcional: o custo conta nessa viagem</span>
                  <select name="servico_id" defaultValue="">
                    <option value="">—</option>
                    {servicos.map((s) => (
                      <option key={s.id} value={s.id}>
                        {referencia(s.numero)} {s.origem} → {s.destino}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="campo-largo">
                  Recibo <span className="ajuda">foto ou PDF, até 5 MB</span>
                  <input name="recibo" type="file" accept="image/jpeg,image/png,image/webp,application/pdf" />
                </label>
              </div>
            </ActionForm>
          </section>

          {nConferir > 0 && !porConferir && (
            <section className="cartao fin-aviso">
              <strong>
                {nConferir} {nConferir === 1 ? "abastecimento" : "abastecimentos"} por conferir
              </strong>
              <p className="small">Registados pelos motoristas com foto do talão.</p>
              <Link href={`/financeiro/custos?mes=${mes}&conferir=1`} className="btn btn-secundario btn-pequeno">
                Conferir agora
              </Link>
            </section>
          )}

          <section className="cartao">
            <div className="cartao-cab" style={{ marginBottom: 6 }}>
              <h2>Custos fixos do mês</h2>
              <Link href="/financeiro/fixos" className="small">
                Gerir
              </Link>
            </div>
            {fx.total === 0 ? (
              <p className="muted small">
                Ainda sem custos fixos. <Link href="/financeiro/fixos">Adicionar leasing, salários, seguros…</Link>
              </p>
            ) : (
              <>
                {[...fx.porCategoria.entries()].map(([c, v]) => (
                  <div key={c} className="fin-linha">
                    <span className="muted">{CATEGORIAS_FIXO[c as CategoriaFixo] ?? c}</span>
                    <strong>{eur(v)}</strong>
                  </div>
                ))}
                <div className="fin-linha fin-total">
                  <span>Total</span>
                  <strong>{eur(fx.total)}</strong>
                </div>
              </>
            )}
          </section>
        </aside>
      </div>
    </>
  );
}
