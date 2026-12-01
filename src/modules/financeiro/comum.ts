/** Rótulos, meses e formatação partilhados pelas páginas financeiras. */

export const CATEGORIAS_CUSTO = {
  combustivel: "Combustível",
  adblue: "AdBlue",
  portagens: "Portagens",
  manutencao: "Manutenção",
  pneus: "Pneus",
  lavagem: "Lavagens",
  ajudas_custo: "Ajudas de custo",
  multas: "Multas",
  estacionamento: "Estacionamento",
  outros: "Outros",
} as const;
export type CategoriaCusto = keyof typeof CATEGORIAS_CUSTO;
export const LISTA_CATEGORIAS_CUSTO = Object.keys(CATEGORIAS_CUSTO) as CategoriaCusto[];

export const CATEGORIAS_FIXO = {
  leasing: "Leasing / renting",
  salarios: "Salários e encargos",
  seguros: "Seguros",
  iuc: "IUC",
  gps: "GPS e tacógrafo remoto",
  outros: "Outros fixos",
} as const;
export type CategoriaFixo = keyof typeof CATEGORIAS_FIXO;
export const LISTA_CATEGORIAS_FIXO = Object.keys(CATEGORIAS_FIXO) as CategoriaFixo[];

/** Cores das etiquetas por categoria (fundo, texto). */
export const COR_CATEGORIA: Record<string, [string, string]> = {
  combustivel: ["#eaf0fd", "#1d3f99"],
  adblue: ["#eaf0fd", "#1d3f99"],
  portagens: ["#f1ecfd", "#5b3fc4"],
  manutencao: ["#fff4e0", "#a15c00"],
  pneus: ["#f1f3f6", "#475569"],
  lavagem: ["#f1f3f6", "#475569"],
  ajudas_custo: ["#eaf6ef", "#1a7a45"],
  multas: ["#fdecec", "#b42318"],
  estacionamento: ["#f1f3f6", "#475569"],
  outros: ["#f1f3f6", "#475569"],
};

const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];

export function mesAtual() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Lisbon", year: "numeric", month: "2-digit" }).format(new Date()).slice(0, 7);
}

export function mesValido(v: string | undefined | null, padrao = mesAtual()) {
  return v && /^\d{4}-(0[1-9]|1[0-2])$/.test(v) ? v : padrao;
}

export function somarMeses(mes: string, n: number) {
  const [a, m] = mes.split("-").map(Number) as [number, number];
  const total = a * 12 + (m - 1) + n;
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, "0")}`;
}

/** Primeiro dia do mês e primeiro dia do mês seguinte ("AAAA-MM-DD"). */
export function limitesMes(mes: string) {
  return { inicio: `${mes}-01`, fim: `${somarMeses(mes, 1)}-01` };
}

export function rotuloMes(mes: string) {
  const [a, m] = mes.split("-").map(Number) as [number, number];
  return `${MESES[m - 1]} ${a}`;
}

export function rotuloMesCurto(mes: string) {
  return MESES[Number(mes.slice(5, 7)) - 1]!.slice(0, 3);
}

export function capitalizar(t: string) {
  return t.charAt(0).toUpperCase() + t.slice(1);
}

/** 12 345 € (sem cêntimos), com sinal de menos tipográfico. */
export function eur(v: number, casas = 0) {
  const s = Math.abs(v).toLocaleString("pt-PT", { minimumFractionDigits: casas, maximumFractionDigits: casas });
  return `${v < 0 ? "−" : ""}${s} €`;
}

export function pct(v: number, casas = 1) {
  return `${v < 0 ? "−" : ""}${Math.abs(v).toFixed(casas).replace(".", ",")}%`;
}

export function num(v: number, casas = 0) {
  return v.toLocaleString("pt-PT", { minimumFractionDigits: casas, maximumFractionDigits: casas });
}

/** Valor de um custo fixo num mês (0 se não estiver ativo nesse mês). */
export function fixoNoMes(f: { valor_mensal: string | number; inicio: string; fim: string | null }, mes: string) {
  const { inicio, fim } = limitesMes(mes);
  if (f.inicio >= fim) return 0;
  if (f.fim && f.fim < inicio) return 0;
  return Number(f.valor_mensal);
}
