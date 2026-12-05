import "server-only";
import { query, queryOne } from "@/lib/db";
import { cifraConfigurada, cifrar, decifrar } from "@/lib/cifra";

/**
 * Ligação ao OneDrive através do Microsoft Graph (conta pessoal Outlook ou Microsoft 365).
 * O gerente autoriza uma vez; o Rodagem guarda o refresh token cifrado e mostra ao escritório
 * apenas a pasta escolhida. Os utilizadores não precisam da conta Microsoft.
 */

const AUTORIDADE = "https://login.microsoftonline.com/common/oauth2/v2.0";
const GRAPH = "https://graph.microsoft.com/v1.0";
export const ESCOPOS = "offline_access User.Read Files.Read";

export function onedriveConfigurado() {
  return Boolean(process.env.MS_CLIENT_ID && process.env.MS_CLIENT_SECRET) && cifraConfigurada();
}

/** O que falta configurar no Render, em linguagem simples. */
export function faltaConfigurar() {
  const f: string[] = [];
  if (!process.env.MS_CLIENT_ID) f.push("MS_CLIENT_ID");
  if (!process.env.MS_CLIENT_SECRET) f.push("MS_CLIENT_SECRET");
  if (!cifraConfigurada()) f.push("CHAVE_CIFRA");
  return f;
}

export function urlAutorizacao(redirectUri: string, state: string) {
  const p = new URLSearchParams({
    client_id: process.env.MS_CLIENT_ID!,
    response_type: "code",
    redirect_uri: redirectUri,
    response_mode: "query",
    scope: ESCOPOS,
    state,
    prompt: "select_account",
  });
  return `${AUTORIDADE}/authorize?${p}`;
}

type Tokens = { access_token: string; refresh_token?: string; expires_in: number };

export class ErroOneDrive extends Error {
  constructor(
    message: string,
    public estado: number = 500,
    public expirou = false
  ) {
    super(message);
  }
}

async function pedirToken(params: Record<string, string>): Promise<Tokens> {
  const r = await fetch(`${AUTORIDADE}/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: process.env.MS_CLIENT_ID!,
      client_secret: process.env.MS_CLIENT_SECRET!,
      scope: ESCOPOS,
      ...params,
    }),
    cache: "no-store",
  });
  const j = (await r.json().catch(() => ({}))) as Partial<Tokens> & { error?: string; error_description?: string };
  if (!r.ok || !j.access_token) {
    const expirou = j.error === "invalid_grant" || j.error === "interaction_required";
    console.error("[onedrive] token recusado:", j.error, j.error_description?.split("\n")[0]);
    throw new ErroOneDrive(expirou ? "A autorização do OneDrive expirou ou foi retirada." : "A Microsoft recusou o pedido de acesso.", 502, expirou);
  }
  return j as Tokens;
}

/** Troca o código do login Microsoft por tokens e guarda a ligação da empresa. */
export async function concluirLigacao(empresaId: string, utilizadorId: string, code: string, redirectUri: string) {
  const t = await pedirToken({ grant_type: "authorization_code", code, redirect_uri: redirectUri });
  if (!t.refresh_token) throw new ErroOneDrive("A Microsoft não devolveu acesso permanente (falta offline_access).", 502);
  const me = await graphJson<{ displayName?: string; mail?: string; userPrincipalName?: string }>(t.access_token, "/me?$select=displayName,mail,userPrincipalName");
  await query(
    `INSERT INTO onedrive_ligacoes (empresa_id, conta_nome, conta_email, refresh_token, ligado_por)
     VALUES ($1,$2,$3,$4,$5)
     ON CONFLICT (empresa_id) DO UPDATE
       SET conta_nome=EXCLUDED.conta_nome, conta_email=EXCLUDED.conta_email, refresh_token=EXCLUDED.refresh_token,
           ligado_por=EXCLUDED.ligado_por, ligado_em=now(), atualizado_em=now(), erro=NULL,
           -- outra conta: a pasta escolhida deixa de fazer sentido
           pasta_id   = CASE WHEN onedrive_ligacoes.conta_email IS NOT DISTINCT FROM EXCLUDED.conta_email THEN onedrive_ligacoes.pasta_id END,
           pasta_nome = CASE WHEN onedrive_ligacoes.conta_email IS NOT DISTINCT FROM EXCLUDED.conta_email THEN onedrive_ligacoes.pasta_nome END,
           pasta_caminho = CASE WHEN onedrive_ligacoes.conta_email IS NOT DISTINCT FROM EXCLUDED.conta_email THEN onedrive_ligacoes.pasta_caminho END`,
    [empresaId, me.displayName ?? null, me.mail ?? me.userPrincipalName ?? null, cifrar(t.refresh_token), utilizadorId]
  );
  guardados.set(empresaId, { token: t.access_token, expira: Date.now() + (t.expires_in - 120) * 1000 });
}

export type Ligacao = {
  conta_nome: string | null;
  conta_email: string | null;
  pasta_id: string | null;
  pasta_nome: string | null;
  pasta_caminho: string | null;
  erro: string | null;
  ligado_em: string;
  ligado_por_nome: string | null;
};

export async function obterLigacao(empresaId: string) {
  return queryOne<Ligacao>(
    `SELECT l.conta_nome, l.conta_email, l.pasta_id, l.pasta_nome, l.pasta_caminho, l.erro, l.ligado_em, u.nome AS ligado_por_nome
       FROM onedrive_ligacoes l LEFT JOIN utilizadores u ON u.id = l.ligado_por
      WHERE l.empresa_id=$1`,
    [empresaId]
  );
}

// Access tokens em memória (duram ~1 h); o refresh token fica só na base de dados, cifrado.
const guardados = new Map<string, { token: string; expira: number }>();
const aRenovar = new Map<string, Promise<string>>();

export function esquecerToken(empresaId: string) {
  guardados.delete(empresaId);
}

async function tokenDe(empresaId: string): Promise<string> {
  const g = guardados.get(empresaId);
  if (g && g.expira > Date.now()) return g.token;
  const emCurso = aRenovar.get(empresaId);
  if (emCurso) return emCurso;
  const p = (async () => {
    const l = await queryOne<{ refresh_token: string }>("SELECT refresh_token FROM onedrive_ligacoes WHERE empresa_id=$1", [empresaId]);
    if (!l) throw new ErroOneDrive("O OneDrive não está ligado.", 404);
    try {
      const t = await pedirToken({ grant_type: "refresh_token", refresh_token: decifrar(l.refresh_token) });
      guardados.set(empresaId, { token: t.access_token, expira: Date.now() + (t.expires_in - 120) * 1000 });
      // A Microsoft roda o refresh token: guardar sempre o mais recente.
      await query("UPDATE onedrive_ligacoes SET refresh_token=COALESCE($2, refresh_token), erro=NULL, atualizado_em=now() WHERE empresa_id=$1", [
        empresaId,
        t.refresh_token ? cifrar(t.refresh_token) : null,
      ]);
      return t.access_token;
    } catch (e) {
      if (e instanceof ErroOneDrive && e.expirou) {
        await query("UPDATE onedrive_ligacoes SET erro=$2, atualizado_em=now() WHERE empresa_id=$1", [empresaId, e.message]);
      }
      throw e;
    }
  })().finally(() => aRenovar.delete(empresaId));
  aRenovar.set(empresaId, p);
  return p;
}

async function graphJson<T>(token: string, caminho: string): Promise<T> {
  const r = await fetch(caminho.startsWith("https://") ? caminho : GRAPH + caminho, {
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
  });
  if (r.status === 404) throw new ErroOneDrive("Ficheiro ou pasta não encontrado no OneDrive.", 404);
  if (!r.ok) {
    const j = (await r.json().catch(() => ({}))) as { error?: { code?: string; message?: string } };
    console.error("[onedrive] graph", r.status, j.error?.code, j.error?.message);
    if (r.status === 401) throw new ErroOneDrive("O acesso ao OneDrive foi recusado.", 401);
    if (r.status === 403) throw new ErroOneDrive("Sem acesso a este item no OneDrive.", 403);
    throw new ErroOneDrive("O OneDrive não respondeu. Tenta daqui a pouco.", 502);
  }
  return (await r.json()) as T;
}

async function graph<T>(empresaId: string, caminho: string): Promise<T> {
  try {
    return await graphJson<T>(await tokenDe(empresaId), caminho);
  } catch (e) {
    // Token revogado entretanto: tentar uma vez com um novo.
    if (e instanceof ErroOneDrive && e.estado === 401 && guardados.has(empresaId)) {
      guardados.delete(empresaId);
      return graphJson<T>(await tokenDe(empresaId), caminho);
    }
    throw e;
  }
}

// ───────────────────────────── Itens ─────────────────────────────

type ItemGraph = {
  id: string;
  name: string;
  size?: number;
  lastModifiedDateTime?: string;
  folder?: { childCount?: number };
  file?: { mimeType?: string };
  parentReference?: { id?: string; path?: string };
  lastModifiedBy?: { user?: { displayName?: string } };
  root?: object;
  "@microsoft.graph.downloadUrl"?: string;
};

export type Item = {
  id: string;
  nome: string;
  pasta: boolean;
  filhos: number | null;
  tamanho: number | null;
  mime: string | null;
  alterado: string | null;
  alteradoPor: string | null;
  paiId: string | null;
  /** Caminho da pasta onde está (descodificado), p.ex. "/drive/root:/Empresa/Seguros". */
  caminhoPai: string | null;
};

const CAMPOS = "id,name,size,lastModifiedDateTime,folder,file,parentReference,lastModifiedBy,root";

function descodificar(p: string) {
  try {
    return decodeURIComponent(p);
  } catch {
    return p;
  }
}

function converter(i: ItemGraph): Item {
  return {
    id: i.id,
    nome: i.name,
    pasta: Boolean(i.folder || i.root),
    filhos: i.folder?.childCount ?? null,
    tamanho: i.size ?? null,
    mime: i.file?.mimeType ?? null,
    alterado: i.lastModifiedDateTime ?? null,
    alteradoPor: i.lastModifiedBy?.user?.displayName ?? null,
    paiId: i.parentReference?.id ?? null,
    caminhoPai: i.parentReference?.path ? descodificar(i.parentReference.path) : null,
  };
}

/** Caminho completo de um item no formato do Graph (descodificado). A raiz do drive é "/drive/root:". */
export function caminhoDe(i: Item & { raiz?: boolean }) {
  if (i.raiz || !i.caminhoPai) return "/drive/root:";
  return `${i.caminhoPai}/${i.nome}`;
}

function ordenar(a: Item, b: Item) {
  if (a.pasta !== b.pasta) return a.pasta ? -1 : 1;
  return a.nome.localeCompare(b.nome, "pt", { numeric: true, sensitivity: "base" });
}

/** Lê um item (pasta ou ficheiro). id "root" = raiz do OneDrive. */
export async function obterItem(empresaId: string, id: string) {
  const i = await graph<ItemGraph>(empresaId, `/me/drive/${id === "root" ? "root" : `items/${encodeURIComponent(id)}`}?$select=${CAMPOS}`);
  return { ...converter(i), raiz: Boolean(i.root) };
}

/** Conteúdo de uma pasta (até 1000 itens), pastas primeiro. */
export async function listarPasta(empresaId: string, id: string) {
  const base = id === "root" ? "root" : `items/${encodeURIComponent(id)}`;
  let url: string | undefined = `/me/drive/${base}/children?$top=200&$select=${CAMPOS}`;
  const itens: Item[] = [];
  for (let pag = 0; url && pag < 5; pag++) {
    const r: { value: ItemGraph[]; "@odata.nextLink"?: string } = await graph(empresaId, url);
    itens.push(...r.value.map(converter));
    url = r["@odata.nextLink"];
  }
  return itens.sort(ordenar);
}

/** Pesquisa por nome/conteúdo dentro de uma pasta (e subpastas). */
export async function pesquisar(empresaId: string, pastaId: string, texto: string) {
  const q = texto.replace(/'/g, "''").slice(0, 100);
  const base = pastaId === "root" ? "root" : `items/${encodeURIComponent(pastaId)}`;
  const r = await graph<{ value: ItemGraph[] }>(empresaId, `/me/drive/${base}/search(q='${encodeURIComponent(q)}')?$top=50&$select=${CAMPOS}`);
  return r.value.map(converter);
}

/** Pesquisa só dentro da pasta partilhada (a pesquisa nem sempre devolve o caminho: confirma item a item). */
export async function pesquisarPartilhado(empresaId: string, l: Pick<Ligacao, "pasta_id" | "pasta_caminho">, texto: string) {
  if (!l.pasta_id || !l.pasta_caminho) return [];
  const brutos = await pesquisar(empresaId, l.pasta_id, texto);
  const out: Item[] = [];
  for (const i of brutos) {
    if (i.id === l.pasta_id) continue;
    if (i.caminhoPai) {
      if (dentroDaPasta(i, l.pasta_id, l.pasta_caminho)) out.push(i);
    } else if (out.length < 30) {
      const completo = await obterItem(empresaId, i.id).catch(() => null);
      if (completo && dentroDaPasta(completo, l.pasta_id, l.pasta_caminho)) out.push(completo);
    }
  }
  return out.sort(ordenar);
}

/** URL temporária (alguns minutos) para descarregar o conteúdo de um ficheiro. */
export async function urlDescarga(empresaId: string, id: string) {
  const i = await graph<ItemGraph>(empresaId, `/me/drive/items/${encodeURIComponent(id)}`);
  return { item: converter(i), url: i["@microsoft.graph.downloadUrl"] ?? null };
}

// ───────────────────────────── Acesso ─────────────────────────────

/** True se o item está dentro da pasta partilhada (ou é ela própria). */
export function dentroDaPasta(item: Item, pastaId: string, pastaCaminho: string) {
  if (item.id === pastaId) return true;
  if (!item.caminhoPai) return false;
  const pai = item.caminhoPai.replace(/\/+$/, "");
  const raiz = pastaCaminho.replace(/\/+$/, "");
  return pai === raiz || pai.startsWith(raiz + "/");
}

/** Lê um item e confirma que pertence à pasta partilhada da empresa. */
export async function itemPartilhado(empresaId: string, id: string, l: Pick<Ligacao, "pasta_id" | "pasta_caminho">) {
  if (!l.pasta_id || !l.pasta_caminho) throw new ErroOneDrive("Ainda não foi escolhida a pasta a partilhar.", 404);
  const item = await obterItem(empresaId, id === "inicio" ? l.pasta_id : id);
  if (!dentroDaPasta(item, l.pasta_id, l.pasta_caminho)) throw new ErroOneDrive("Ficheiro ou pasta não encontrado.", 404);
  return item;
}
