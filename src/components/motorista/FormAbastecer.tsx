"use client";

import { useActionState, useRef, useState, useTransition, type ChangeEvent, type FormEvent } from "react";
import type { EstadoAcao } from "@/lib/form";

type Veiculo = { id: string; matricula: string; ultimoKm: number | null };
type Props = {
  action: (prev: EstadoAcao, fd: FormData) => Promise<EstadoAcao>;
  lerTalao: (img: { mime: string; base64: string }) => Promise<{ erro?: string; dados?: { litros: number | null; total: number | null; data: string | null; posto: string | null; produto: string } }>;
  veiculos: Veiculo[];
  iaLigada: boolean;
  hoje: string;
};

async function reduzir(f: File): Promise<Blob> {
  const url = URL.createObjectURL(f);
  try {
    const img = await new Promise<HTMLImageElement>((ok, falha) => {
      const i = new Image();
      i.onload = () => ok(i);
      i.onerror = () => falha(new Error("Não foi possível ler a foto."));
      i.src = url;
    });
    const escala = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement("canvas");
    c.width = Math.round(img.naturalWidth * escala);
    c.height = Math.round(img.naturalHeight * escala);
    c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
    return await new Promise<Blob>((ok, falha) => c.toBlob((b) => (b ? ok(b) : falha(new Error("Falha a comprimir."))), "image/jpeg", 0.7));
  } finally {
    URL.revokeObjectURL(url);
  }
}

function paraBase64(b: Blob): Promise<string> {
  return new Promise((ok, falha) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result).split(",")[1] ?? "");
    r.onerror = () => falha(r.error);
    r.readAsDataURL(b);
  });
}

const numero = (v: string) => Number(v.replace(/\s/g, "").replace(",", "."));
const fmt = (v: number, casas = 2) => v.toLocaleString("pt-PT", { minimumFractionDigits: casas, maximumFractionDigits: casas });

/** Ecrã Abastecer: foto do talão (lida por IA se estiver ligada), litros, total e km. */
export function FormAbastecer({ action, lerTalao, veiculos, iaLigada, hoje }: Props) {
  const [estado, formAction] = useActionState(action, undefined);
  const [aEnviar, startEnvio] = useTransition();
  const [aLer, startLeitura] = useTransition();
  const [foto, setFoto] = useState<{ blob: Blob; url: string } | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [veiculoId, setVeiculoId] = useState(veiculos[0]?.id ?? "");
  const [litros, setLitros] = useState("");
  const [total, setTotal] = useState("");
  const [km, setKm] = useState("");
  const [posto, setPosto] = useState("");
  const [data, setData] = useState(hoje);
  const [produto, setProduto] = useState<"gasoleo" | "adblue">("gasoleo");
  const [pagoPor, setPagoPor] = useState<"empresa" | "motorista">("empresa");
  const input = useRef<HTMLInputElement>(null);

  async function escolherFoto(e: ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    setAviso(null);
    try {
      const blob = await reduzir(f);
      if (foto) URL.revokeObjectURL(foto.url);
      setFoto({ blob, url: URL.createObjectURL(blob) });
      if (iaLigada) {
        const base64 = await paraBase64(blob);
        startLeitura(async () => {
          const r = await lerTalao({ mime: "image/jpeg", base64 });
          if (r.erro) setAviso(r.erro);
          if (r.dados) {
            if (r.dados.litros) setLitros(fmt(r.dados.litros, 2));
            if (r.dados.total) setTotal(fmt(r.dados.total, 2));
            if (r.dados.data) setData(r.dados.data);
            if (r.dados.posto) setPosto(r.dados.posto);
            setProduto(r.dados.produto === "adblue" ? "adblue" : "gasoleo");
            setAviso("Talão lido. Confirma os valores antes de guardar.");
          }
        });
      }
    } catch (err) {
      setAviso(err instanceof Error ? err.message : "Não foi possível usar a foto.");
    }
  }

  function enviar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    if (foto) fd.append("talao", foto.blob, "talao.jpg");
    startEnvio(() => formAction(fd));
  }

  const l = numero(litros);
  const t = numero(total);
  const k = Number(km.replace(/\D/g, ""));
  const ultimo = veiculos.find((v) => v.id === veiculoId)?.ultimoKm ?? null;
  const precoLitro = l > 0 && t > 0 ? t / l : null;
  const percorridos = ultimo && k > ultimo ? k - ultimo : null;
  const consumo = percorridos && l > 0 && produto === "gasoleo" ? (l / percorridos) * 100 : null;

  return (
    <form onSubmit={enviar} className="form abastecer">
      {estado?.erro && (
        <p className="alerta alerta-erro" role="alert">
          {estado.erro}
        </p>
      )}

      <div className="talao-topo">
        <button type="button" className={`talao-foto${foto ? " com-foto" : ""}`} onClick={() => input.current?.click()}>
          {foto ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={foto.url} alt="Talão" />
          ) : (
            <>
              <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M4 8h3l2-3h6l2 3h3v11H4z" />
                <circle cx="12" cy="13" r="3.5" />
              </svg>
              Foto do talão
            </>
          )}
        </button>
        <input ref={input} type="file" accept="image/*" capture="environment" hidden onChange={escolherFoto} />
        <div className="talao-info">
          {aLer ? (
            <strong>A ler o talão…</strong>
          ) : aviso ? (
            <span>{aviso}</span>
          ) : iaLigada ? (
            <span>Tira a foto e os campos preenchem-se sozinhos.</span>
          ) : (
            <span>Tira a foto do talão: o escritório confere com ela.</span>
          )}
          {veiculos.length > 1 ? (
            <label>
              Camião
              <select name="veiculo_id" value={veiculoId} onChange={(e) => setVeiculoId(e.target.value)}>
                {veiculos.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.matricula}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <>
              <input type="hidden" name="veiculo_id" value={veiculoId} />
              <strong>{veiculos[0]?.matricula}</strong>
            </>
          )}
        </div>
      </div>

      <div className="campos-grandes">
        <label>
          Litros
          <input name="litros" value={litros} onChange={(e) => setLitros(e.target.value)} inputMode="decimal" required placeholder="0,00" />
        </label>
        <label>
          Total pago (€)
          <input name="total" value={total} onChange={(e) => setTotal(e.target.value)} inputMode="decimal" required placeholder="0,00" />
        </label>
        <label className="campo-largo">
          Quilómetros do camião {ultimo ? <span className="ajuda">último: {ultimo.toLocaleString("pt-PT")}</span> : null}
          <input name="km" value={km} onChange={(e) => setKm(e.target.value)} inputMode="numeric" placeholder="ex.: 612 480" />
        </label>
      </div>

      <fieldset className="sem-borda">
        <legend>Produto e pagamento</legend>
        <div className="opcoes-grandes">
          <label className={`opcao-grande${produto === "gasoleo" ? " escolhida" : ""}`}>
            <input type="radio" name="produto" value="gasoleo" checked={produto === "gasoleo"} onChange={() => setProduto("gasoleo")} /> Gasóleo
          </label>
          <label className={`opcao-grande${produto === "adblue" ? " escolhida" : ""}`}>
            <input type="radio" name="produto" value="adblue" checked={produto === "adblue"} onChange={() => setProduto("adblue")} /> AdBlue
          </label>
          <label className={`opcao-grande${pagoPor === "empresa" ? " escolhida" : ""}`}>
            <input type="radio" name="pago_por" value="empresa" checked={pagoPor === "empresa"} onChange={() => setPagoPor("empresa")} /> Cartão frota
          </label>
          <label className={`opcao-grande${pagoPor === "motorista" ? " escolhida" : ""}`}>
            <input type="radio" name="pago_por" value="motorista" checked={pagoPor === "motorista"} onChange={() => setPagoPor("motorista")} /> Paguei eu
          </label>
        </div>
      </fieldset>

      <details>
        <summary>Posto e data</summary>
        <div className="campos">
          <label>
            Posto
            <input name="posto" value={posto} onChange={(e) => setPosto(e.target.value)} placeholder="Repsol · Irún" />
          </label>
          <label>
            Data
            <input name="data" type="date" value={data} max={hoje} onChange={(e) => setData(e.target.value)} />
          </label>
        </div>
      </details>

      {(precoLitro || consumo) && (
        <div className="abastecer-resumo">
          {precoLitro && (
            <div>
              Preço/litro<strong>{fmt(precoLitro, 3)} €</strong>
            </div>
          )}
          {percorridos && (
            <div>
              Desde o último<strong>{percorridos.toLocaleString("pt-PT")} km</strong>
            </div>
          )}
          {consumo && (
            <div>
              Consumo<strong className={consumo > 40 || consumo < 20 ? "texto-erro" : "texto-ok"}>{fmt(consumo, 1)} l/100</strong>
            </div>
          )}
        </div>
      )}

      <button type="submit" className="btn btn-primario btn-enorme" disabled={aEnviar || aLer}>
        {aEnviar ? "A guardar…" : "Guardar abastecimento"}
      </button>
    </form>
  );
}
