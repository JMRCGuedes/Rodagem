import Link from "next/link";
import type { Metadata } from "next";
import { requireMotorista } from "@/lib/auth";
import { query } from "@/lib/db";
import { hojeLisboa } from "@/lib/formato";
import { diaLisboa, numeroSemana, rotuloDia, segundaFeira, somarDiasISO } from "@/lib/datas";
import { referencia, type EstadoServico } from "@/modules/servicos/estados";
import { AvisoNovos } from "@/components/motorista/AvisoNovos";
import { EstadoTag, Topo } from "@/components/ui";

export const metadata: Metadata = { title: "A minha semana" };

type Linha = {
  id: string;
  numero: number;
  origem: string;
  destino: string;
  data_carga: Date | null;
  data_entrega: Date | null;
  estado: EstadoServico;
  matricula: string | null;
  reboque: string | null;
  visto_motorista_em: Date | null;
};

const hora = (d: Date | null) =>
  d ? new Intl.DateTimeFormat("pt-PT", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Lisbon" }).format(new Date(d)) : null;

/** #15 — os serviços do motorista de segunda a domingo, com confirmação de que viu os novos. */
export default async function Semana({ searchParams }: { searchParams: Promise<{ semana?: string }> }) {
  const u = await requireMotorista();
  const sp = await searchParams;
  const hoje = hojeLisboa();
  const inicio = segundaFeira(sp.semana && /^\d{4}-\d{2}-\d{2}$/.test(sp.semana) ? sp.semana : hoje);
  const fim = somarDiasISO(inicio, 7);

  const [servicos, semData, contagem] = await Promise.all([
    query<Linha>(
      `SELECT s.id, s.numero, s.origem, s.destino, s.data_carga, s.data_entrega, s.estado, s.visto_motorista_em,
              t.matricula, r.matricula AS reboque
         FROM servicos s
         LEFT JOIN veiculos t ON t.id = s.trator_id
         LEFT JOIN veiculos r ON r.id = s.reboque_id
        WHERE s.empresa_id=$1 AND s.motorista_id=$2 AND s.estado <> 'cancelado' AND s.data_carga IS NOT NULL
          AND (s.data_carga AT TIME ZONE 'Europe/Lisbon')::date < $4::date
          AND (COALESCE(s.data_entrega, s.data_carga) AT TIME ZONE 'Europe/Lisbon')::date >= $3::date
        ORDER BY s.data_carga`,
      [u.empresaId, u.motoristaId, inicio, fim]
    ),
    query<Pick<Linha, "id" | "numero" | "origem" | "destino">>(
      `SELECT id, numero, origem, destino FROM servicos
        WHERE empresa_id=$1 AND motorista_id=$2 AND estado IN ('planeado','em_curso') AND data_carga IS NULL`,
      [u.empresaId, u.motoristaId]
    ),
    query<{ n: number }>(
      `SELECT count(*)::int AS n FROM servicos
        WHERE empresa_id=$1 AND motorista_id=$2 AND estado IN ('planeado','em_curso') AND visto_motorista_em IS NULL`,
      [u.empresaId, u.motoristaId]
    ),
  ]);
  const porVer = contagem[0]?.n ?? 0;

  const dias = Array.from({ length: 7 }, (_, i) => somarDiasISO(inicio, i));
  const doDia = (dia: string) =>
    servicos.filter((s) => {
      const a = diaLisboa(s.data_carga!);
      const b = s.data_entrega ? diaLisboa(s.data_entrega) : a;
      return a <= dia && b >= dia;
    });
  const r0 = rotuloDia(inicio);
  const r6 = rotuloDia(somarDiasISO(inicio, 6));

  return (
    <div className="motorista">
      <Topo
        sobretitulo={`Semana ${numeroSemana(inicio)} · ${r0.dia} ${r0.mes} a ${r6.dia} ${r6.mes}`}
        titulo="A minha semana"
        acoes={
          <div className="acoes">
            <Link className="btn btn-secundario btn-pequeno" href={`/motorista/semana?semana=${somarDiasISO(inicio, -7)}`} aria-label="Semana anterior">
              ‹
            </Link>
            {inicio !== segundaFeira(hoje) && (
              <Link className="btn btn-secundario btn-pequeno" href="/motorista/semana">
                Esta semana
              </Link>
            )}
            <Link className="btn btn-secundario btn-pequeno" href={`/motorista/semana?semana=${somarDiasISO(inicio, 7)}`} aria-label="Semana seguinte">
              ›
            </Link>
          </div>
        }
      />

      {porVer > 0 && <AvisoNovos n={porVer} />}

      <section className="cartao">
        {dias.map((dia) => {
          const lista = doDia(dia);
          const r = rotuloDia(dia);
          return (
            <div key={dia} className={`semana-dia${dia === hoje ? " hoje" : ""}`}>
              <h3>
                <span style={{ textTransform: "capitalize" }}>
                  {r.semana} {r.dia} {r.mes}
                  {dia === hoje ? " · hoje" : ""}
                </span>
                {lista.length === 0 && <span className="muted small">livre</span>}
              </h3>
              {lista.map((s) => {
                const carga = diaLisboa(s.data_carga!) === dia;
                const entrega = s.data_entrega !== null && diaLisboa(s.data_entrega) === dia;
                const novo = !s.visto_motorista_em && (s.estado === "planeado" || s.estado === "em_curso");
                return (
                  <Link key={s.id} href={`/motorista/${s.id}`} className={`servico-mini${novo ? " novo" : ""}`}>
                    <div className="cartao-cab" style={{ marginBottom: 2 }}>
                      <span className="muted small">
                        {referencia(s.numero)}
                        {novo && <strong style={{ color: "var(--accent)" }}> · novo</strong>}
                      </span>
                      <EstadoTag estado={s.estado} />
                    </div>
                    <strong>
                      {s.origem} → {s.destino}
                    </strong>
                    <div className="small muted">
                      {carga && `Carga ${hora(s.data_carga)}`}
                      {carga && entrega && " · "}
                      {entrega && `Entrega ${hora(s.data_entrega)}`}
                      {!carga && !entrega && "Em viagem"}
                      {s.matricula && ` · ${s.matricula}${s.reboque ? ` + ${s.reboque}` : ""}`}
                    </div>
                  </Link>
                );
              })}
            </div>
          );
        })}
      </section>

      {semData.length > 0 && (
        <section className="cartao">
          <h2 style={{ marginBottom: 6 }}>Sem data marcada</h2>
          {semData.map((s) => (
            <Link key={s.id} href={`/motorista/${s.id}`} className="servico-mini">
              <span className="muted small">{referencia(s.numero)}</span>{" "}
              <strong>
                {s.origem} → {s.destino}
              </strong>
            </Link>
          ))}
        </section>
      )}
    </div>
  );
}
