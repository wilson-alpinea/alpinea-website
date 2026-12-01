import Link from "next/link";
import type { Metadata } from "next";
import { createAdminClient } from "@/lib/supabase/admin";
import { exigirAdmin } from "@/lib/crm/acesso";
import { PRODUTO_PRINCIPAL_LABEL, isProdutoPrincipal } from "@/lib/crm/produtos";
import type { EstagioEntrega } from "@/lib/crm/types";
import {
  FASES,
  LADO_COR,
  LADO_LABEL,
  bolaDoHandover,
  diasAteViagem,
  faseDoHandover,
  hojeSp,
  totaisPorMoeda,
  type Fase,
  type Handover,
  type Lado,
  type Pendencia,
  type Subcontratacao,
} from "@/lib/crm/handover";
import { SOMBRA, dataCurta } from "../components/PainelUi";

// Handover Comercial → Execução (Wilson, 01/dez/2026 — migração 046).
// Quadro de todas as vendas fechadas: em que fase cada uma está e com
// quem está a bola. Os dois lados olham a mesma tela.

export const metadata: Metadata = {
  title: "Handover — CRM Alpinea",
  robots: { index: false, follow: false, nocache: true, googleBot: { index: false, follow: false } },
};
export const dynamic = "force-dynamic";

type ClienteLinha = {
  id: string;
  nome: string;
  data_viagem: string | null;
  estagio_entrega: EstagioEntrega | null;
  produto_principal: string | null;
  responsavel_id: string | null;
};

type Item = {
  cliente: ClienteLinha;
  handover: Handover | null;
  fase: Fase;
  bola: ReturnType<typeof bolaDoHandover>;
  dias: number | null;
};

function filtroHref(atual: { lado?: string; meus?: string; encerrados?: string }, muda: Record<string, string | undefined>) {
  const p = new URLSearchParams();
  const novo = { ...atual, ...muda };
  for (const [k, v] of Object.entries(novo)) if (v) p.set(k, v);
  const q = p.toString();
  return `/crm/handover${q ? `?${q}` : ""}`;
}

function Pill({ href, ativo, children }: { href: string; ativo: boolean; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      aria-current={ativo ? "page" : undefined}
      className={`rounded-full border px-3.5 py-1.5 text-[13px] font-medium transition ${ativo ? "border-[#20252B] bg-[#20252B] text-white" : "border-black/10 bg-white text-[#3A424B] hover:border-black/30"}`}
    >
      {children}
    </Link>
  );
}

function CartaoItem({ item, nomes }: { item: Item; nomes: Map<string, string> }) {
  const { cliente, handover: h, bola, dias } = item;
  const com = bola.com;
  const respId = com === "comercial" ? h?.responsavel_comercial_id ?? cliente.responsavel_id : com === "execucao" ? h?.responsavel_execucao_id : null;
  const resp = respId ? nomes.get(respId) : null;
  const urgente = dias != null && dias >= 0 && dias <= 30 && ["preparar", "revisar", "roteiro_elaboracao", "roteiro_entregue"].includes(item.fase);
  return (
    <li>
      <Link
        href={`/crm/handover/${cliente.id}`}
        className={`block rounded-xl border border-black/[0.07] bg-white p-3.5 transition hover:border-black/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#24476B]/30 ${SOMBRA}`}
      >
        <div className="flex items-start justify-between gap-2">
          <p className="font-medium leading-snug text-[#20252B]">{cliente.nome}</p>
          {h?.relevancia && h.relevancia !== "normal" && (
            <span className="shrink-0 rounded-full bg-[#FFF4DE] px-2 py-0.5 text-[11px] font-medium text-[#946200]">{h.relevancia === "vip" ? "VIP" : "Alta"}</span>
          )}
        </div>
        <p className="mt-0.5 text-[12px] text-[#626B75]">
          {cliente.produto_principal && isProdutoPrincipal(cliente.produto_principal) ? PRODUTO_PRINCIPAL_LABEL[cliente.produto_principal] : "Viagem"}
          {cliente.data_viagem ? ` · embarque ${dataCurta(cliente.data_viagem)}` : " · sem data de viagem"}
        </p>
        {dias != null && dias >= 0 && item.fase !== "encerrado" && item.fase !== "apuracao" && (
          <p className={`mt-1 text-[12px] font-medium ${urgente ? "text-[#B42318]" : "text-[#626B75]"}`}>{dias === 0 ? "Embarca hoje" : `Faltam ${dias} dias`}</p>
        )}
        {h?.status === "devolvido" && <p className="mt-2 rounded-md bg-[#FDEDEC] px-2 py-1 text-[12px] text-[#B42318]">Devolvido com pergunta</p>}
        {!h && <p className="mt-2 rounded-md bg-black/[0.04] px-2 py-1 text-[12px] text-[#59636F]">Handover não aberto</p>}
        {com && (
          <p className="mt-2.5 flex items-center gap-1.5 text-[12px]" style={{ color: LADO_COR[com].cor }}>
            <span aria-hidden="true" className="h-2 w-2 rounded-full" style={{ backgroundColor: LADO_COR[com].cor }} />
            Com {LADO_LABEL[com]}
            {resp ? ` · ${resp}` : ""}
          </p>
        )}
        {(["comercial", "execucao"] as Lado[]).map((l) =>
          bola.abertos[l].length ? (
            <p key={l} className="mt-1 text-[12px] text-[#59636F]">
              <span className="font-medium" style={{ color: LADO_COR[l].cor }}>
                {LADO_LABEL[l]}:
              </span>{" "}
              {bola.abertos[l].join(" · ")}
            </p>
          ) : null,
        )}
      </Link>
    </li>
  );
}

export default async function HandoverPage({ searchParams }: { searchParams: Promise<{ lado?: string; meus?: string; encerrados?: string }> }) {
  const sp = await searchParams;
  const acesso = await exigirAdmin();
  const admin = createAdminClient();
  const [rCli, rHand, rPend, rSub, rPerf] = await Promise.all([
    admin
      .from("clientes")
      .select("id, nome, data_viagem, estagio_entrega, produto_principal, responsavel_id")
      .eq("estagio", "fechado_ganho")
      .is("arquivado_em", null)
      .order("data_viagem", { ascending: true, nullsFirst: false })
      .limit(500),
    admin.from("handovers").select("*"),
    admin.from("handover_pendencias").select("handover_id, lado, concluida_em").is("concluida_em", null),
    admin.from("handover_fornecedores").select("handover_id, status, valor, moeda").in("status", ["prestado", "pagamento_solicitado"]),
    admin.from("perfis").select("id, nome, email"),
  ]);
  const semTabela = !!rHand.error;
  const handovers = new Map(((rHand.data ?? []) as Handover[]).map((h) => [h.cliente_id, h]));
  const pend = (rPend.data ?? []) as Pick<Pendencia, "handover_id" | "lado" | "concluida_em">[];
  const subs = (rSub.data ?? []) as Pick<Subcontratacao, "handover_id" | "status" | "valor" | "moeda">[];
  const nomes = new Map((rPerf.data ?? []).map((p) => [p.id as string, ((p.nome as string) || (p.email as string) || "").split(" ")[0]]));
  const hoje = hojeSp();

  const itens: Item[] = ((rCli.data ?? []) as ClienteLinha[]).map((c) => {
    const h = handovers.get(c.id) ?? null;
    const fase = faseDoHandover(h, c.estagio_entrega);
    const bola = bolaDoHandover(
      fase,
      h ? pend.filter((p) => p.handover_id === h.id) : [],
      h ? subs.filter((s) => s.handover_id === h.id) : [],
    );
    return { cliente: c, handover: h, fase, bola, dias: diasAteViagem(c.data_viagem, hoje) };
  });

  const ativos = itens.filter((i) => i.fase !== "encerrado");
  const comLado = (l: Lado) => ativos.filter((i) => i.bola.com === l || i.bola.abertos[l].length > 0);
  const meu = (i: Item) =>
    i.handover ? i.handover.responsavel_comercial_id === acesso.userId || i.handover.responsavel_execucao_id === acesso.userId : i.cliente.responsavel_id === acesso.userId;
  let visiveis = sp.encerrados ? itens : ativos;
  if (sp.lado === "comercial" || sp.lado === "execucao") {
    const l = sp.lado;
    visiveis = visiveis.filter((i) => i.bola.com === l || i.bola.abertos[l].length > 0);
  }
  if (sp.meus) visiveis = visiveis.filter(meu);
  const fasesVisiveis = FASES.filter((f) => f.valor !== "encerrado" || sp.encerrados);
  const aLiquidar = subs.filter((s) => s.status === "pagamento_solicitado");
  const embarques30 = ativos.filter((i) => i.dias != null && i.dias >= 0 && i.dias <= 30 && i.fase !== "apuracao").length;

  return (
    <div>
      <p className="mb-2 text-[13px] text-[#626B75]">Turismo</p>
      <h1 className="text-3xl font-medium md:text-4xl">Handover</h1>
      <p className="mt-2 max-w-2xl text-sm text-[#626B75]">
        Cada venda fechada passa do Comercial para a Execução por aqui. O quadro mostra em que fase está cada viagem e com quem está a bola.
      </p>

      {semTabela && <p className="mt-5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-amber-800">Rode a migração 046 no Supabase para usar o handover.</p>}

      <details className="mt-5 rounded-2xl border border-black/[0.06] bg-white p-5 text-sm">
        <summary className="cursor-pointer font-medium text-[#20252B]">Como funciona</summary>
        <ol className="mt-3 list-decimal space-y-1.5 pl-5 text-[#3A424B]">
          <li>
            <strong style={{ color: LADO_COR.comercial.cor }}>Comercial</strong> fecha a venda e preenche o dossiê: o que já foi vendido, quem viaja, cuidados, o que já foi feito e os valores combinados. Depois clica em <em>Enviar para a Execução</em>.
          </li>
          <li>
            <strong style={{ color: LADO_COR.execucao.cor }}>Execução</strong> lê o dossiê e aceita, ou devolve com uma pergunta (que vira pendência do Comercial).
          </li>
          <li>Execução revisa o roteiro, valida com o cliente, fecha os fornecedores e acompanha a viagem, avançando a etapa a cada passo.</li>
          <li>Cada fornecedor prestado vira um <em>pedido de pagamento</em>: a Execução pede e o Comercial liquida.</li>
          <li>Viagem concluída: o Comercial faz a apuração do resultado e marca a distribuição.</li>
        </ol>
      </details>

      <div className="mt-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Link href={filtroHref(sp, { lado: "comercial" })} className="rounded-xl border border-black/5 bg-white p-4 hover:border-black/20">
          <p className="text-[13px]" style={{ color: LADO_COR.comercial.cor }}>
            Com o Comercial
          </p>
          <p className="mt-1 text-2xl font-medium tabular-nums">{comLado("comercial").length}</p>
        </Link>
        <Link href={filtroHref(sp, { lado: "execucao" })} className="rounded-xl border border-black/5 bg-white p-4 hover:border-black/20">
          <p className="text-[13px]" style={{ color: LADO_COR.execucao.cor }}>
            Com a Execução
          </p>
          <p className="mt-1 text-2xl font-medium tabular-nums">{comLado("execucao").length}</p>
        </Link>
        <div className="rounded-xl border border-black/5 bg-white p-4">
          <p className="text-[13px] text-[#626B75]">Pagamentos a liquidar</p>
          <p className="mt-1 text-2xl font-medium tabular-nums">{aLiquidar.length}</p>
          {aLiquidar.length > 0 && <p className="mt-0.5 text-[12px] text-[#626B75]">{totaisPorMoeda(aLiquidar).join(" + ")}</p>}
        </div>
        <div className="rounded-xl border border-black/5 bg-white p-4">
          <p className="text-[13px] text-[#626B75]">Embarques em 30 dias</p>
          <p className="mt-1 text-2xl font-medium tabular-nums">{embarques30}</p>
        </div>
      </div>

      <div className="mt-6 flex flex-wrap items-center gap-2">
        <Pill href={filtroHref(sp, { lado: undefined })} ativo={!sp.lado}>
          Todos
        </Pill>
        <Pill href={filtroHref(sp, { lado: "comercial" })} ativo={sp.lado === "comercial"}>
          Com o Comercial
        </Pill>
        <Pill href={filtroHref(sp, { lado: "execucao" })} ativo={sp.lado === "execucao"}>
          Com a Execução
        </Pill>
        <span aria-hidden="true" className="mx-1 h-5 w-px bg-black/10" />
        <Pill href={filtroHref(sp, { meus: sp.meus ? undefined : "1" })} ativo={!!sp.meus}>
          Só os meus
        </Pill>
        <Pill href={filtroHref(sp, { encerrados: sp.encerrados ? undefined : "1" })} ativo={!!sp.encerrados}>
          Mostrar encerrados
        </Pill>
      </div>

      {itens.length === 0 && !semTabela ? (
        <p className="mt-8 rounded-xl bg-black/[0.03] px-4 py-6 text-center text-sm text-[#626B75]">
          Nenhuma venda fechada ainda. Quando um cliente chegar em “Fechado — Ganho”, ele aparece aqui para o handover.
        </p>
      ) : (
        <div className="-mx-6 mt-5 overflow-x-auto px-6 pb-4 md:-mx-10 md:px-10">
          <div className="flex gap-3">
            {fasesVisiveis.map((f) => {
              const daFase = visiveis.filter((i) => i.fase === f.valor);
              const cor = f.lado ? LADO_COR[f.lado] : { cor: "#59636F", fundo: "#F1F3F5" };
              return (
                <section key={f.valor} aria-label={f.label} className="w-64 shrink-0 rounded-2xl p-2.5" style={{ backgroundColor: cor.fundo }}>
                  <header className="mb-2.5 px-1.5 pt-1">
                    <div className="flex items-center justify-between gap-2">
                      <h2 className="text-[13px] font-semibold" style={{ color: cor.cor }}>
                        {f.label}
                      </h2>
                      <span className="rounded-full bg-white/80 px-2 text-[12px] tabular-nums text-[#3A424B]">{daFase.length}</span>
                    </div>
                    <p className="mt-0.5 text-[11px] text-[#626B75]">{f.lado ? `Bola com ${LADO_LABEL[f.lado]}` : "—"}</p>
                  </header>
                  {daFase.length ? (
                    <ul className="space-y-2">
                      {daFase.map((i) => (
                        <CartaoItem key={i.cliente.id} item={i} nomes={nomes} />
                      ))}
                    </ul>
                  ) : (
                    <p className="px-1.5 pb-2 text-[12px] text-[#8A929B]">Nada aqui.</p>
                  )}
                </section>
              );
            })}
          </div>
        </div>
      )}
      <p className="mt-2 text-[12px] text-[#8A929B]">Os cards ficam em ordem de data de embarque. Vermelho: embarca em até 30 dias e o roteiro ainda não foi fechado.</p>
    </div>
  );
}
