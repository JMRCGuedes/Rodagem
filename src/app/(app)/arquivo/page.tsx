import Link from "next/link";
import type { Metadata } from "next";
import { requireEscritorio } from "@/lib/auth";
import { eGerente } from "@/lib/perfis";
import { caminhoDe, ErroOneDrive, itemPartilhado, listarPasta, obterLigacao, pesquisarPartilhado, type Item } from "@/modules/onedrive/graph";
import { ListaItens } from "@/components/onedrive/ListaItens";
import { Topo } from "@/components/ui";

export const metadata: Metadata = { title: "Arquivo" };

/** Caminho do item relativo à pasta partilhada, p.ex. ["Seguros", "2026"]. */
function relativo(caminho: string, raiz: string) {
  const r = caminho.slice(raiz.replace(/\/+$/, "").length).replace(/^\/+/, "");
  return r ? r.split("/") : [];
}

/** Arquivo: a pasta do OneDrive da empresa, aberta a todo o escritório sem precisar da conta Microsoft. */
export default async function Arquivo({ searchParams }: { searchParams: Promise<{ pasta?: string; q?: string }> }) {
  const u = await requireEscritorio();
  const sp = await searchParams;
  const l = await obterLigacao(u.empresaId);
  const gerente = eGerente(u);

  if (!l || !l.pasta_id || !l.pasta_caminho) {
    return (
      <>
        <Topo titulo="Arquivo" subtitulo="Documentos da empresa guardados no OneDrive." />
        <section className="cartao">
          <p className="vazio">
            {!l ? "O OneDrive ainda não está ligado." : "Falta escolher a pasta do OneDrive a partilhar."}{" "}
            {gerente ? (
              <Link href="/arquivo/configurar">{!l ? "Ligar o OneDrive" : "Escolher a pasta"}</Link>
            ) : (
              "Pede ao gerente para o configurar."
            )}
          </p>
        </section>
      </>
    );
  }

  const q = sp.q?.trim().slice(0, 100) ?? "";
  let pasta: (Item & { raiz?: boolean }) | null = null;
  let itens: Item[] = [];
  let erro: string | null = null;
  try {
    if (q) {
      itens = await pesquisarPartilhado(u.empresaId, l, q);
    } else {
      pasta = await itemPartilhado(u.empresaId, sp.pasta || "inicio", l);
      if (!pasta.pasta) pasta = await itemPartilhado(u.empresaId, "inicio", l);
      itens = await listarPasta(u.empresaId, pasta.id);
    }
  } catch (e) {
    if (!(e instanceof ErroOneDrive)) throw e;
    erro = e.expirou || l.erro ? "A ligação ao OneDrive expirou." : e.message;
  }

  const naRaiz = !pasta || pasta.id === l.pasta_id;
  const segmentos = pasta && !naRaiz ? relativo(caminhoDe(pasta), l.pasta_caminho) : [];
  const href = (id: string) => (id === l.pasta_id ? "/arquivo" : `/arquivo?pasta=${encodeURIComponent(id)}`);
  const pastas = itens.filter((i) => i.pasta).length;

  return (
    <>
      <Topo
        sobretitulo={`OneDrive · ${l.pasta_nome ?? ""}`}
        titulo="Arquivo"
        acoes={
          gerente ? (
            <Link href="/arquivo/configurar" className="btn btn-secundario">
              Configurar
            </Link>
          ) : undefined
        }
      />

      <section className="cartao">
        <form className="od-pesquisa" action="/arquivo" role="search">
          <input name="q" type="search" defaultValue={q} placeholder="Procurar em todo o arquivo (nome ou conteúdo)" aria-label="Procurar" />
          <button className="btn btn-secundario" type="submit">
            Procurar
          </button>
        </form>

        {q ? (
          <div className="od-migalhas">
            <Link href="/arquivo">‹ Arquivo</Link>
            <span className="muted">
              · {itens.length} {itens.length === 1 ? "resultado" : "resultados"} para “{q}”
            </span>
          </div>
        ) : (
          <div className="od-migalhas" aria-label="Localização">
            {naRaiz ? <strong>{l.pasta_nome}</strong> : <Link href="/arquivo">{l.pasta_nome}</Link>}
            {segmentos.map((s, i) => (
              <span key={i}>
                <span className="muted"> / </span>
                {i === segmentos.length - 1 ? <strong>{s}</strong> : <span>{s}</span>}
              </span>
            ))}
            {!naRaiz && pasta?.paiId && (
              <Link href={href(pasta.paiId)} className="btn btn-secundario btn-pequeno" style={{ marginLeft: "auto" }}>
                ↑ Pasta acima
              </Link>
            )}
          </div>
        )}

        {erro ? (
          <p className="alerta alerta-erro" role="alert">
            {erro} {gerente ? <Link href="/arquivo/configurar">Voltar a ligar</Link> : "Avisa o gerente para voltar a ligar."}
          </p>
        ) : (
          <>
            <ListaItens
              itens={itens}
              hrefPasta={href}
              vazio={q ? "Nada encontrado." : "Esta pasta está vazia."}
              mostrarLocal={
                q
                  ? (i) => {
                      const seg = i.caminhoPai ? relativo(i.caminhoPai, l.pasta_caminho!) : [];
                      return seg.length ? seg.join(" / ") : l.pasta_nome;
                    }
                  : undefined
              }
            />
            {!q && itens.length > 0 && (
              <p className="small muted" style={{ marginTop: 10 }}>
                {pastas ? `${pastas} ${pastas === 1 ? "pasta" : "pastas"} · ` : ""}
                {itens.length - pastas} {itens.length - pastas === 1 ? "ficheiro" : "ficheiros"}. PDF e fotos abrem no browser; os restantes descarregam.
              </p>
            )}
          </>
        )}
      </section>
    </>
  );
}
