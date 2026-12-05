import Link from "next/link";
import type { Item } from "@/modules/onedrive/graph";

const tamanho = (b: number | null) =>
  b === null ? "" : b < 1024 ? `${b} B` : b < 1024 ** 2 ? `${Math.round(b / 1024)} KB` : `${(b / 1024 ** 2).toLocaleString("pt-PT", { maximumFractionDigits: 1 })} MB`;

const data = (d: string | null) =>
  d ? new Intl.DateTimeFormat("pt-PT", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "Europe/Lisbon" }).format(new Date(d)) : "";

function tipo(i: Item): { rotulo: string; cor: string } {
  if (i.pasta) return { rotulo: "", cor: "pasta" };
  const ext = i.nome.split(".").pop()?.toLowerCase() ?? "";
  if (ext === "pdf") return { rotulo: "PDF", cor: "pdf" };
  if (/^(jpe?g|png|gif|webp|heic)$/.test(ext)) return { rotulo: "IMG", cor: "img" };
  if (/^(docx?|odt|rtf)$/.test(ext)) return { rotulo: "DOC", cor: "doc" };
  if (/^(xlsx?|ods|csv)$/.test(ext)) return { rotulo: "XLS", cor: "xls" };
  if (/^(pptx?|odp)$/.test(ext)) return { rotulo: "PPT", cor: "ppt" };
  if (/^(zip|rar|7z)$/.test(ext)) return { rotulo: "ZIP", cor: "outro" };
  return { rotulo: ext.slice(0, 4).toUpperCase() || "—", cor: "outro" };
}

/** Lista de pastas e ficheiros do OneDrive. */
export function ListaItens({
  itens,
  hrefPasta,
  ficheiros = "abrir",
  vazio = "Esta pasta está vazia.",
  mostrarLocal,
}: {
  itens: Item[];
  hrefPasta: (id: string) => string;
  ficheiros?: "abrir" | "texto";
  vazio?: string;
  mostrarLocal?: (i: Item) => string | null;
}) {
  if (itens.length === 0) return <p className="vazio">{vazio}</p>;
  return (
    <ul className="od-lista">
      {itens.map((i) => {
        const t = tipo(i);
        const local = mostrarLocal?.(i);
        const sub = i.pasta
          ? i.filhos !== null
            ? `${i.filhos} ${i.filhos === 1 ? "item" : "itens"}`
            : "pasta"
          : [tamanho(i.tamanho), data(i.alterado), i.alteradoPor].filter(Boolean).join(" · ");
        const nome = (
          <>
            <span className={`od-icone od-${t.cor}`} aria-hidden="true">
              {i.pasta ? (
                <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
                  <path d="M3 6.5A1.5 1.5 0 0 1 4.5 5h4.6l2 2h8.4A1.5 1.5 0 0 1 21 8.5v9a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17.5z" />
                </svg>
              ) : (
                t.rotulo
              )}
            </span>
            <span className="od-texto">
              <strong>{i.nome}</strong>
              <span className="muted small">
                {local ? `${local} · ` : ""}
                {sub}
              </span>
            </span>
          </>
        );
        return (
          <li key={i.id}>
            {i.pasta ? (
              <Link href={hrefPasta(i.id)} className="od-item">
                {nome}
              </Link>
            ) : ficheiros === "abrir" ? (
              <div className="od-item">
                <a href={`/api/onedrive/ficheiro/${encodeURIComponent(i.id)}`} target="_blank" rel="noreferrer" className="od-abrir">
                  {nome}
                </a>
                <a
                  href={`/api/onedrive/ficheiro/${encodeURIComponent(i.id)}?descarregar=1`}
                  className="btn btn-secundario btn-pequeno"
                  aria-label={`Descarregar ${i.nome}`}
                  title="Descarregar"
                >
                  ↓
                </a>
              </div>
            ) : (
              <div className="od-item od-inativo">{nome}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
