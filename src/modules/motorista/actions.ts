"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { queryOne, transaction } from "@/lib/db";
import { requireMotorista } from "@/lib/auth";
import { lerForm, type EstadoAcao } from "@/lib/form";
import { registarEvento } from "@/modules/servicos/eventos";
import { extrairTalao, iaConfigurada } from "@/lib/ia";

const UUID = /^[0-9a-f-]{36}$/;
const MAX_FOTOS = 4;
const MAX_BYTES_FOTO = 1_500_000;
const TIPOS_IMAGEM = ["image/jpeg", "image/png", "image/webp"];

async function servicoDoMotorista(empresaId: string, motoristaId: string, id: string) {
  if (!UUID.test(id)) return null;
  return queryOne<{ estado: string; numero: number }>(
    "SELECT estado, numero FROM servicos WHERE empresa_id=$1 AND id=$2 AND motorista_id=$3",
    [empresaId, id, motoristaId]
  );
}

function revalidar(id: string) {
  revalidatePath("/motorista");
  revalidatePath(`/motorista/${id}`);
  revalidatePath(`/servicos/${id}`);
  revalidatePath("/planeamento");
  revalidatePath("/painel");
}

/** "Carreguei, vou a caminho". */
export async function marcarCarga(id: string, _prev: EstadoAcao, fd: FormData): Promise<EstadoAcao> {
  const u = await requireMotorista();
  const s = await servicoDoMotorista(u.empresaId, u.motoristaId, id);
  if (!s) return { erro: "Serviço não encontrado." };
  if (s.estado !== "planeado") return { erro: "Este serviço já não está à espera de carga." };
  const dados = lerForm(fd);
  await transaction(async (c) => {
    await c.query("UPDATE servicos SET estado='em_curso' WHERE id=$1", [id]);
    await registarEvento(c, {
      empresaId: u.empresaId,
      servicoId: id,
      tipo: "carga",
      descricao: dados.descricao ?? "Carga feita, a caminho.",
      utilizadorId: u.id,
      local: dados.local ?? null,
    });
  });
  revalidar(id);
  return { ok: "Carga registada. Boa viagem!" };
}

/** "Vou atrasar". */
export async function avisarAtraso(id: string, _prev: EstadoAcao, fd: FormData): Promise<EstadoAcao> {
  const u = await requireMotorista();
  const s = await servicoDoMotorista(u.empresaId, u.motoristaId, id);
  if (!s) return { erro: "Serviço não encontrado." };
  const dados = lerForm(fd);
  const minutos = Number(dados.minutos);
  if (![30, 60, 120, 240].includes(minutos)) return { erro: "Escolhe quanto tempo de atraso." };
  const texto = `Atraso previsto de ${minutos >= 60 ? `${minutos / 60} h` : `${minutos} min`}${dados.motivo ? `: ${dados.motivo}` : "."}`;
  await transaction((c) =>
    registarEvento(c, { empresaId: u.empresaId, servicoId: id, tipo: "atraso", descricao: texto, utilizadorId: u.id })
  );
  revalidar(id);
  return { ok: "O escritório foi avisado do atraso." };
}

/** "Problema": avaria, acidente, carga recusada… */
export async function comunicarProblema(id: string, _prev: EstadoAcao, fd: FormData): Promise<EstadoAcao> {
  const u = await requireMotorista();
  const s = await servicoDoMotorista(u.empresaId, u.motoristaId, id);
  if (!s) return { erro: "Serviço não encontrado." };
  const dados = lerForm(fd);
  if (!dados.descricao) return { erro: "Descreve o problema." };
  const tipo = dados.tipo_problema ? `${dados.tipo_problema}: ` : "";
  await transaction((c) =>
    registarEvento(c, {
      empresaId: u.empresaId,
      servicoId: id,
      tipo: "incidente",
      descricao: `${tipo}${dados.descricao}`,
      utilizadorId: u.id,
      local: dados.local ?? null,
    })
  );
  revalidar(id);
  return { ok: "Problema comunicado ao escritório." };
}

/** Registar a entrega com a foto da guia (CMR) assinada. As fotos chegam já reduzidas pelo telemóvel. */
export async function registarEntrega(id: string, _prev: EstadoAcao, fd: FormData): Promise<EstadoAcao> {
  const u = await requireMotorista();
  const s = await servicoDoMotorista(u.empresaId, u.motoristaId, id);
  if (!s) return { erro: "Serviço não encontrado." };
  if (s.estado !== "em_curso") return { erro: "Este serviço não está em curso." };

  const dados = lerForm(fd);
  const fotos = fd.getAll("fotos").filter((f): f is File => typeof f !== "string" && f.size > 0);
  if (!fotos.length) return { erro: "Tira uma foto da guia assinada." };
  if (fotos.length > MAX_FOTOS) return { erro: `No máximo ${MAX_FOTOS} fotos.` };
  for (const f of fotos) {
    if (!TIPOS_IMAGEM.includes(f.type)) return { erro: "As fotos têm de ser imagens (JPEG ou PNG)." };
    if (f.size > MAX_BYTES_FOTO) return { erro: "Uma das fotos é demasiado grande." };
  }
  const reservas = dados.reservas === "sim";
  if (reservas && !dados.observacoes) return { erro: "Descreve as reservas indicadas na guia." };

  const buffers = await Promise.all(fotos.map(async (f) => ({ mime: f.type, dados: Buffer.from(await f.arrayBuffer()) })));

  await transaction(async (c) => {
    await c.query("UPDATE servicos SET estado='entregue', data_entrega = now() WHERE id=$1", [id]);
    const eventoId = await registarEvento(c, {
      empresaId: u.empresaId,
      servicoId: id,
      tipo: "entrega",
      descricao: [reservas ? "Entregue com reservas." : "Entregue sem reservas.", dados.observacoes].filter(Boolean).join(" "),
      utilizadorId: u.id,
      recebidoPor: dados.recebido_por ?? null,
      comReservas: reservas,
    });
    for (const b of buffers) {
      await c.query(
        `INSERT INTO anexos (empresa_id, servico_id, evento_id, tipo, mime, tamanho, dados, utilizador_id)
         VALUES ($1,$2,$3,'guia',$4,$5,$6,$7)`,
        [u.empresaId, id, eventoId, b.mime, b.dados.length, b.dados, u.id]
      );
    }
  });
  revalidar(id);
  redirect(`/motorista?entregue=${s.numero}`);
}

/* ---------- Abastecimentos (#10) ---------- */

const TAXA_IVA_COMBUSTIVEL = 0.23; // o escritório corrige ao conferir (ex.: 21% em Espanha)

/** Camiões que o motorista pode escolher: o habitual e os dos seus serviços em curso ou planeados. */
async function veiculoDoMotorista(empresaId: string, motoristaId: string, veiculoId: string) {
  return queryOne<{ id: string }>(
    `SELECT v.id FROM veiculos v
      WHERE v.empresa_id=$1 AND v.id=$3 AND v.tipo IN ('trator','rigido')
        AND (v.motorista_habitual_id=$2
             OR EXISTS (SELECT 1 FROM servicos s WHERE s.trator_id=v.id AND s.motorista_id=$2 AND s.estado IN ('planeado','em_curso','entregue')))`,
    [empresaId, motoristaId, veiculoId]
  );
}

export async function registarAbastecimento(_prev: EstadoAcao, fd: FormData): Promise<EstadoAcao> {
  const u = await requireMotorista();
  const d = lerForm(fd);
  const n = (v: string | undefined) => (v ? Number(v.replace(/\s/g, "").replace(",", ".")) : NaN);
  const litros = n(d.litros);
  const total = n(d.total);
  const km = d.km ? Number(d.km.replace(/\D/g, "")) : null;
  if (!d.veiculo_id || !UUID.test(d.veiculo_id) || !(await veiculoDoMotorista(u.empresaId, u.motoristaId, d.veiculo_id))) {
    return { erro: "Escolhe o camião." };
  }
  if (!Number.isFinite(litros) || litros <= 0 || litros > 1500) return { erro: "Indica os litros." };
  if (!Number.isFinite(total) || total <= 0 || total > 5000) return { erro: "Indica o total pago." };
  if (km !== null && (!Number.isFinite(km) || km < 0 || km > 9_999_999)) return { erro: "Quilómetros inválidos." };
  const data = d.data && /^\d{4}-\d{2}-\d{2}$/.test(d.data) ? d.data : new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Lisbon" }).format(new Date());
  const produto = d.produto === "adblue" ? "adblue" : "combustivel";
  const pagoPor = d.pago_por === "motorista" ? "motorista" : "empresa";

  const foto = fd.get("talao");
  let imagem: { mime: string; dados: Buffer } | null = null;
  if (foto && typeof foto !== "string" && foto.size > 0) {
    if (!TIPOS_IMAGEM.includes(foto.type)) return { erro: "A foto tem de ser uma imagem." };
    if (foto.size > MAX_BYTES_FOTO) return { erro: "A foto é demasiado grande." };
    imagem = { mime: foto.type, dados: Buffer.from(await foto.arrayBuffer()) };
  }

  const semIva = Math.round((total / (1 + TAXA_IVA_COMBUSTIVEL)) * 100) / 100;
  const iva = Math.round((total - semIva) * 100) / 100;
  await transaction(async (c) => {
    let anexoId: string | null = null;
    if (imagem) {
      const a = await c.query<{ id: string }>(
        `INSERT INTO anexos (empresa_id, tipo, mime, tamanho, dados, utilizador_id) VALUES ($1,'recibo',$2,$3,$4,$5) RETURNING id`,
        [u.empresaId, imagem.mime, imagem.dados.length, imagem.dados, u.id]
      );
      anexoId = a.rows[0]!.id;
    }
    await c.query(
      `INSERT INTO custos (empresa_id, veiculo_id, motorista_id, data, categoria, descricao, valor, iva, litros, km,
                           pago_por, origem, conferido, anexo_id, utilizador_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'motorista',false,$12,$13)`,
      [u.empresaId, d.veiculo_id, u.motoristaId, data, produto, d.posto ?? null, semIva, iva, litros, km, pagoPor, anexoId, u.id]
    );
    if (km) await c.query("UPDATE veiculos SET km = GREATEST(COALESCE(km, 0), $3) WHERE empresa_id=$1 AND id=$2", [u.empresaId, d.veiculo_id, km]);
  });
  revalidatePath("/motorista/abastecer");
  revalidatePath("/financeiro/custos");
  redirect("/motorista/abastecer?ok=1");
}

/** Lê o talão com IA (se estiver ligada) para preencher os campos. */
export async function lerTalaoIA(imagem: { mime: string; base64: string }) {
  await requireMotorista();
  if (!iaConfigurada()) return { erro: "Leitura automática desligada." };
  if (!TIPOS_IMAGEM.includes(imagem.mime) || imagem.base64.length > 4_000_000) return { erro: "Imagem inválida." };
  try {
    const hoje = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Lisbon" }).format(new Date());
    return { dados: await extrairTalao(imagem, hoje) };
  } catch (err) {
    console.error("[ia] erro a ler talão:", err);
    return { erro: "Não consegui ler o talão. Preenche à mão." };
  }
}

/** #15 — o motorista confirma que viu os serviços novos ou alterados (o escritório vê a hora). */
export async function marcarVistos(_prev: EstadoAcao, _fd: FormData): Promise<EstadoAcao> {
  const u = await requireMotorista();
  await transaction(async (c) => {
    await c.query(
      `UPDATE servicos SET visto_motorista_em = now()
        WHERE empresa_id=$1 AND motorista_id=$2 AND estado IN ('planeado','em_curso') AND visto_motorista_em IS NULL`,
      [u.empresaId, u.motoristaId]
    );
  });
  revalidatePath("/motorista", "layout");
  revalidatePath("/planeamento");
  revalidatePath("/servicos");
  return { ok: "Obrigado! O escritório já sabe que viste." };
}
