import type { Metadata } from "next";
import { requireMotorista } from "@/lib/auth";
import { query } from "@/lib/db";
import { dataPt, hojeLisboa } from "@/lib/formato";
import { iaConfigurada } from "@/lib/ia";
import { lerTalaoIA, registarAbastecimento } from "@/modules/motorista/actions";
import { FormAbastecer } from "@/components/motorista/FormAbastecer";
import { Topo } from "@/components/ui";

export const metadata: Metadata = { title: "Abastecer" };

/** #10 — o motorista regista o abastecimento com a foto do talão. */
export default async function Abastecer({ searchParams }: { searchParams: Promise<{ ok?: string }> }) {
  const u = await requireMotorista();
  const { ok } = await searchParams;
  const [veiculos, recentes] = await Promise.all([
    query<{ id: string; matricula: string; ultimo_km: number | null; habitual: boolean }>(
      `SELECT v.id, v.matricula, v.motorista_habitual_id = $2 AS habitual,
              (SELECT max(c.km) FROM custos c WHERE c.veiculo_id = v.id AND c.km IS NOT NULL) AS ultimo_km
         FROM veiculos v
        WHERE v.empresa_id=$1 AND v.tipo IN ('trator','rigido') AND v.estado <> 'inativo'
          AND (v.motorista_habitual_id=$2
               OR EXISTS (SELECT 1 FROM servicos s WHERE s.trator_id=v.id AND s.motorista_id=$2 AND s.estado IN ('planeado','em_curso')))
        ORDER BY EXISTS (SELECT 1 FROM servicos s WHERE s.trator_id=v.id AND s.motorista_id=$2 AND s.estado='em_curso') DESC,
                 (v.motorista_habitual_id = $2) DESC, v.matricula`,
      [u.empresaId, u.motoristaId]
    ),
    query<{ id: string; data: string; litros: string | null; valor: string; iva: string; matricula: string | null; conferido: boolean; anexo_id: string | null }>(
      `SELECT c.id, c.data, c.litros, c.valor, c.iva, v.matricula, c.conferido, c.anexo_id
         FROM custos c LEFT JOIN veiculos v ON v.id = c.veiculo_id
        WHERE c.empresa_id=$1 AND c.motorista_id=$2 AND c.origem='motorista'
        ORDER BY c.data DESC, c.criado_em DESC LIMIT 6`,
      [u.empresaId, u.motoristaId]
    ),
  ]);

  return (
    <div className="motorista">
      <Topo titulo="Abastecer" subtitulo="Regista cada abastecimento com a foto do talão." />
      {ok && (
        <p className="alerta alerta-ok" role="status">
          Abastecimento guardado. Obrigado!
        </p>
      )}
      {veiculos.length === 0 ? (
        <section className="cartao">
          <p className="vazio">Não tens camião atribuído. Pede ao escritório para te pôr como motorista habitual de um camião.</p>
        </section>
      ) : (
        <section className="cartao">
          <FormAbastecer
            action={registarAbastecimento}
            lerTalao={lerTalaoIA}
            iaLigada={iaConfigurada()}
            hoje={hojeLisboa()}
            veiculos={veiculos.map((v) => ({ id: v.id, matricula: v.matricula, ultimoKm: v.ultimo_km }))}
          />
        </section>
      )}

      {recentes.length > 0 && (
        <section className="cartao">
          <h2 style={{ marginBottom: 8 }}>Os meus últimos abastecimentos</h2>
          {recentes.map((r) => (
            <div key={r.id} className="fin-linha">
              <span>
                {dataPt(r.data)} · {r.matricula ?? "—"}
                {r.litros ? ` · ${Number(r.litros).toLocaleString("pt-PT")} l` : ""}
                {r.anexo_id ? "" : " · sem foto"}
              </span>
              <span>
                <strong>{(Number(r.valor) + Number(r.iva)).toLocaleString("pt-PT", { style: "currency", currency: "EUR" })}</strong>{" "}
                {r.conferido ? <span className="tag tag-ok">conferido</span> : <span className="tag tag-neutro">enviado</span>}
              </span>
            </div>
          ))}
        </section>
      )}
    </div>
  );
}
