import Link from "next/link";
import { capitalizar, mesAtual, rotuloMes, somarMeses } from "@/modules/financeiro/comum";

/** ‹ novembro 2026 › — navegação por mês, mantendo os outros filtros da página. */
export function MesNav({ base, mes, extra = {} }: { base: string; mes: string; extra?: Record<string, string | undefined> }) {
  const url = (m: string) => {
    const p = new URLSearchParams();
    p.set("mes", m);
    for (const [k, v] of Object.entries(extra)) if (v) p.set(k, v);
    return `${base}?${p.toString()}`;
  };
  const atual = mesAtual();
  return (
    <nav className="semana-nav" aria-label="Mudar de mês">
      <Link href={url(somarMeses(mes, -1))} aria-label="Mês anterior">
        ‹
      </Link>
      <Link href={url(atual)} aria-current={mes === atual ? "page" : undefined} style={{ minWidth: 150 }}>
        {capitalizar(rotuloMes(mes))}
      </Link>
      {mes < atual ? (
        <Link href={url(somarMeses(mes, 1))} aria-label="Mês seguinte">
          ›
        </Link>
      ) : (
        <span aria-hidden="true" style={{ minWidth: 42, display: "inline-flex", alignItems: "center", justifyContent: "center", color: "var(--ink-4)", borderLeft: "1px solid var(--line)" }}>
          ›
        </span>
      )}
    </nav>
  );
}
