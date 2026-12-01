import type { Metadata } from "next";
import { requireFinanceiro } from "@/lib/auth";
import { query } from "@/lib/db";
import { dataPt, hojeLisboa } from "@/lib/formato";
import { CATEGORIAS_FIXO, eur, fixoNoMes, LISTA_CATEGORIAS_FIXO, mesAtual, type CategoriaFixo } from "@/modules/financeiro/comum";
import { listarFixos } from "@/modules/financeiro/custos";
import { apagarFixo, criarFixo, terminarFixo } from "@/modules/financeiro/actions";
import { ActionForm } from "@/components/ActionForm";
import { Topo, Vazio } from "@/components/ui";

export const metadata: Metadata = { title: "Custos fixos" };

/** Leasing, salários, seguros… introduzidos uma vez e contados em cada mês em que estão ativos. */
export default async function Fixos() {
  const u = await requireFinanceiro();
  const [fixos, veiculos] = await Promise.all([
    listarFixos(u.empresaId),
    query<{ id: string; matricula: string }>("SELECT id, matricula FROM veiculos WHERE empresa_id=$1 AND estado <> 'inativo' ORDER BY matricula", [u.empresaId]),
  ]);
  const mes = mesAtual();
  const hoje = hojeLisboa();
  const totalMes = fixos.reduce((s, f) => s + fixoNoMes(f, mes), 0);

  return (
    <>
      <Topo
        titulo="Custos fixos mensais"
        subtitulo={`Ativos este mês: ${eur(totalMes)}. Entram na rentabilidade de cada camião; os gerais (sem camião) só no total da empresa.`}
        migalhas={[{ href: "/financeiro/custos", label: "Custos" }]}
      />
      <div className="fin-layout">
        <section className="cartao fin-principal">
          {fixos.length === 0 ? (
            <Vazio>Ainda sem custos fixos.</Vazio>
          ) : (
            <div className="tabela-wrap">
              <table className="responsiva">
                <thead>
                  <tr>
                    <th>Camião</th>
                    <th>Categoria</th>
                    <th>Período</th>
                    <th className="num">Por mês</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {fixos.map((f) => {
                    const ativo = !f.fim || f.fim >= hoje;
                    return (
                      <tr key={f.id} style={ativo ? undefined : { opacity: 0.55 }}>
                        <td>
                          <strong>{f.matricula ?? "Geral"}</strong>
                        </td>
                        <td>
                          {CATEGORIAS_FIXO[f.categoria as CategoriaFixo] ?? f.categoria}
                          {f.descricao && <div className="muted small">{f.descricao}</div>}
                        </td>
                        <td className="small" data-label="Desde">
                          {dataPt(f.inicio)}
                          {f.fim ? ` a ${dataPt(f.fim)}` : " · em curso"}
                        </td>
                        <td className="num col-fim">
                          <strong>{eur(Number(f.valor_mensal), 2)}</strong>
                        </td>
                        <td style={{ minWidth: 110 }}>
                          <details>
                            <summary className="small">Gerir</summary>
                            {ativo && (
                              <ActionForm action={terminarFixo.bind(null, f.id)} submitLabel="Terminar" variante="secundario">
                                <label>
                                  Último dia
                                  <input name="fim" type="date" defaultValue={hoje} required />
                                </label>
                              </ActionForm>
                            )}
                            <div style={{ marginTop: 8 }}>
                              <ActionForm
                                action={apagarFixo.bind(null, f.id)}
                                submitLabel="Apagar"
                                variante="perigo"
                                confirmar="Apagar? Desaparece também dos meses passados. Para manter o histórico usa Terminar."
                              >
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
            <h2 style={{ marginBottom: 12 }}>Novo custo fixo</h2>
            <ActionForm action={criarFixo} submitLabel="Guardar" limparAoGuardar>
              <div className="campos">
                <label>
                  Categoria
                  <select name="categoria" required defaultValue="">
                    <option value="" disabled>
                      Escolher…
                    </option>
                    {LISTA_CATEGORIAS_FIXO.map((c) => (
                      <option key={c} value={c}>
                        {CATEGORIAS_FIXO[c]}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Camião
                  <select name="veiculo_id" defaultValue="">
                    <option value="">Geral da empresa</option>
                    {veiculos.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.matricula}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Valor por mês (€)
                  <input name="valor_mensal" inputMode="decimal" required placeholder="0,00" />
                </label>
                <label>
                  Desde
                  <input name="inicio" type="date" defaultValue={`${mes}-01`} required />
                </label>
                <label>
                  Até <span className="ajuda">opcional</span>
                  <input name="fim" type="date" />
                </label>
                <label>
                  Descrição
                  <input name="descricao" placeholder="Ex.: leasing BCP até 2028" />
                </label>
              </div>
            </ActionForm>
            <p className="small muted" style={{ marginTop: 10 }}>
              Anuais (seguro, IUC): divide por 12. Salário do motorista: põe no camião que ele conduz.
            </p>
          </section>
        </aside>
      </div>
    </>
  );
}
