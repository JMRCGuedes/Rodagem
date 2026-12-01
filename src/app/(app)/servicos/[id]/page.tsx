import Link from "next/link";
import { notFound } from "next/navigation";
import { requireEscritorio } from "@/lib/auth";
import { podeVerFinanceiro } from "@/lib/perfis";
import { query } from "@/lib/db";
import { dataHoraPt, dataPt, euros, numeroPt } from "@/lib/formato";
import { eventosServico, obterServico } from "@/modules/servicos/queries";
import { ACAO_TRANSICAO, referencia, TRANSICOES } from "@/modules/servicos/estados";
import { adicionarNota, apagarServico, atribuirServico, atualizarServico, mudarEstado } from "@/modules/servicos/actions";
import { TIPOS_VEICULO, type TipoVeiculo } from "@/modules/frota/queries";
import { ActionForm } from "@/components/ActionForm";
import { EstadoTag, Topo } from "@/components/ui";
import { CamposServico } from "../campos";
import { Fotos } from "@/components/Fotos";
import { CARROCARIAS, type Carrocaria } from "@/lib/carrocaria";

const ROTULO_EVENTO: Record<string, string> = {
  estado: "Estado",
  carga: "Carga",
  entrega: "Entrega",
  incidente: "Incidente",
  atraso: "Atraso",
  nota: "Nota",
};

export default async function ServicoDetalhe({ params }: { params: Promise<{ id: string }> }) {
  const u = await requireEscritorio();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const s = await obterServico(u.empresaId, id);
  if (!s) notFound();

  const [eventos, veiculos, motoristas, clientes, fotos] = await Promise.all([
    eventosServico(u.empresaId, id),
    query<{ id: string; matricula: string; tipo: TipoVeiculo; estado: string }>(
      "SELECT id, matricula, tipo, estado FROM veiculos WHERE empresa_id=$1 AND estado <> 'inativo' ORDER BY matricula",
      [u.empresaId]
    ),
    query<{ id: string; nome: string }>("SELECT id, nome FROM motoristas WHERE empresa_id=$1 AND ativo ORDER BY nome", [u.empresaId]),
    query<{ id: string; nome: string }>("SELECT id, nome FROM clientes WHERE empresa_id=$1 ORDER BY nome", [u.empresaId]),
    query<{ id: string }>("SELECT id FROM anexos WHERE empresa_id=$1 AND servico_id=$2 ORDER BY criado_em", [u.empresaId, id]),
  ]);
  // #13 — situação de faturação e pagamento (só para quem vê o financeiro).
  const fatura =
    s.fatura_id && podeVerFinanceiro(u)
      ? (
          await query<{ numero: string; data_emissao: string; data_vencimento: string; valor: string; recebido: string; dias: number }>(
            `SELECT f.numero, f.data_emissao, f.data_vencimento, f.valor,
                    COALESCE((SELECT sum(valor) FROM recebimentos WHERE fatura_id=f.id), 0) AS recebido,
                    (f.data_vencimento - (now() AT TIME ZONE 'Europe/Lisbon')::date)::int AS dias
               FROM faturas f WHERE f.empresa_id=$1 AND f.id=$2`,
            [u.empresaId, s.fatura_id]
          )
        )[0]
      : undefined;
  const pago = fatura ? Number(fatura.recebido) >= Number(fatura.valor) : false;
  const motores = veiculos.filter((v) => v.tipo !== "reboque");
  const reboques = veiculos.filter((v) => v.tipo === "reboque");
  const fechado = s.estado === "faturado" || s.estado === "cancelado";

  return (
    <>
      <Topo
        titulo={
          <>
            <span className="mono">{referencia(s.numero)}</span> <EstadoTag estado={s.estado} />
          </>
        }
        subtitulo={s.cliente ?? "Sem cliente"}
        migalhas={[{ href: "/servicos", label: "Serviços" }]}
        acoes={TRANSICOES[s.estado].map((novo) => (
          <ActionForm
            key={novo}
            action={mudarEstado.bind(null, id, novo)}
            submitLabel={ACAO_TRANSICAO[novo] ?? novo}
            variante={novo === "cancelado" || novo === "pedido" ? "secundario" : "primario"}
            confirmar={novo === "cancelado" ? "Cancelar este serviço?" : undefined}
            className="form-inline"
          >
            {null}
          </ActionForm>
        ))}
      />

      <div className="grelha-2">
        <section className="cartao">
          <div className="rota" style={{ marginBottom: 12 }}>
            <span>{s.origem}</span>
            <span className="seta">→</span>
            <span>{s.destino}</span>
          </div>
          <dl className="dl">
            <dt>Carga</dt>
            <dd>{dataHoraPt(s.data_carga)}</dd>
            <dt>Entrega</dt>
            <dd>{dataHoraPt(s.data_entrega)}</dd>
            <dt>Mercadoria</dt>
            <dd>
              {s.descricao_carga ?? "—"}
              {s.peso_kg && ` · ${numeroPt(s.peso_kg, " kg")}`}
            </dd>
            <dt>Preço</dt>
            <dd>{euros(s.preco)}</dd>
            {podeVerFinanceiro(u) && (s.estado === "entregue" || s.estado === "faturado") && (
              <>
                <dt>Faturação</dt>
                <dd>
                  {fatura ? (
                    <>
                      Fatura <strong>{fatura.numero}</strong> de {dataPt(fatura.data_emissao)} ·{" "}
                      {pago ? (
                        <span className="tag tag-ok">paga</span>
                      ) : fatura.dias < 0 ? (
                        <span className="tag tag-erro">vencida há {-fatura.dias} dias</span>
                      ) : (
                        <span className="tag tag-neutro">vence {dataPt(fatura.data_vencimento)}</span>
                      )}{" "}
                      <Link href="/financeiro/receber" className="small">
                        Contas a receber
                      </Link>
                    </>
                  ) : (
                    <>
                      <span className="tag tag-aviso">por faturar</span>{" "}
                      <Link href="/financeiro/receber" className="small">
                        Registar fatura
                      </Link>
                    </>
                  )}
                </dd>
              </>
            )}
            {(s.morada_carga || s.contacto_carga) && (
              <>
                <dt>Local de carga</dt>
                <dd>{[s.morada_carga, s.contacto_carga].filter(Boolean).join(" · ")}</dd>
              </>
            )}
            {(s.morada_entrega || s.contacto_entrega) && (
              <>
                <dt>Local de entrega</dt>
                <dd>{[s.morada_entrega, s.contacto_entrega].filter(Boolean).join(" · ")}</dd>
              </>
            )}
            {s.referencia_cliente && (
              <>
                <dt>Ref. cliente</dt>
                <dd>{s.referencia_cliente}</dd>
              </>
            )}
            {s.carrocaria && (
              <>
                <dt>Carroçaria</dt>
                <dd>{CARROCARIAS[s.carrocaria as Carrocaria] ?? s.carrocaria}</dd>
              </>
            )}
            {s.notas && (
              <>
                <dt>Notas</dt>
                <dd>{s.notas}</dd>
              </>
            )}
          </dl>
        </section>

        <section className="cartao">
          <h2 style={{ marginBottom: 12 }}>Camião e motorista</h2>
          <dl className="dl" style={{ marginBottom: 14 }}>
            <dt>Veículo</dt>
            <dd>{s.trator_id ? <Link href={`/frota/${s.trator_id}`} className="mono">{s.trator}</Link> : <span className="muted">por atribuir</span>}</dd>
            <dt>Reboque</dt>
            <dd>{s.reboque_id ? <Link href={`/frota/${s.reboque_id}`} className="mono">{s.reboque}</Link> : "—"}</dd>
            <dt>Motorista</dt>
            <dd>
              {s.motorista_id ? <Link href={`/motoristas/${s.motorista_id}`}>{s.motorista}</Link> : <span className="muted">por atribuir</span>}
              {s.motorista_id && (s.estado === "planeado" || s.estado === "em_curso") && (
                <div className="small muted">
                  {s.visto_motorista_em ? `viu às ${dataHoraPt(s.visto_motorista_em)}` : "ainda não confirmou que viu"}
                </div>
              )}
            </dd>
          </dl>
          {!fechado && (
            <details open={!s.trator_id || !s.motorista_id}>
              <summary>{s.trator_id || s.motorista_id ? "Alterar atribuição" : "Atribuir"}</summary>
              <ActionForm action={atribuirServico.bind(null, id)} submitLabel="Guardar atribuição">
                <div className="campos">
                  <label>
                    Trator / rígido
                    <select name="trator_id" defaultValue={s.trator_id ?? ""}>
                      <option value="">—</option>
                      {motores.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.matricula} · {TIPOS_VEICULO[v.tipo]}
                          {v.estado === "oficina" ? " (na oficina)" : ""}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Reboque
                    <select name="reboque_id" defaultValue={s.reboque_id ?? ""}>
                      <option value="">—</option>
                      {reboques.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.matricula}
                          {v.estado === "oficina" ? " (na oficina)" : ""}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="campo-largo">
                    Motorista
                    <select name="motorista_id" defaultValue={s.motorista_id ?? ""}>
                      <option value="">—</option>
                      {motoristas.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.nome}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="check campo-largo">
                    <input type="checkbox" name="confirmar_avisos" value="sim" /> Atribuir mesmo assim, se houver avisos
                  </label>
                </div>
              </ActionForm>
            </details>
          )}
        </section>
      </div>

      <div className="grelha-2" style={{ marginTop: 16 }}>
        <section className="cartao">
          <h2 style={{ marginBottom: 14 }}>Histórico</h2>
          {fotos.length > 0 && (
            <div style={{ marginBottom: 16 }}>
              <h3 style={{ marginBottom: 8 }}>Guia de transporte</h3>
              <Fotos ids={fotos.map((f) => f.id)} />
            </div>
          )}
          {eventos.length === 0 ? (
            <p className="muted small">Sem eventos.</p>
          ) : (
            <ol className="linha-tempo">
              {eventos.map((e) => (
                <li key={e.id} className={`ev-${e.tipo}`}>
                  <div className="small muted">
                    {dataHoraPt(e.ocorrido_em)} · {ROTULO_EVENTO[e.tipo] ?? e.tipo}
                    {e.utilizador && ` · ${e.utilizador}`}
                  </div>
                  <div>
                    {e.descricao}
                    {e.local && <span className="muted"> · {e.local}</span>}
                  </div>
                </li>
              ))}
            </ol>
          )}
          <details style={{ marginTop: 10 }}>
            <summary>+ Adicionar nota</summary>
            <ActionForm action={adicionarNota.bind(null, id)} submitLabel="Adicionar nota">
              <label>
                Nota
                <textarea name="descricao" required />
              </label>
            </ActionForm>
          </details>
        </section>

        <section className="cartao">
          <details>
            <summary>Editar dados do serviço</summary>
            <ActionForm action={atualizarServico.bind(null, id)} submitLabel="Guardar alterações">
              <CamposServico s={s} clientes={clientes} />
            </ActionForm>
          </details>
          {(s.estado === "pedido" || s.estado === "cancelado") && (
            <div style={{ marginTop: 16, borderTop: "1px solid var(--line)", paddingTop: 14 }}>
              <ActionForm
                action={apagarServico.bind(null, id)}
                submitLabel="Apagar serviço"
                variante="perigo"
                confirmar={`Apagar ${referencia(s.numero)}?`}
              >
                {null}
              </ActionForm>
            </div>
          )}
        </section>
      </div>
    </>
  );
}
