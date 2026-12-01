import type { Metadata } from "next";
import { requireMotorista } from "@/lib/auth";
import { query } from "@/lib/db";
import { diasAte } from "@/lib/formato";
import { estadoDescargas } from "@/modules/tacografo/queries";
import { Topo, ValidadeTag } from "@/components/ui";

export const metadata: Metadata = { title: "Os meus documentos" };

type Doc = { id: string; tipo: string; numero: string | null; data_validade: string | null; dono: string };

/** #15 — validade dos documentos do motorista e do camião que conduz. */
export default async function Documentos() {
  const u = await requireMotorista();
  const [meus, camiao, descargas] = await Promise.all([
    query<Doc>(
      `SELECT id, tipo, numero, data_validade, 'eu' AS dono FROM documentos
        WHERE empresa_id=$1 AND motorista_id=$2 ORDER BY data_validade NULLS LAST`,
      [u.empresaId, u.motoristaId]
    ),
    query<Doc>(
      `SELECT d.id, d.tipo, d.numero, d.data_validade, v.matricula AS dono
         FROM documentos d JOIN veiculos v ON v.id = d.veiculo_id
        WHERE d.empresa_id=$1 AND v.motorista_habitual_id=$2 AND v.estado <> 'inativo'
        ORDER BY v.matricula, d.data_validade NULLS LAST`,
      [u.empresaId, u.motoristaId]
    ),
    estadoDescargas(u.empresaId),
  ]);
  const cartao = descargas.find((t) => t.origem === "cartao" && t.id === u.motoristaId);
  const problemas = [...meus, ...camiao].filter((d) => d.data_validade && diasAte(d.data_validade) <= 30).length;

  const Lista = ({ docs }: { docs: Doc[] }) => (
    <>
      {docs.map((d) => (
        <div key={d.id} className="fin-linha">
          <span>
            <strong>{d.tipo}</strong>
            {d.numero && <div className="muted small">{d.numero}</div>}
          </span>
          <ValidadeTag data={d.data_validade} />
        </div>
      ))}
    </>
  );
  const camioes = [...new Set(camiao.map((d) => d.dono))];

  return (
    <div className="motorista">
      <Topo titulo="Os meus documentos" subtitulo={problemas ? `${problemas} a tratar nos próximos 30 dias.` : "Tudo em dia."} />

      <section className="cartao">
        <h2 style={{ marginBottom: 6 }}>Pessoais</h2>
        {meus.length ? <Lista docs={meus} /> : <p className="vazio">O escritório ainda não registou os teus documentos.</p>}
        {cartao && (
          <div className="fin-linha">
            <span>
              <strong>Descarga do cartão de condutor</strong>
              <div className="muted small">obrigatória de 28 em 28 dias</div>
            </span>
            {cartao.ultima ? <ValidadeTag data={cartao.proxima} /> : <span className="tag tag-erro">sem registo</span>}
          </div>
        )}
      </section>

      {camioes.map((m) => (
        <section key={m} className="cartao">
          <h2 style={{ marginBottom: 6 }}>Camião {m}</h2>
          <Lista docs={camiao.filter((d) => d.dono === m)} />
        </section>
      ))}

      <p className="small muted" style={{ textAlign: "center" }}>
        Algo errado ou a renovar? Fala com o escritório.
      </p>
    </div>
  );
}
