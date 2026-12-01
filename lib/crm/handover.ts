import type { EstagioEntrega } from "./types";

// Handover Comercial → Execução (Wilson, 01/dez/2026 — migração 046).
// Regras puras (sem banco), usadas no quadro e na ficha do handover.
//
// Divisão combinada entre os sócios:
// - Comercial: originação, venda, administrativo, contábil e a liquidação
//   dos pagamentos aos fornecedores; no fim, a apuração do resultado.
// - Execução: roteiro, contato com o cliente antes e durante a viagem,
//   subcontratação e gestão dos fornecedores.
// A cada momento a "bola" está com um dos lados — é isso que o quadro mostra.

export type Lado = "comercial" | "execucao";
export type StatusHandover = "rascunho" | "enviado" | "devolvido" | "aceito";
export type ApuracaoStatus = "pendente" | "em_apuracao" | "distribuida";
export type StatusFornecedor = "cotando" | "fechado" | "prestado" | "pagamento_solicitado" | "pago" | "cancelado";
export type Relevancia = "normal" | "alta" | "vip";

export type Handover = {
  id: string;
  cliente_id: string;
  status: StatusHandover;
  responsavel_comercial_id: string | null;
  responsavel_execucao_id: string | null;
  ja_vendido: string[];
  resumo: string | null;
  grupo: string | null;
  cuidados: string | null;
  interesses: string | null;
  ja_feito: string | null;
  cronograma: string | null;
  valores: string | null;
  contato_apoio: string | null;
  relevancia: Relevancia;
  pergunta_devolucao: string | null;
  enviado_em: string | null;
  aceito_em: string | null;
  apuracao_status: ApuracaoStatus;
  apuracao_previsao: string | null;
  apuracao_obs: string | null;
  created_at: string;
  updated_at: string;
  updated_by_email: string | null;
};

export type Pendencia = {
  id: string;
  handover_id: string;
  lado: Lado;
  texto: string;
  prazo: string | null;
  concluida_em: string | null;
  concluida_por: string | null;
  criado_por: string | null;
  created_at: string;
};

export type Subcontratacao = {
  id: string;
  handover_id: string;
  servico: string;
  fornecedor_id: string | null;
  fornecedor_nome: string | null;
  data_servico: string | null;
  valor: number | null;
  moeda: "JPY" | "BRL" | "USD";
  executado_internamente: boolean;
  status: StatusFornecedor;
  pagar_ate: string | null;
  pago_em: string | null;
  observacoes: string | null;
  created_at: string;
};

export type EventoHandover = { id: string; autor: string | null; texto: string; created_at: string };

export const LADO_LABEL: Record<Lado, string> = { comercial: "Comercial", execucao: "Execução" };
// Mesmas cores dos cards "Comercial" e "Execução da viagem" da ficha do cliente.
export const LADO_COR: Record<Lado, { cor: string; fundo: string }> = {
  comercial: { cor: "#24476B", fundo: "#F2F6FC" },
  execucao: { cor: "#28665D", fundo: "#F0F7F5" },
};

export const RELEVANCIAS: { valor: Relevancia; label: string }[] = [
  { valor: "normal", label: "Normal" },
  { valor: "alta", label: "Alta — pode gerar indicações" },
  { valor: "vip", label: "VIP" },
];

export const STATUS_FORNECEDOR: { valor: StatusFornecedor; label: string; lado: Lado | null }[] = [
  { valor: "cotando", label: "Cotando", lado: "execucao" },
  { valor: "fechado", label: "Fechado", lado: "execucao" },
  { valor: "prestado", label: "Serviço prestado", lado: "execucao" },
  { valor: "pagamento_solicitado", label: "Pagamento solicitado", lado: "comercial" },
  { valor: "pago", label: "Pago", lado: null },
  { valor: "cancelado", label: "Cancelado", lado: null },
];
export const STATUS_FORNECEDOR_LABEL = Object.fromEntries(STATUS_FORNECEDOR.map((s) => [s.valor, s.label])) as Record<StatusFornecedor, string>;
export const isStatusFornecedor = (v: string): v is StatusFornecedor => STATUS_FORNECEDOR.some((s) => s.valor === v);
/** Próximo passo natural de cada subcontratação (botão único na linha). */
export const PROXIMO_FORNECEDOR: Partial<Record<StatusFornecedor, { para: StatusFornecedor; acao: string }>> = {
  cotando: { para: "fechado", acao: "Marcar fechado" },
  fechado: { para: "prestado", acao: "Serviço prestado" },
  prestado: { para: "pagamento_solicitado", acao: "Pedir pagamento" },
  pagamento_solicitado: { para: "pago", acao: "Marcar pago" },
};

export const APURACAO: { valor: ApuracaoStatus; label: string }[] = [
  { valor: "pendente", label: "Aguardando fechamento" },
  { valor: "em_apuracao", label: "Em apuração" },
  { valor: "distribuida", label: "Resultado distribuído" },
];
export const isApuracao = (v: string): v is ApuracaoStatus => APURACAO.some((a) => a.valor === v);

// ---------------------------------------------------------------
// Fases do quadro: as duas primeiras são do handover em si; as do meio
// espelham clientes.estagio_entrega; o fim é o fechamento financeiro.
// ---------------------------------------------------------------
export type Fase =
  | "preparar"
  | "revisar"
  | "roteiro_elaboracao"
  | "roteiro_entregue"
  | "reservas_confirmadas"
  | "viagem_andamento"
  | "apuracao"
  | "encerrado";

export const FASES: { valor: Fase; label: string; lado: Lado | null; passo: string }[] = [
  { valor: "preparar", label: "Preparar handover", lado: "comercial", passo: "Preencher o dossiê e enviar para a Execução." },
  { valor: "revisar", label: "Revisar handover", lado: "execucao", passo: "Ler o dossiê e aceitar — ou devolver com uma pergunta." },
  { valor: "roteiro_elaboracao", label: "Roteiro em elaboração", lado: "execucao", passo: "Revisar o cronograma e montar o roteiro final." },
  { valor: "roteiro_entregue", label: "Roteiro entregue", lado: "execucao", passo: "Validar o roteiro com o cliente e fechar os fornecedores." },
  { valor: "reservas_confirmadas", label: "Reservas confirmadas", lado: "execucao", passo: "Tudo reservado. Últimos alinhamentos antes do embarque." },
  { valor: "viagem_andamento", label: "Viagem em andamento", lado: "execucao", passo: "Acompanhar o cliente no Japão." },
  { valor: "apuracao", label: "Apuração do resultado", lado: "comercial", passo: "Liquidar o que falta, apurar o resultado e distribuir." },
  { valor: "encerrado", label: "Encerrado", lado: null, passo: "Operação encerrada." },
];
export const FASE_INFO = Object.fromEntries(FASES.map((f) => [f.valor, f])) as Record<Fase, (typeof FASES)[number]>;

export function faseDoHandover(h: Pick<Handover, "status" | "apuracao_status"> | null, estagioEntrega: EstagioEntrega | null): Fase {
  if (!h || h.status === "rascunho" || h.status === "devolvido") return "preparar";
  if (h.status === "enviado") return "revisar";
  switch (estagioEntrega) {
    case "roteiro_entregue":
      return "roteiro_entregue";
    case "reservas_confirmadas":
      return "reservas_confirmadas";
    case "viagem_andamento":
      return "viagem_andamento";
    case "concluida":
      return h.apuracao_status === "distribuida" ? "encerrado" : "apuracao";
    default:
      return "roteiro_elaboracao";
  }
}

/** Etapa de entrega seguinte (para o botão "Avançar"). */
export const PROXIMA_ENTREGA: Partial<Record<EstagioEntrega, EstagioEntrega>> = {
  roteiro_elaboracao: "roteiro_entregue",
  roteiro_entregue: "reservas_confirmadas",
  reservas_confirmadas: "viagem_andamento",
  viagem_andamento: "concluida",
};

export type Bola = {
  /** Lado que move a fase atual (null = encerrado). */
  com: Lado | null;
  /** O que cada lado tem em aberto agora, além da fase. */
  abertos: Record<Lado, string[]>;
};

/** Quem está com a bola e o que cada lado está devendo. */
export function bolaDoHandover(fase: Fase, pendencias: Pick<Pendencia, "lado" | "concluida_em">[], subcontratacoes: Pick<Subcontratacao, "status">[]): Bola {
  const abertos: Record<Lado, string[]> = { comercial: [], execucao: [] };
  for (const l of ["comercial", "execucao"] as Lado[]) {
    const n = pendencias.filter((p) => p.lado === l && !p.concluida_em).length;
    if (n) abertos[l].push(n === 1 ? "1 pendência" : `${n} pendências`);
  }
  const aPagar = subcontratacoes.filter((s) => s.status === "pagamento_solicitado").length;
  if (aPagar) abertos.comercial.push(aPagar === 1 ? "1 pagamento a liquidar" : `${aPagar} pagamentos a liquidar`);
  const prestados = subcontratacoes.filter((s) => s.status === "prestado").length;
  if (prestados) abertos.execucao.push(prestados === 1 ? "1 pagamento a pedir" : `${prestados} pagamentos a pedir`);
  return { com: FASE_INFO[fase].lado, abertos };
}

const MOEDA_FMT: Record<Subcontratacao["moeda"], Intl.NumberFormat> = {
  JPY: new Intl.NumberFormat("ja-JP", { style: "currency", currency: "JPY", maximumFractionDigits: 0 }),
  BRL: new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }),
  USD: new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }),
};
export const formatarValor = (valor: number | null, moeda: Subcontratacao["moeda"]) => (valor == null ? "—" : MOEDA_FMT[moeda].format(valor));

/** Totais por moeda (ignora cancelados). */
export function totaisPorMoeda(itens: Pick<Subcontratacao, "valor" | "moeda" | "status">[], filtro?: (s: StatusFornecedor) => boolean) {
  const t = new Map<Subcontratacao["moeda"], number>();
  for (const i of itens) {
    if (i.status === "cancelado" || i.valor == null) continue;
    if (filtro && !filtro(i.status)) continue;
    t.set(i.moeda, (t.get(i.moeda) ?? 0) + Number(i.valor));
  }
  return Array.from(t, ([moeda, valor]) => formatarValor(valor, moeda));
}

/** Dias até a viagem a partir de hoje (fuso de SP); null sem data. */
export function diasAteViagem(dataViagem: string | null, hojeIso: string): number | null {
  if (!dataViagem) return null;
  const a = Date.UTC(+hojeIso.slice(0, 4), +hojeIso.slice(5, 7) - 1, +hojeIso.slice(8, 10));
  const b = Date.UTC(+dataViagem.slice(0, 4), +dataViagem.slice(5, 7) - 1, +dataViagem.slice(8, 10));
  return Math.round((b - a) / 86400000);
}

export const hojeSp = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
