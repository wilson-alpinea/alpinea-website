import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { createAdminClient } from "@/lib/supabase/admin";
import { exigirAdmin } from "@/lib/crm/acesso";
import { PRODUTOS_SECUNDARIOS, PRODUTO_PRINCIPAL_LABEL, PRODUTO_SECUNDARIO_LABEL, isProdutoPrincipal, isProdutoSecundario } from "@/lib/crm/produtos";
import { ESTAGIO_ENTREGA_LABEL } from "@/lib/crm/estagiosEntrega";
import type { EstagioEntrega } from "@/lib/crm/types";
import {
  APURACAO,
  FASES,
  FASE_INFO,
  LADO_COR,
  LADO_LABEL,
  PROXIMA_ENTREGA,
  PROXIMO_FORNECEDOR,
  RELEVANCIAS,
  STATUS_FORNECEDOR,
  bolaDoHandover,
  diasAteViagem,
  faseDoHandover,
  formatarValor,
  hojeSp,
  totaisPorMoeda,
  type EventoHandover,
  type Handover,
  type Lado,
  type Pendencia,
  type Subcontratacao,
} from "@/lib/crm/handover";
import {
  abrirHandover,
  aceitarHandover,
  adicionarPendencia,
  adicionarSubcontratacao,
  alternarPendencia,
  avancarEntrega,
  devolverHandover,
  excluirPendencia,
  excluirSubcontratacao,
  mudarStatusSubcontratacao,
  salvarApuracao,
  salvarDossie,
} from "@/app/crm/handoverActions";
import { SOMBRA, dataCurta, dataHora } from "../../components/PainelUi";

// Ficha do handover de uma venda (Wilson, 01/dez/2026 — migração 046).
// Em cima, "Agora": o próximo passo e com quem está a bola. Embaixo, o
// dossiê, as pendências de cada lado, os fornecedores e o histórico.

export const metadata: Metadata = {
  title: "Handover — CRM Alpinea",
  robots: { index: false, follow: false, nocache: true, googleBot: { index: false, follow: false } },
};
export const dynamic = "force-dynamic";

const CAMPO = "w-full rounded-xl border border-[#D5DAE0] bg-white px-3.5 py-2.5 text-sm text-[#20252B] placeholder-[#9AA2AB] outline-none transition focus:border-[#24476B] focus:ring-2 focus:ring-[#24476B]/25";
const ROTULO = "mb-1 block text-[13px] text-[#626B75]";
const CARTAO = `rounded-2xl border border-black/[0.06] bg-white p-5 md:p-6 ${SOMBRA}`;
const BOTAO = "rounded-xl bg-[#1C3A5E] px-5 py-2.5 text-sm font-medium text-white transition hover:bg-[#254a73]";
const BOTAO_SEC = "rounded-xl border border-black/15 bg-white px-4 py-2.5 text-sm font-medium text-[#20252B] transition hover:border-black/35";

function Titulo({ children, lado, extra }: { children: React.ReactNode; lado?: Lado; extra?: React.ReactNode }) {
  return (
    <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
      <h2 className="text-lg font-medium" style={{ color: lado ? LADO_COR[lado].cor : "#20252B" }}>
        {children}
      </h2>
      {extra}
    </div>
  );
}

function CampoTexto({ nome, rotulo, valor, placeholder, linhas = 3 }: { nome: string; rotulo: string; valor: string | null; placeholder?: string; linhas?: number }) {
  return (
    <label className="block">
      <span className={ROTULO}>{rotulo}</span>
      <textarea name={nome} rows={linhas} defaultValue={valor ?? ""} maxLength={4000} placeholder={placeholder} className={CAMPO} />
    </label>
  );
}

export default async function HandoverDetalhePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string; erro?: string }> }) {
  const { id } = await params;
  const { ok, erro } = await searchParams;
  await exigirAdmin();
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const admin = createAdminClient();
  const { data: cliente } = await admin.from("clientes").select("*").eq("id", id).maybeSingle();
  if (!cliente) notFound();

  const { data: hData, error: hErro } = await admin.from("handovers").select("*").eq("cliente_id", id).maybeSingle();
  const h = (hData ?? null) as Handover | null;
  const [rPend, rSub, rEv, rPerf, rForn] = await Promise.all([
    h ? admin.from("handover_pendencias").select("*").eq("handover_id", h.id).order("created_at") : Promise.resolve({ data: [] }),
    h ? admin.from("handover_fornecedores").select("*").eq("handover_id", h.id).order("data_servico", { ascending: true, nullsFirst: false }).order("created_at") : Promise.resolve({ data: [] }),
    h ? admin.from("handover_eventos").select("id, autor, texto, created_at").eq("handover_id", h.id).order("created_at", { ascending: false }).limit(80) : Promise.resolve({ data: [] }),
    admin.from("perfis").select("id, nome, email, papel"),
    admin.from("fornecedores").select("id, nome").order("nome").limit(1000),
  ]);
  const pendencias = (rPend.data ?? []) as Pendencia[];
  const subs = (rSub.data ?? []) as Subcontratacao[];
  const eventos = (rEv.data ?? []) as EventoHandover[];
  const perfis = (rPerf.data ?? []) as { id: string; nome: string | null; email: string | null; papel: string | null }[];
  const equipe = perfis.filter((p) => p.papel === "admin" || p.papel === "consultor");
  const nomeDe = (pid: string | null | undefined) => {
    const p = perfis.find((x) => x.id === pid);
    return p ? p.nome || p.email || "—" : null;
  };
  const fornecedores = (rForn.data ?? []) as { id: string; nome: string }[];
  const nomeFornecedor = (s: Subcontratacao) => (s.executado_internamente ? "Feito por nós" : fornecedores.find((f) => f.id === s.fornecedor_id)?.nome ?? s.fornecedor_nome ?? "—");

  const estagioEntrega = (cliente.estagio_entrega ?? null) as EstagioEntrega | null;
  const fase = faseDoHandover(h, estagioEntrega);
  const bola = bolaDoHandover(fase, pendencias, subs);
  const info = FASE_INFO[fase];
  const indiceFase = FASES.findIndex((f) => f.valor === fase);
  const hoje = hojeSp();
  const dias = diasAteViagem(cliente.data_viagem as string | null, hoje);
  const respAgora = bola.com === "comercial" ? nomeDe(h?.responsavel_comercial_id ?? cliente.responsavel_id) : bola.com === "execucao" ? nomeDe(h?.responsavel_execucao_id) : null;
  const proxima = estagioEntrega ? PROXIMA_ENTREGA[estagioEntrega] : undefined;
  const fechado = cliente.estagio === "fechado_ganho";
  const produtoPrincipal = (cliente.produto_principal ?? null) as string | null;
  const produto = produtoPrincipal && isProdutoPrincipal(produtoPrincipal) ? PRODUTO_PRINCIPAL_LABEL[produtoPrincipal] : "Viagem";

  return (
    <div>
      <p className="mb-2 text-[13px] text-[#626B75]">
        <Link href="/crm/handover" className="hover:underline">
          ← Handover
        </Link>
      </p>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-3xl font-medium md:text-4xl">{cliente.nome}</h1>
          <p className="mt-2 text-sm text-[#626B75]">
            {produto}
            {cliente.data_viagem ? ` · embarque ${dataCurta(cliente.data_viagem)}` : " · sem data de viagem"}
            {dias != null && dias >= 0 && fase !== "apuracao" && fase !== "encerrado" ? ` · faltam ${dias} dias` : ""}
            {h && h.relevancia !== "normal" ? ` · relevância ${h.relevancia === "vip" ? "VIP" : "alta"}` : ""}
          </p>
        </div>
        <Link href={`/crm/clientes/${id}`} className={BOTAO_SEC}>
          Ficha do cliente
        </Link>
      </div>

      {ok && <p className="mt-5 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-800">{ok}</p>}
      {erro && <p className="mt-5 rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-700">{erro}</p>}
      {hErro && <p className="mt-5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-amber-800">Rode a migração 046 no Supabase para usar o handover.</p>}

      {/* Linha do tempo das fases */}
      <ol className="mt-6 flex gap-1 overflow-x-auto pb-1" aria-label="Fases do handover">
        {FASES.map((f, i) => {
          const cor = f.lado ? LADO_COR[f.lado].cor : "#59636F";
          const passada = i < indiceFase;
          const atual = i === indiceFase;
          return (
            <li key={f.valor} aria-current={atual ? "step" : undefined} className="min-w-[7.5rem] flex-1">
              <span className="block h-1.5 rounded-full" style={{ backgroundColor: passada || atual ? cor : "#DDE3EA", opacity: passada ? 0.55 : 1 }} />
              <span className={`mt-1.5 block text-[11px] leading-tight ${atual ? "font-semibold" : "text-[#8A929B]"}`} style={atual ? { color: cor } : undefined}>
                {f.label}
              </span>
            </li>
          );
        })}
      </ol>

      {!h ? (
        <section className={`mt-6 ${CARTAO} border-t-[3px]`} style={{ borderTopColor: LADO_COR.comercial.cor }}>
          <Titulo lado="comercial">Handover ainda não aberto</Titulo>
          {fechado ? (
            <>
              <p className="text-sm text-[#3A424B]">
                Venda fechada. Abra o handover para registrar o dossiê e passar a viagem para a Execução. Os produtos da oportunidade já entram como “já vendido”.
              </p>
              {!hErro && (
                <form action={abrirHandover.bind(null, id)} className="mt-4">
                  <button type="submit" className={BOTAO}>
                    Abrir handover
                  </button>
                </form>
              )}
            </>
          ) : (
            <p className="text-sm text-[#3A424B]">O handover começa quando o cliente chega em “Fechado — Ganho” no funil de vendas.</p>
          )}
        </section>
      ) : (
        <>
          {/* AGORA: próximo passo */}
          <section
            className={`mt-6 rounded-2xl border border-t-[3px] border-black/[0.06] p-5 md:p-6 ${SOMBRA}`}
            style={{ backgroundColor: bola.com ? LADO_COR[bola.com].fundo : "#F7F7F5", borderTopColor: bola.com ? LADO_COR[bola.com].cor : "#59636F" }}
          >
            <p className="text-[12px] font-medium uppercase tracking-[0.14em]" style={{ color: bola.com ? LADO_COR[bola.com].cor : "#59636F" }}>
              Agora · {bola.com ? `com ${LADO_LABEL[bola.com]}${respAgora ? ` (${respAgora})` : ""}` : "encerrado"}
            </p>
            <p className="mt-1.5 text-lg font-medium text-[#20252B]">{info.passo}</p>
            {(["comercial", "execucao"] as Lado[]).some((l) => bola.abertos[l].length) && (
              <p className="mt-1.5 text-[13px] text-[#3A424B]">
                Em aberto —{" "}
                {(["comercial", "execucao"] as Lado[])
                  .filter((l) => bola.abertos[l].length)
                  .map((l) => `${LADO_LABEL[l]}: ${bola.abertos[l].join(", ")}`)
                  .join(" · ")}
              </p>
            )}

            {fase === "preparar" && (
              <div className="mt-4">
                {h.status === "devolvido" && h.pergunta_devolucao && (
                  <p className="mb-3 rounded-xl border border-[#B42318]/15 bg-white px-4 py-3 text-sm text-[#3A424B]">
                    <span className="font-medium text-[#B42318]">A Execução devolveu: </span>
                    {h.pergunta_devolucao}
                  </p>
                )}
                <a href="#dossie" className={BOTAO}>
                  Preencher o dossiê
                </a>
              </div>
            )}

            {fase === "revisar" && (
              <div className="mt-4 grid gap-3 md:grid-cols-[auto_1fr] md:items-start">
                <form action={aceitarHandover.bind(null, id)}>
                  <button type="submit" className={BOTAO} style={{ backgroundColor: LADO_COR.execucao.cor }}>
                    Aceitar handover
                  </button>
                </form>
                <form action={devolverHandover.bind(null, id)} className="flex flex-col gap-2 sm:flex-row">
                  <input name="pergunta" required maxLength={2000} className={CAMPO} placeholder="Falta algo? Escreva a pergunta e devolva ao Comercial" />
                  <button type="submit" className={`${BOTAO_SEC} shrink-0`}>
                    Devolver
                  </button>
                </form>
              </div>
            )}

            {proxima && h.status === "aceito" && fase !== "apuracao" && fase !== "encerrado" && (
              <form action={avancarEntrega.bind(null, id)} className="mt-4 flex flex-wrap items-end gap-3">
                <input type="hidden" name="estagio" value={proxima} />
                <label>
                  <span className={ROTULO}>Data</span>
                  <input type="date" name="data" defaultValue={hoje} className={CAMPO} />
                </label>
                <button type="submit" className={BOTAO} style={{ backgroundColor: LADO_COR.execucao.cor }}>
                  Avançar para “{ESTAGIO_ENTREGA_LABEL[proxima]}”
                </button>
              </form>
            )}

            {fase === "apuracao" && (
              <a href="#apuracao" className={`mt-4 inline-block ${BOTAO}`}>
                Ir para a apuração
              </a>
            )}
          </section>

          <div className="mt-6 grid gap-6 lg:grid-cols-[1.35fr_1fr]">
            {/* DOSSIÊ */}
            <section id="dossie" className={`scroll-mt-32 ${CARTAO} border-t-[3px]`} style={{ borderTopColor: LADO_COR.comercial.cor }}>
              <Titulo
                lado="comercial"
                extra={
                  <span className="text-[12px] text-[#8A929B]">
                    {h.status === "aceito" && h.aceito_em ? `Aceito em ${dataHora(h.aceito_em)}` : h.status === "enviado" && h.enviado_em ? `Enviado em ${dataHora(h.enviado_em)}` : "Rascunho"}
                  </span>
                }
              >
                Dossiê do handover
              </Titulo>
              <form action={salvarDossie.bind(null, id)} className="space-y-4">
                <div className="grid gap-4 sm:grid-cols-2">
                  <label>
                    <span className={ROTULO}>Responsável no Comercial</span>
                    <select name="responsavel_comercial_id" defaultValue={h.responsavel_comercial_id ?? ""} className={CAMPO}>
                      <option value="">—</option>
                      {equipe.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.nome || p.email}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    <span className={ROTULO}>Responsável na Execução</span>
                    <select name="responsavel_execucao_id" defaultValue={h.responsavel_execucao_id ?? ""} className={CAMPO}>
                      <option value="">—</option>
                      {equipe.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.nome || p.email}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                <fieldset>
                  <legend className={ROTULO}>Já vendido / emitido</legend>
                  <div className="flex flex-wrap gap-2">
                    {PRODUTOS_SECUNDARIOS.map((p) => (
                      <label key={p.valor} className="flex cursor-pointer items-center gap-1.5 rounded-full border border-[#D5DAE0] bg-white px-3 py-1 text-[13px] has-[:checked]:border-[#24476B] has-[:checked]:bg-[#F2F6FC]">
                        <input type="checkbox" name="ja_vendido" value={p.valor} defaultChecked={h.ja_vendido.includes(p.valor)} className="h-3.5 w-3.5 accent-[#24476B]" />
                        {p.label}
                      </label>
                    ))}
                  </div>
                </fieldset>

                <CampoTexto nome="resumo" rotulo="Resumo da venda *" valor={h.resumo} placeholder="Como o cliente chegou, o que foi vendido e o que ficou combinado." />
                <CampoTexto nome="grupo" rotulo="Quem viaja *" valor={h.grupo} linhas={2} placeholder="Ex.: 4 mulheres — 2 senhoras idosas e 2 na faixa dos 40." />
                <CampoTexto nome="cuidados" rotulo="Cuidados na execução" valor={h.cuidados} placeholder="Ritmo, mobilidade, distâncias, restrições alimentares, idioma…" />
                <CampoTexto nome="interesses" rotulo="Interesses já conhecidos" valor={h.interesses} placeholder="O que já se sabe — para não perguntar de novo ao cliente." />
                <CampoTexto nome="ja_feito" rotulo="O que o Comercial já fez" valor={h.ja_feito} placeholder="Ex.: reuniões presenciais já feitas; passagem e hotel emitidos." />
                <CampoTexto nome="cronograma" rotulo="Cronograma atual" valor={h.cronograma} placeholder="Link ou resumo do cronograma pré-montado." />
                <CampoTexto nome="valores" rotulo="Valores combinados" valor={h.valores} linhas={2} placeholder="Quanto o cliente pagou e quanto sobra para fornecedores." />
                <div className="grid gap-4 sm:grid-cols-2">
                  <label>
                    <span className={ROTULO}>Quem mais tem contexto</span>
                    <input name="contato_apoio" defaultValue={h.contato_apoio ?? ""} maxLength={300} className={CAMPO} placeholder="Ex.: a consultora que trouxe o cliente" />
                  </label>
                  <label>
                    <span className={ROTULO}>Relevância do cliente</span>
                    <select name="relevancia" defaultValue={h.relevancia} className={CAMPO}>
                      {RELEVANCIAS.map((r) => (
                        <option key={r.valor} value={r.valor}>
                          {r.label}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                <div className="flex flex-wrap items-center gap-3 pt-1">
                  {(h.status === "rascunho" || h.status === "devolvido") && (
                    <button type="submit" name="enviar" value="1" className={BOTAO}>
                      {h.status === "devolvido" ? "Responder e reenviar" : "Enviar para a Execução"}
                    </button>
                  )}
                  <button type="submit" name="enviar" value="0" className={BOTAO_SEC}>
                    Salvar
                  </button>
                  {h.status === "enviado" && <span className="text-[13px] text-[#626B75]">Aguardando a Execução aceitar.</span>}
                  {h.updated_by_email && <span className="text-[12px] text-[#8A929B]">Última alteração: {h.updated_by_email}</span>}
                </div>
              </form>
            </section>

            {/* PENDÊNCIAS */}
            <section id="pendencias" className={`scroll-mt-32 ${CARTAO} self-start`}>
              <Titulo>Pendências</Titulo>
              {(["comercial", "execucao"] as Lado[]).map((l) => {
                const lista = pendencias.filter((p) => p.lado === l);
                const abertas = lista.filter((p) => !p.concluida_em);
                const feitas = lista.filter((p) => p.concluida_em);
                return (
                  <div key={l} className="mb-5">
                    <p className="mb-2 text-[13px] font-semibold" style={{ color: LADO_COR[l].cor }}>
                      {LADO_LABEL[l]} {abertas.length ? `· ${abertas.length} em aberto` : ""}
                    </p>
                    {lista.length === 0 && <p className="text-[13px] text-[#8A929B]">Nada pendente.</p>}
                    <ul className="space-y-1.5">
                      {[...abertas, ...feitas].map((p) => {
                        const atrasada = !p.concluida_em && p.prazo && p.prazo < hoje;
                        return (
                          <li key={p.id} className="flex items-start gap-2.5 text-sm">
                            <form action={alternarPendencia.bind(null, id, p.id, !p.concluida_em)}>
                              <button
                                type="submit"
                                aria-label={p.concluida_em ? "Reabrir pendência" : "Marcar como resolvida"}
                                className="mt-0.5 flex h-[18px] w-[18px] items-center justify-center rounded border"
                                style={{ borderColor: LADO_COR[l].cor, backgroundColor: p.concluida_em ? LADO_COR[l].cor : "white" }}
                              >
                                {p.concluida_em && (
                                  <svg aria-hidden="true" viewBox="0 0 16 16" className="h-3 w-3 text-white" fill="none" stroke="currentColor" strokeWidth="2.2">
                                    <path d="M3.5 8.5l3 3 6-7" strokeLinecap="round" strokeLinejoin="round" />
                                  </svg>
                                )}
                              </button>
                            </form>
                            <div className="min-w-0 flex-1">
                              <p className={p.concluida_em ? "text-[#8A929B] line-through" : "text-[#20252B]"}>{p.texto}</p>
                              <p className="text-[11px] text-[#8A929B]">
                                {p.prazo && <span className={atrasada ? "font-medium text-[#B42318]" : ""}>prazo {dataCurta(p.prazo)} · </span>}
                                {p.concluida_em ? `resolvida por ${p.concluida_por ?? "—"}` : `criada por ${p.criado_por ?? "—"}`}
                              </p>
                            </div>
                            <form action={excluirPendencia.bind(null, id, p.id)}>
                              <button type="submit" aria-label="Excluir pendência" className="text-[13px] text-[#8A929B] hover:text-[#B42318]">
                                ×
                              </button>
                            </form>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                );
              })}
              <form action={adicionarPendencia.bind(null, id)} className="space-y-2 border-t border-black/5 pt-4">
                <p className="text-[13px] font-medium text-[#20252B]">Nova pendência</p>
                <input name="texto" required maxLength={1000} className={CAMPO} placeholder="Ex.: confirmar alergias com a cliente" />
                <div className="flex flex-wrap gap-2">
                  <select name="lado" defaultValue={bola.com === "execucao" ? "comercial" : "execucao"} className={`${CAMPO} w-auto`} aria-label="Para quem">
                    <option value="execucao">Para a Execução</option>
                    <option value="comercial">Para o Comercial</option>
                  </select>
                  <input type="date" name="prazo" className={`${CAMPO} w-auto`} aria-label="Prazo" />
                  <button type="submit" className={BOTAO_SEC}>
                    Adicionar
                  </button>
                </div>
              </form>
            </section>
          </div>

          {/* FORNECEDORES */}
          <section id="fornecedores" className={`mt-6 scroll-mt-32 ${CARTAO} border-t-[3px]`} style={{ borderTopColor: LADO_COR.execucao.cor }}>
            <Titulo
              lado="execucao"
              extra={
                subs.length > 0 && (
                  <span className="text-[12px] text-[#626B75]">
                    Total: {totaisPorMoeda(subs).join(" + ") || "—"}
                    {totaisPorMoeda(subs, (st) => st === "pago").length ? ` · pago ${totaisPorMoeda(subs, (st) => st === "pago").join(" + ")}` : ""}
                  </span>
                )
              }
            >
              Fornecedores e pagamentos
            </Titulo>
            <p className="-mt-2 mb-4 text-[13px] text-[#626B75]">
              A Execução fecha cada fornecedor e, depois do serviço prestado, pede o pagamento. O Comercial liquida e marca como pago.
            </p>
            {subs.length === 0 ? (
              <p className="rounded-xl bg-black/[0.03] px-4 py-5 text-center text-sm text-[#626B75]">Nenhum fornecedor ainda.</p>
            ) : (
              <ul className="divide-y divide-black/5">
                {subs.map((s) => {
                  const st = STATUS_FORNECEDOR.find((x) => x.valor === s.status)!;
                  const cor = st.lado ? LADO_COR[st.lado] : s.status === "pago" ? { cor: "#28665D", fundo: "#E8F4EE" } : { cor: "#59636F", fundo: "#F1F3F5" };
                  const prox = PROXIMO_FORNECEDOR[s.status];
                  const vencido = s.status === "pagamento_solicitado" && s.pagar_ate && s.pagar_ate < hoje;
                  return (
                    <li key={s.id} id={`sub-${s.id}`} className={`scroll-mt-32 py-3.5 ${s.status === "cancelado" ? "opacity-60" : ""}`}>
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="font-medium text-[#20252B]">{s.servico}</p>
                          <p className="mt-0.5 text-[13px] text-[#626B75]">
                            {nomeFornecedor(s)}
                            {s.data_servico ? ` · ${dataCurta(s.data_servico)}` : ""} · {formatarValor(s.valor, s.moeda)}
                            {s.pagar_ate && !s.executado_internamente ? (
                              <span className={vencido ? "font-medium text-[#B42318]" : ""}> · pagar até {dataCurta(s.pagar_ate)}</span>
                            ) : null}
                          </p>
                          {s.observacoes && <p className="mt-1 whitespace-pre-line text-[12px] text-[#626B75]">{s.observacoes}</p>}
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="rounded-full px-2.5 py-0.5 text-[12px] font-medium" style={{ color: cor.cor, backgroundColor: cor.fundo }}>
                            {st.label}
                            {st.lado ? ` · ${LADO_LABEL[st.lado]}` : ""}
                          </span>
                          {prox && !(s.executado_internamente && prox.para === "pagamento_solicitado") && (
                            <form action={mudarStatusSubcontratacao.bind(null, id, s.id)}>
                              <input type="hidden" name="status" value={prox.para} />
                              <button type="submit" className="rounded-lg border border-black/15 bg-white px-3 py-1 text-[13px] font-medium hover:border-black/35">
                                {prox.acao}
                              </button>
                            </form>
                          )}
                          <details className="relative">
                            <summary className="cursor-pointer list-none rounded-lg px-2 py-1 text-[13px] text-[#626B75] hover:bg-black/[0.04]" aria-label="Mais opções">
                              ⋯
                            </summary>
                            <div className="absolute right-0 z-10 mt-1 w-56 space-y-2 rounded-xl border border-black/10 bg-white p-3 shadow-lg">
                              <form action={mudarStatusSubcontratacao.bind(null, id, s.id)} className="flex gap-2">
                                <select name="status" defaultValue={s.status} className="min-w-0 flex-1 rounded-lg border border-[#D5DAE0] px-2 py-1 text-[13px]" aria-label="Status">
                                  {STATUS_FORNECEDOR.map((x) => (
                                    <option key={x.valor} value={x.valor}>
                                      {x.label}
                                    </option>
                                  ))}
                                </select>
                                <button type="submit" className="rounded-lg border border-black/15 px-2 text-[13px]">
                                  OK
                                </button>
                              </form>
                              <form action={excluirSubcontratacao.bind(null, id, s.id)}>
                                <button type="submit" className="text-[13px] text-[#B42318] underline underline-offset-2">
                                  Remover
                                </button>
                              </form>
                            </div>
                          </details>
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}

            <details className="mt-4 border-t border-black/5 pt-4" open={subs.length === 0 && h.status === "aceito"}>
              <summary className="cursor-pointer text-sm font-medium text-[#28665D]">+ Adicionar fornecedor</summary>
              <form action={adicionarSubcontratacao.bind(null, id)} className="mt-4 grid gap-3 sm:grid-cols-2">
                <label className="sm:col-span-2">
                  <span className={ROTULO}>Serviço *</span>
                  <input name="servico" required maxLength={300} className={CAMPO} placeholder="Ex.: Transfer aeroporto de Narita → hotel" />
                </label>
                <label>
                  <span className={ROTULO}>Fornecedor cadastrado</span>
                  <select name="fornecedor_id" defaultValue="" className={CAMPO}>
                    <option value="">—</option>
                    {fornecedores.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.nome}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  <span className={ROTULO}>…ou nome do fornecedor</span>
                  <input name="fornecedor_nome" maxLength={200} className={CAMPO} placeholder="Se ainda não está em Fornecedores" />
                </label>
                <label className="flex items-center gap-2 text-sm text-[#20252B] sm:col-span-2">
                  <input type="checkbox" name="executado_internamente" className="h-4 w-4 accent-[#28665D]" />
                  Nós mesmos fazemos (sem terceirizar — não gera pagamento)
                </label>
                <label>
                  <span className={ROTULO}>Data do serviço</span>
                  <input type="date" name="data_servico" className={CAMPO} />
                </label>
                <div className="grid grid-cols-[1fr_auto] gap-2">
                  <label>
                    <span className={ROTULO}>Valor</span>
                    <input name="valor" inputMode="decimal" className={CAMPO} placeholder="Ex.: 25000" />
                  </label>
                  <label>
                    <span className={ROTULO}>Moeda</span>
                    <select name="moeda" defaultValue="JPY" className={CAMPO}>
                      <option value="JPY">¥ JPY</option>
                      <option value="BRL">R$ BRL</option>
                      <option value="USD">US$ USD</option>
                    </select>
                  </label>
                </div>
                <label>
                  <span className={ROTULO}>Pagar até</span>
                  <input type="date" name="pagar_ate" className={CAMPO} />
                </label>
                <label>
                  <span className={ROTULO}>Situação</span>
                  <select name="status" defaultValue="cotando" className={CAMPO}>
                    <option value="cotando">Cotando</option>
                    <option value="fechado">Já fechado</option>
                  </select>
                </label>
                <label className="sm:col-span-2">
                  <span className={ROTULO}>Observações</span>
                  <textarea name="observacoes" rows={2} maxLength={2000} className={CAMPO} placeholder="Por que esta é a melhor opção, condições de pagamento…" />
                </label>
                <div className="sm:col-span-2">
                  <button type="submit" className={BOTAO} style={{ backgroundColor: LADO_COR.execucao.cor }}>
                    Adicionar fornecedor
                  </button>
                </div>
              </form>
            </details>
          </section>

          {/* APURAÇÃO */}
          {(fase === "apuracao" || fase === "encerrado" || h.apuracao_status !== "pendente") && (
            <section id="apuracao" className={`mt-6 scroll-mt-32 ${CARTAO} border-t-[3px]`} style={{ borderTopColor: LADO_COR.comercial.cor }}>
              <Titulo lado="comercial">Apuração do resultado</Titulo>
              <form action={salvarApuracao.bind(null, id)} className="grid gap-4 sm:grid-cols-2">
                <label>
                  <span className={ROTULO}>Situação</span>
                  <select name="apuracao_status" defaultValue={h.apuracao_status} className={CAMPO}>
                    {APURACAO.map((a) => (
                      <option key={a.valor} value={a.valor}>
                        {a.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  <span className={ROTULO}>Previsão de distribuição</span>
                  <input type="date" name="apuracao_previsao" defaultValue={h.apuracao_previsao ?? ""} className={CAMPO} />
                </label>
                <label className="sm:col-span-2">
                  <span className={ROTULO}>Observações</span>
                  <textarea name="apuracao_obs" rows={2} defaultValue={h.apuracao_obs ?? ""} maxLength={4000} className={CAMPO} placeholder="O que falta liquidar, pendências contábeis…" />
                </label>
                <div className="sm:col-span-2">
                  {subs.some((s) => s.status === "pagamento_solicitado" || s.status === "prestado") && (
                    <p className="mb-3 text-[13px] text-[#946200]">Ainda há fornecedores sem pagamento liquidado.</p>
                  )}
                  <button type="submit" className={BOTAO}>
                    Salvar apuração
                  </button>
                </div>
              </form>
            </section>
          )}

          {/* HISTÓRICO */}
          <section className={`mt-6 ${CARTAO}`}>
            <Titulo>Histórico</Titulo>
            {eventos.length === 0 ? (
              <p className="text-sm text-[#8A929B]">Sem registros ainda.</p>
            ) : (
              <ul className="space-y-2.5">
                {eventos.map((e) => (
                  <li key={e.id} className="flex gap-3 text-sm">
                    <span className="w-32 shrink-0 text-[12px] tabular-nums text-[#8A929B]">{dataHora(e.created_at)}</span>
                    <span className="min-w-0 text-[#3A424B]">
                      {e.texto}
                      {e.autor && <span className="text-[#8A929B]"> — {e.autor}</span>}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {h.ja_vendido.length > 0 && (
            <p className="mt-4 text-[12px] text-[#8A929B]">
              Já vendido: {h.ja_vendido.filter(isProdutoSecundario).map((v) => PRODUTO_SECUNDARIO_LABEL[v]).join(", ")}
            </p>
          )}
        </>
      )}
    </div>
  );
}
