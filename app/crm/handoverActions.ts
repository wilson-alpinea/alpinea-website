"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createAdminClient } from "@/lib/supabase/admin";
import { garantirAdmin, type Acesso } from "@/lib/crm/acesso";
import { isProdutoSecundario } from "@/lib/crm/produtos";
import { ESTAGIO_ENTREGA_LABEL, isEstagioEntrega } from "@/lib/crm/estagiosEntrega";
import type { EstagioEntrega } from "@/lib/crm/types";
import { APURACAO, LADO_LABEL, PROXIMA_ENTREGA, STATUS_FORNECEDOR_LABEL, hojeSp, isApuracao, isStatusFornecedor, type Lado } from "@/lib/crm/handover";
import { moveEstagioEntrega } from "./actions";

// Handover Comercial → Execução (Wilson, 01/dez/2026 — migração 046).
// Cada ação grava uma linha no histórico (handover_eventos) para os dois
// lados verem quem fez o quê.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATA = /^\d{4}-\d{2}-\d{2}$/;
const texto = (v: FormDataEntryValue | null, max = 4000) => {
  const t = String(v ?? "").trim().slice(0, max);
  return t || null;
};
const data = (v: FormDataEntryValue | null) => {
  const t = String(v ?? "").trim();
  return DATA.test(t) ? t : null;
};
const uuid = (v: FormDataEntryValue | null) => {
  const t = String(v ?? "").trim();
  return UUID.test(t) ? t : null;
};

/** "35.000", "35000", "1.500,50" ou "1500.50" → número; vazio → null. */
function lerValor(v: FormDataEntryValue | null): number | null {
  let t = String(v ?? "").replace(/[^\d.,]/g, "");
  if (!t) return null;
  if (t.includes(",")) t = t.replace(/\./g, "").replace(",", ".");
  else if (!/^\d+\.\d{1,2}$/.test(t)) t = t.replace(/\./g, "");
  const n = Number(t);
  return Number.isFinite(n) ? Math.min(n, 999_999_999) : null;
}

function voltar(clienteId: string, msg: { ok?: string; erro?: string } = {}, ancora = ""): never {
  const p = new URLSearchParams();
  if (msg.ok) p.set("ok", msg.ok);
  if (msg.erro) p.set("erro", msg.erro);
  const q = p.toString();
  redirect(`/crm/handover/${clienteId}${q ? `?${q}` : ""}${ancora}`);
}

async function permissao(clienteId: string, opcoes: { deletar?: boolean } = {}): Promise<Acesso> {
  if (!UUID.test(clienteId)) redirect("/crm/handover");
  try {
    return await garantirAdmin(opcoes);
  } catch (e) {
    voltar(clienteId, { erro: e instanceof Error ? e.message : "Acesso negado." });
  }
}

function erroTabela(code?: string) {
  return code === "42P01" || code === "PGRST205" ? "Rode a migração 046 no Supabase." : "Não foi possível salvar.";
}

async function handoverDo(clienteId: string) {
  const { data: h, error } = await createAdminClient().from("handovers").select("id, status").eq("cliente_id", clienteId).maybeSingle();
  if (error) voltar(clienteId, { erro: erroTabela(error.code) });
  if (!h) voltar(clienteId, { erro: "Abra o handover deste cliente primeiro." });
  return h as { id: string; status: string };
}

async function registrar(handoverId: string, acesso: Acesso, textoEvento: string) {
  await createAdminClient().from("handover_eventos").insert({ handover_id: handoverId, autor: acesso.nome || acesso.email, texto: textoEvento.slice(0, 1000) });
}

function atualizar(clienteId: string) {
  revalidatePath("/crm/handover");
  revalidatePath(`/crm/handover/${clienteId}`);
}

/** Cria o handover da venda (rascunho) e abre a ficha. */
export async function abrirHandover(clienteId: string) {
  const acesso = await permissao(clienteId);
  const admin = createAdminClient();
  const { data: cliente } = await admin.from("clientes").select("id, nome, estagio, responsavel_id, produto_secundario").eq("id", clienteId).maybeSingle();
  if (!cliente) redirect("/crm/handover");
  const { data: existente, error: e1 } = await admin.from("handovers").select("id").eq("cliente_id", clienteId).maybeSingle();
  if (e1) voltar(clienteId, { erro: erroTabela(e1.code) });
  if (!existente) {
    const { data: novo, error } = await admin
      .from("handovers")
      .insert({
        cliente_id: clienteId,
        responsavel_comercial_id: cliente.responsavel_id ?? acesso.userId,
        // Já preenche "o que já foi vendido" com os produtos da oportunidade.
        ja_vendido: ((cliente.produto_secundario as string[] | null) ?? []).filter(isProdutoSecundario),
        updated_by_email: acesso.email,
      })
      .select("id")
      .single();
    if (error || !novo) voltar(clienteId, { erro: erroTabela(error?.code) });
    await registrar(novo.id, acesso, "Handover aberto.");
  }
  atualizar(clienteId);
  voltar(clienteId);
}

/** Salva o dossiê; com enviar=1 também envia para a Execução. */
export async function salvarDossie(clienteId: string, formData: FormData) {
  const acesso = await permissao(clienteId);
  const h = await handoverDo(clienteId);
  const enviar = formData.get("enviar") === "1";
  const relevancia = String(formData.get("relevancia") || "normal");
  const dados = {
    responsavel_comercial_id: uuid(formData.get("responsavel_comercial_id")),
    responsavel_execucao_id: uuid(formData.get("responsavel_execucao_id")),
    ja_vendido: Array.from(new Set(formData.getAll("ja_vendido").map(String).filter(isProdutoSecundario))),
    resumo: texto(formData.get("resumo")),
    grupo: texto(formData.get("grupo")),
    cuidados: texto(formData.get("cuidados")),
    interesses: texto(formData.get("interesses")),
    ja_feito: texto(formData.get("ja_feito")),
    cronograma: texto(formData.get("cronograma")),
    valores: texto(formData.get("valores")),
    contato_apoio: texto(formData.get("contato_apoio"), 300),
    relevancia: relevancia === "alta" || relevancia === "vip" ? relevancia : "normal",
    updated_at: new Date().toISOString(),
    updated_by_email: acesso.email,
  };
  if (enviar) {
    if (h.status === "aceito") voltar(clienteId, { erro: "Este handover já foi aceito pela Execução." });
    const faltando = [
      !dados.resumo && "Resumo da venda",
      !dados.grupo && "Quem viaja",
      !dados.responsavel_execucao_id && "Responsável na Execução",
    ].filter(Boolean);
    if (faltando.length) {
      // Salva o que já foi escrito mesmo sem enviar.
      await createAdminClient().from("handovers").update(dados).eq("id", h.id);
      voltar(clienteId, { erro: `Para enviar, preencha: ${faltando.join(", ")}.` }, "#dossie");
    }
  }
  const { error } = await createAdminClient()
    .from("handovers")
    .update(enviar ? { ...dados, status: "enviado", enviado_em: new Date().toISOString(), pergunta_devolucao: null } : dados)
    .eq("id", h.id);
  if (error) voltar(clienteId, { erro: erroTabela(error.code) }, "#dossie");
  await registrar(h.id, acesso, enviar ? (h.status === "devolvido" ? "Dossiê respondido e reenviado para a Execução." : "Handover enviado para a Execução.") : "Dossiê atualizado.");
  atualizar(clienteId);
  voltar(clienteId, { ok: enviar ? "Handover enviado para a Execução." : "Dossiê salvo." }, enviar ? "" : "#dossie");
}

/** Execução aceita: começa o roteiro (etapa de entrega). */
export async function aceitarHandover(clienteId: string) {
  const acesso = await permissao(clienteId);
  const h = await handoverDo(clienteId);
  if (h.status !== "enviado") voltar(clienteId, { erro: "Só dá para aceitar um handover enviado." });
  const admin = createAdminClient();
  const { error } = await admin
    .from("handovers")
    .update({ status: "aceito", aceito_em: new Date().toISOString(), updated_at: new Date().toISOString(), updated_by_email: acesso.email })
    .eq("id", h.id);
  if (error) voltar(clienteId, { erro: erroTabela(error.code) });
  // Marca o início da execução no histórico do cliente (só se ainda não
  // começou — clientes antigos podem já estar mais à frente).
  const { data: c } = await admin.from("clientes").select("estagio_entrega").eq("id", clienteId).maybeSingle();
  if (c?.estagio_entrega === "roteiro_elaboracao") {
    const fd = new FormData();
    fd.set("estagio", "roteiro_elaboracao");
    fd.set("data", hojeSp());
    await moveEstagioEntrega(clienteId, fd);
  }
  await registrar(h.id, acesso, "Handover aceito pela Execução.");
  atualizar(clienteId);
  voltar(clienteId, { ok: "Handover aceito. O roteiro está com a Execução." });
}

/** Execução devolve com uma pergunta (vira pendência do Comercial). */
export async function devolverHandover(clienteId: string, formData: FormData) {
  const acesso = await permissao(clienteId);
  const h = await handoverDo(clienteId);
  const pergunta = texto(formData.get("pergunta"), 2000);
  if (!pergunta) voltar(clienteId, { erro: "Escreva o que falta no dossiê." });
  if (h.status !== "enviado") voltar(clienteId, { erro: "Só dá para devolver um handover enviado." });
  const admin = createAdminClient();
  const { error } = await admin
    .from("handovers")
    .update({ status: "devolvido", pergunta_devolucao: pergunta, updated_at: new Date().toISOString(), updated_by_email: acesso.email })
    .eq("id", h.id);
  if (error) voltar(clienteId, { erro: erroTabela(error.code) });
  await admin.from("handover_pendencias").insert({ handover_id: h.id, lado: "comercial", texto: pergunta, criado_por: acesso.nome || acesso.email });
  await registrar(h.id, acesso, `Devolvido ao Comercial: ${pergunta}`);
  atualizar(clienteId);
  voltar(clienteId, { ok: "Devolvido ao Comercial com a sua pergunta." });
}

/** Avança uma etapa da execução (mesmo histórico da ficha do cliente). */
export async function avancarEntrega(clienteId: string, formData: FormData) {
  const acesso = await permissao(clienteId);
  const h = await handoverDo(clienteId);
  if (h.status !== "aceito") voltar(clienteId, { erro: "A Execução precisa aceitar o handover antes." });
  const para = String(formData.get("estagio") || "");
  const { data: c } = await createAdminClient().from("clientes").select("estagio_entrega").eq("id", clienteId).maybeSingle();
  const atual = c?.estagio_entrega as EstagioEntrega | undefined;
  if (!atual || !isEstagioEntrega(para) || PROXIMA_ENTREGA[atual] !== para) voltar(clienteId, { erro: "A etapa mudou enquanto você estava na página. Confira e tente de novo." });
  const fd = new FormData();
  fd.set("estagio", para);
  fd.set("data", data(formData.get("data")) ?? hojeSp());
  await moveEstagioEntrega(clienteId, fd);
  await registrar(h.id, acesso, `Etapa da execução: ${ESTAGIO_ENTREGA_LABEL[para]}.`);
  atualizar(clienteId);
  voltar(clienteId, { ok: `Etapa atualizada: ${ESTAGIO_ENTREGA_LABEL[para]}.` });
}

export async function salvarApuracao(clienteId: string, formData: FormData) {
  const acesso = await permissao(clienteId);
  const h = await handoverDo(clienteId);
  const st = String(formData.get("apuracao_status") || "");
  if (!isApuracao(st)) voltar(clienteId, { erro: "Status de apuração inválido." }, "#apuracao");
  const { error } = await createAdminClient()
    .from("handovers")
    .update({ apuracao_status: st, apuracao_previsao: data(formData.get("apuracao_previsao")), apuracao_obs: texto(formData.get("apuracao_obs")), updated_at: new Date().toISOString(), updated_by_email: acesso.email })
    .eq("id", h.id);
  if (error) voltar(clienteId, { erro: erroTabela(error.code) }, "#apuracao");
  await registrar(h.id, acesso, `Apuração: ${APURACAO.find((a) => a.valor === st)!.label}.`);
  atualizar(clienteId);
  voltar(clienteId, { ok: "Apuração atualizada." }, "#apuracao");
}

// ---------------- Pendências ----------------

export async function adicionarPendencia(clienteId: string, formData: FormData) {
  const acesso = await permissao(clienteId);
  const h = await handoverDo(clienteId);
  const lado: Lado = formData.get("lado") === "comercial" ? "comercial" : "execucao";
  const t = texto(formData.get("texto"), 1000);
  if (!t) voltar(clienteId, { erro: "Descreva a pendência." }, "#pendencias");
  const { error } = await createAdminClient().from("handover_pendencias").insert({ handover_id: h.id, lado, texto: t, prazo: data(formData.get("prazo")), criado_por: acesso.nome || acesso.email });
  if (error) voltar(clienteId, { erro: erroTabela(error.code) }, "#pendencias");
  await registrar(h.id, acesso, `Pendência para ${LADO_LABEL[lado]}: ${t}`);
  atualizar(clienteId);
  voltar(clienteId, {}, "#pendencias");
}

export async function alternarPendencia(clienteId: string, pendenciaId: string, concluir: boolean) {
  const acesso = await permissao(clienteId);
  const h = await handoverDo(clienteId);
  if (!UUID.test(pendenciaId)) voltar(clienteId, { erro: "Pendência inválida." }, "#pendencias");
  const { data: p } = await createAdminClient()
    .from("handover_pendencias")
    .update(concluir ? { concluida_em: new Date().toISOString(), concluida_por: acesso.nome || acesso.email } : { concluida_em: null, concluida_por: null })
    .eq("id", pendenciaId)
    .eq("handover_id", h.id)
    .select("texto")
    .maybeSingle();
  if (p) await registrar(h.id, acesso, `${concluir ? "Pendência resolvida" : "Pendência reaberta"}: ${p.texto}`);
  atualizar(clienteId);
  voltar(clienteId, {}, "#pendencias");
}

export async function excluirPendencia(clienteId: string, pendenciaId: string) {
  await permissao(clienteId, { deletar: true });
  const h = await handoverDo(clienteId);
  if (UUID.test(pendenciaId)) await createAdminClient().from("handover_pendencias").delete().eq("id", pendenciaId).eq("handover_id", h.id);
  atualizar(clienteId);
  voltar(clienteId, {}, "#pendencias");
}

// ---------------- Fornecedores (subcontratações) ----------------

export async function adicionarSubcontratacao(clienteId: string, formData: FormData) {
  const acesso = await permissao(clienteId);
  const h = await handoverDo(clienteId);
  const servico = texto(formData.get("servico"), 300);
  if (!servico) voltar(clienteId, { erro: "Informe o serviço (ex.: transfer Narita → hotel)." }, "#fornecedores");
  const interno = formData.get("executado_internamente") === "on";
  const fornecedorId = uuid(formData.get("fornecedor_id"));
  const fornecedorNome = texto(formData.get("fornecedor_nome"), 200);
  if (!interno && !fornecedorId && !fornecedorNome) voltar(clienteId, { erro: "Escolha o fornecedor, escreva o nome dele ou marque “nós mesmos fazemos”." }, "#fornecedores");
  const valor = lerValor(formData.get("valor"));
  const moeda = String(formData.get("moeda") || "JPY");
  const { error } = await createAdminClient()
    .from("handover_fornecedores")
    .insert({
      handover_id: h.id,
      servico,
      fornecedor_id: interno ? null : fornecedorId,
      fornecedor_nome: interno ? null : fornecedorNome,
      executado_internamente: interno,
      data_servico: data(formData.get("data_servico")),
      valor,
      moeda: moeda === "BRL" || moeda === "USD" ? moeda : "JPY",
      pagar_ate: interno ? null : data(formData.get("pagar_ate")),
      observacoes: texto(formData.get("observacoes"), 2000),
      status: formData.get("status") === "fechado" ? "fechado" : "cotando",
    });
  if (error) voltar(clienteId, { erro: erroTabela(error.code) }, "#fornecedores");
  await registrar(h.id, acesso, `Fornecedor adicionado: ${servico}${interno ? " (feito por nós)" : ""}.`);
  atualizar(clienteId);
  voltar(clienteId, {}, "#fornecedores");
}

export async function mudarStatusSubcontratacao(clienteId: string, subId: string, formData: FormData) {
  const acesso = await permissao(clienteId);
  const h = await handoverDo(clienteId);
  const st = String(formData.get("status") || "");
  if (!UUID.test(subId) || !isStatusFornecedor(st)) voltar(clienteId, { erro: "Status inválido." }, "#fornecedores");
  const { data: s, error } = await createAdminClient()
    .from("handover_fornecedores")
    .update({ status: st, pago_em: st === "pago" ? new Date().toISOString() : null, updated_at: new Date().toISOString() })
    .eq("id", subId)
    .eq("handover_id", h.id)
    .select("servico")
    .maybeSingle();
  if (error) voltar(clienteId, { erro: erroTabela(error.code) }, "#fornecedores");
  if (s) await registrar(h.id, acesso, `${s.servico}: ${STATUS_FORNECEDOR_LABEL[st]}.`);
  atualizar(clienteId);
  voltar(clienteId, {}, `#sub-${subId}`);
}

export async function excluirSubcontratacao(clienteId: string, subId: string) {
  const acesso = await permissao(clienteId, { deletar: true });
  const h = await handoverDo(clienteId);
  if (!UUID.test(subId)) voltar(clienteId, {}, "#fornecedores");
  const { data: s } = await createAdminClient().from("handover_fornecedores").delete().eq("id", subId).eq("handover_id", h.id).select("servico").maybeSingle();
  if (s) await registrar(h.id, acesso, `Fornecedor removido: ${s.servico}.`);
  atualizar(clienteId);
  voltar(clienteId, {}, "#fornecedores");
}
