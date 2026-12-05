import Link from "next/link";
import { headers } from "next/headers";
import type { Metadata } from "next";
import { requireGerente } from "@/lib/auth";
import { dataHoraPt } from "@/lib/formato";
import { ErroOneDrive, faltaConfigurar, listarPasta, obterItem, obterLigacao, onedriveConfigurado, type Item } from "@/modules/onedrive/graph";
import { desligarOneDrive, escolherPasta } from "@/modules/onedrive/actions";
import { ListaItens } from "@/components/onedrive/ListaItens";
import { ActionForm } from "@/components/ActionForm";
import { Topo } from "@/components/ui";

export const metadata: Metadata = { title: "Ligar o OneDrive" };

const ERROS: Record<string, string> = {
  config: "O Rodagem ainda não tem as chaves da Microsoft configuradas (ver passos abaixo).",
  state: "O pedido expirou ou veio de outra janela. Tenta outra vez.",
  recusado: "A autorização foi recusada na página da Microsoft.",
  microsoft: "A Microsoft não aceitou a ligação. Confirma o registo da aplicação e tenta outra vez.",
  interno: "Algo correu mal ao guardar a ligação. Tenta outra vez.",
};

/** O gerente liga a conta OneDrive da empresa e escolhe a pasta que o escritório vê no Arquivo. */
export default async function ConfigurarOneDrive({ searchParams }: { searchParams: Promise<{ pasta?: string; erro?: string; ligado?: string }> }) {
  const u = await requireGerente();
  const sp = await searchParams;
  const l = await obterLigacao(u.empresaId);
  const configurado = onedriveConfigurado();
  const h = await headers();
  const base = process.env.APP_URL?.replace(/\/+$/, "") ?? `${h.get("x-forwarded-proto")?.split(",")[0] ?? "https"}://${h.get("x-forwarded-host") ?? h.get("host")}`;

  let atual: (Item & { raiz?: boolean }) | null = null;
  let itens: Item[] = [];
  let erroLista: string | null = null;
  if (l && !l.erro) {
    try {
      atual = await obterItem(u.empresaId, sp.pasta && /^[A-Za-z0-9!_.-]{1,200}$/.test(sp.pasta) ? sp.pasta : "root");
      if (!atual.pasta) atual = await obterItem(u.empresaId, "root");
      itens = await listarPasta(u.empresaId, atual.id);
    } catch (e) {
      if (!(e instanceof ErroOneDrive)) throw e;
      erroLista = e.message;
    }
  }
  const href = (id: string) => `/arquivo/configurar?pasta=${encodeURIComponent(id)}`;
  const partilhada = atual && l?.pasta_id === atual.id;

  return (
    <>
      <Topo sobretitulo="Arquivo" titulo="Ligar o OneDrive" subtitulo="O escritório passa a ver uma pasta do OneDrive da empresa, sem precisar da conta Microsoft." />

      {sp.erro && (
        <p className="alerta alerta-erro" role="alert">
          {ERROS[sp.erro] ?? ERROS.interno}
        </p>
      )}
      {sp.ligado && (
        <p className="alerta alerta-ok" role="status">
          OneDrive ligado. Agora escolhe a pasta a partilhar.
        </p>
      )}

      {!configurado && (
        <section className="cartao">
          <h2>Primeiro passo: registar o Rodagem na Microsoft</h2>
          <p className="muted small" style={{ marginTop: 4 }}>
            Faz-se uma vez, por quem gere o Rodagem. Falta definir no Render: {faltaConfigurar().map((v, i) => (
              <span key={v}>
                {i ? ", " : ""}
                <code>{v}</code>
              </span>
            ))}
            .
          </p>
          <ol className="od-passos small">
            <li>
              Em <strong>entra.microsoft.com</strong> → Aplicações → Registos de aplicações → Novo registo.
            </li>
            <li>
              Tipos de conta: <strong>contas de qualquer diretório organizacional e contas Microsoft pessoais</strong>.
            </li>
            <li>
              URI de redirecionamento (Web): <code>{base}/api/onedrive/callback</code>
            </li>
            <li>
              Copiar o <strong>ID da aplicação (cliente)</strong> para <code>MS_CLIENT_ID</code>; em Certificados e segredos criar um segredo e copiar o valor para{" "}
              <code>MS_CLIENT_SECRET</code>.
            </li>
            <li>
              <code>CHAVE_CIFRA</code>: um texto aleatório longo (protege o acesso guardado na base de dados).
            </li>
          </ol>
        </section>
      )}

      {configurado && !l && (
        <section className="cartao">
          <h2>Ligar a conta</h2>
          <p className="muted" style={{ margin: "6px 0 14px" }}>
            Vais à página da Microsoft entrar com a conta onde estão os documentos (por exemplo, o Outlook da empresa) e autorizar o Rodagem a <strong>ler</strong> os
            ficheiros. O Rodagem não altera nem apaga nada no OneDrive.
          </p>
          <a href="/api/onedrive/ligar" className="btn btn-primario">
            Ligar OneDrive
          </a>
        </section>
      )}

      {l && (
        <section className="cartao">
          <div className="cartao-cab" style={{ alignItems: "flex-start", flexWrap: "wrap", gap: 12 }}>
            <div>
              <h2>
                {l.erro ? <span className="tag tag-erro">Expirada</span> : <span className="tag tag-ok">Ligado</span>} {l.conta_nome ?? "Conta Microsoft"}
              </h2>
              <p className="muted small" style={{ marginTop: 4 }}>
                {l.conta_email} · ligado {l.ligado_por_nome ? `por ${l.ligado_por_nome} ` : ""}em {dataHoraPt(l.ligado_em)}
                {l.pasta_nome ? (
                  <>
                    {" "}
                    · pasta partilhada: <strong>{l.pasta_nome}</strong>
                  </>
                ) : null}
              </p>
            </div>
            <div className="acoes">
              <a href="/api/onedrive/ligar" className="btn btn-secundario btn-pequeno">
                {l.erro ? "Voltar a ligar" : "Trocar de conta"}
              </a>
              <ActionForm
                action={desligarOneDrive}
                submitLabel="Desligar"
                variante="perigo"
                confirmar="Desligar o OneDrive? O escritório deixa de ver o Arquivo. Os ficheiros no OneDrive não são alterados."
              >
                {null}
              </ActionForm>
            </div>
          </div>
          {l.erro && <p className="alerta alerta-erro">{l.erro} Volta a ligar a conta para o Arquivo funcionar.</p>}
        </section>
      )}

      {l && !l.erro && (
        <section className="cartao">
          <h2 style={{ marginBottom: 4 }}>Escolher a pasta a partilhar</h2>
          <p className="muted small" style={{ marginBottom: 12 }}>
            Entra na pasta certa e carrega em “Partilhar esta pasta”. O escritório vê essa pasta e as subpastas; o resto do OneDrive fica escondido.
          </p>
          {erroLista ? (
            <p className="alerta alerta-erro">{erroLista}</p>
          ) : (
            atual && (
              <>
                <div className="od-migalhas">
                  {atual.raiz ? <strong>OneDrive</strong> : <Link href="/arquivo/configurar">OneDrive</Link>}
                  {!atual.raiz && (
                    <>
                      <span className="muted"> / … / </span>
                      <strong>{atual.nome}</strong>
                    </>
                  )}
                  {!atual.raiz && atual.paiId && (
                    <Link href={href(atual.paiId)} className="btn btn-secundario btn-pequeno" style={{ marginLeft: "auto" }}>
                      ↑ Pasta acima
                    </Link>
                  )}
                </div>
                <div className="acoes" style={{ margin: "4px 0 10px" }}>
                  {partilhada ? (
                    <span className="tag tag-ok">Esta é a pasta partilhada</span>
                  ) : (
                    <ActionForm
                      action={escolherPasta.bind(null, atual.id)}
                      submitLabel={atual.raiz ? "Partilhar o OneDrive inteiro" : `Partilhar “${atual.nome}”`}
                      confirmar={atual.raiz ? "Partilhar o OneDrive inteiro com todo o escritório?" : undefined}
                    >
                      {null}
                    </ActionForm>
                  )}
                  {l.pasta_id && (
                    <Link href="/arquivo" className="btn btn-secundario">
                      Abrir o Arquivo
                    </Link>
                  )}
                </div>
                <ListaItens itens={itens} hrefPasta={href} ficheiros="texto" vazio="Pasta vazia." />
              </>
            )
          )}
        </section>
      )}
    </>
  );
}
