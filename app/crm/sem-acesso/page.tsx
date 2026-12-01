import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { obterAcesso } from "@/lib/crm/acesso";
import { inicioDoPapel, unidadeDoHost } from "@/lib/crm/unidades";
import { PortalShell } from "../PortalShell";

export const metadata: Metadata = {
  title: "Sem acesso — CRM Alpinea",
  robots: { index: false, follow: false },
};
export const dynamic = "force-dynamic";

export default async function SemAcessoPage() {
  const acesso = await obterAcesso();
  // Quem tem acesso (ex.: aba antiga, ou acesso liberado depois) não fica
  // preso aqui — vai para o início certo do papel.
  if (acesso) {
    const inicio = inicioDoPapel(acesso.papel, unidadeDoHost((await headers()).get("host")), acesso.permissoes?.crms ?? []);
    if (inicio !== "/crm/sem-acesso") redirect(inicio);
  }
  return (
    <PortalShell titulo="CRM" empresa="Alpinea" usuario={acesso?.email ?? ""}>
      <div className="mx-auto max-w-md rounded-2xl border border-black/5 bg-white p-6 text-center">
        <h1 className="text-lg font-medium">Seu acesso ainda não foi liberado</h1>
        <p className="mt-2 text-sm text-[#626B75]">
          Peça para a equipe da Alpinea liberar o seu usuário. Se a sua empresa foi desativada, fale com o seu contato na Alpinea.
        </p>
      </div>
    </PortalShell>
  );
}
