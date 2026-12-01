export type NomeIcone = "planeamento" | "cargas" | "painel" | "servicos" | "frota" | "alertas" | "motoristas" | "mais" | "menu" | "fechar" | "sair" | "hoje" | "semana" | "abastecer" | "documentos";

const PATHS: Record<NomeIcone, string> = {
  planeamento: "M4 5h16v15H4zM4 10h16M9 5v15M8 3v4M16 3v4",
  cargas: "M3 7l9-4 9 4-9 4zM3 7v10l9 4 9-4V7M12 11v10",
  painel: "M3 3h7v9H3zM14 3h7v5h-7zM14 12h7v9h-7zM3 16h7v5H3z",
  servicos: "M4 6h16M4 12h16M4 18h10",
  frota: "M2 7h11v9H2zM13 10h4l3 3v3h-7zM6 19a2 2 0 1 0 0-.01M17 19a2 2 0 1 0 0-.01",
  alertas: "M12 3a6 6 0 0 0-6 6v4l-2 3h16l-2-3V9a6 6 0 0 0-6-6zM10 19a2 2 0 0 0 4 0",
  motoristas: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0",
  mais: "M5 12h.01M12 12h.01M19 12h.01",
  menu: "M4 7h16M4 12h16M4 17h16",
  fechar: "M6 6l12 12M18 6L6 18",
  sair: "M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10",
  hoje: "M12 3v2M12 19v2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M3 12h2M19 12h2M5.6 18.4L7 17M17 7l1.4-1.4M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z",
  semana: "M4 5h16v15H4zM4 10h16M8 3v4M16 3v4M8 14h2M12 14h2M16 14h.01M8 17h2",
  abastecer: "M4 21V5a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v16M3 21h12M4 10h10M14 8l3 3v6a1.5 1.5 0 0 0 3 0V9l-3-3",
  documentos: "M7 3h7l5 5v13H7zM14 3v5h5M10 13h6M10 17h6",
};

export function Icone({ nome, tamanho = 22 }: { nome: NomeIcone; tamanho?: number }) {
  return (
    <svg
      width={tamanho}
      height={tamanho}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={nome === "mais" ? 3 : 1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={PATHS[nome]} />
    </svg>
  );
}
