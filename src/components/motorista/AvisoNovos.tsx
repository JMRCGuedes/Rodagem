import { marcarVistos } from "@/modules/motorista/actions";
import { ActionForm } from "@/components/ActionForm";

/** Aviso de serviços novos/alterados com o botão "Visto" (usado também no ecrã Hoje). */
export function AvisoNovos({ n }: { n: number }) {
  return (
    <section className="cartao fin-aviso aviso-novo">
      <span>
        <strong>{n === 1 ? "1 serviço novo ou alterado" : `${n} serviços novos ou alterados`}</strong>
        <br />
        <span className="small">Vê os detalhes e confirma que viste.</span>
      </span>
      <ActionForm action={marcarVistos} submitLabel="Visto" className="form-visto">
        {null}
      </ActionForm>
    </section>
  );
}
