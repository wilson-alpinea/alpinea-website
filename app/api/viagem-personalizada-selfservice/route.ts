import { EMAILS_EQUIPE_TURISMO } from "../../../lib/email/equipeTurismo";
import { NextResponse } from "next/server";
import { atribuicaoDaRequisicao } from "../../../lib/crm/atribuicao";
import { createAdminClient } from "../../../lib/supabase/admin";
import { TAG_SELF_SERVICE } from "../../../lib/crm/origem";

export const runtime = "nodejs";

function escapeHtml(value: unknown) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

// Envia o aviso por e-mail (mesmo padrão de /api/contact e /api/briefing)
// — best effort: se RESEND_API_KEY não estiver configurada ou o envio
// falhar, só loga o erro e segue (o lead já foi gravado no CRM antes
// dessa chamada, que é o registro que não pode se perder).
async function notificarPorEmail(params: {
  nome: string;
  email: string;
  whatsapp: string;
  resumoTexto: string;
  resumoHtml: string;
}) {
  const apiKey = process.env.RESEND_API_KEY;
  console.log("[email] (viagem-personalizada-selfservice) RESEND_API_KEY configurada:", Boolean(apiKey));
  if (!apiKey) {
    console.error("RESEND_API_KEY não configurada — pulando notificação por e-mail.");
    return;
  }

  try {
    const resendResponse = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: "Ajisai <contato@alpinea.io>",
        to: EMAILS_EQUIPE_TURISMO,
        reply_to: params.email || undefined,
        subject: `[${TAG_SELF_SERVICE}] Nova simulação — ${params.nome}`,
        text: params.resumoTexto,
        html: params.resumoHtml,
      }),
    });

    // Log de diagnóstico (Wilson, 01/out/2026: e-mails não chegavam e não havia erro no log).
    console.log("[email] Resend (viagem-personalizada-selfservice) respondeu status", resendResponse.status);
    if (!resendResponse.ok) {
      console.error("Erro Resend (viagem-personalizada-selfservice):", await resendResponse.text());
    }
  } catch (err) {
    console.error("Erro ao notificar por e-mail (viagem-personalizada-selfservice):", err);
  }
}

export async function POST(req: Request) {
  try {
    const body = await req.json();

    const nome = String(body.nome || "").trim();
    const email = String(body.email || "").trim();
    const whatsapp = String(body.whatsapp || "").trim();

    if (!nome || !email || !whatsapp) {
      return NextResponse.json(
        { error: "Nome, e-mail e WhatsApp são obrigatórios." },
        { status: 400 },
      );
    }

    const dias = Number(body.dias) || 0;
    const pessoas = Number(body.pessoas) || 0;
    const orcamento = Number(body.orcamento) || 0;
    const tipoQuarto = String(body.tipoQuarto || "").trim();
    const categoriaHotel = String(body.categoriaHotel || "").trim();
    const classeAereo = String(body.classeAereo || "").trim();
    const cidades = Array.isArray(body.cidades) ? body.cidades.map(String) : [];
    const valorEstimado = Number(body.valorEstimado) || null;
    const dataViagem = String(body.dataViagem || "").trim();
    const observacoesCliente = String(body.observacoes || "").trim();
    const perfilViajante = String(body.perfilViajante || "").trim().slice(0, 40);
    const flexibilidade = String(body.flexibilidade || "").trim().slice(0, 40);
    const temas: string[] = Array.isArray(body.temas)
      ? body.temas.slice(0, 5).map((x: unknown) => String(x).slice(0, 80))
      : [];
    const hotelMax = String(body.hotelMax || "").trim();
    const classeMax = String(body.classeMax || "").trim();
    const comCafe = body.comCafe === true;
    const temporada = String(body.temporada || "").trim().slice(0, 80);
    const origemVoo = String(body.origemVoo || "").trim().slice(0, 80);
    const bagagem = String(body.bagagem || "").trim().slice(0, 80);
    const vistoEUA = typeof body.vistoEUA === "boolean" ? body.vistoEUA : null;
    const idades: number[] = Array.isArray(body.idades)
      ? body.idades.map(Number).filter((n: number) => Number.isFinite(n) && n >= 0 && n <= 120).slice(0, 12)
      : [];
    const extras: { label: string; precoBRL: number }[] = Array.isArray(body.extras)
      ? body.extras
          .slice(0, 30)
          .map((e: { label?: unknown; precoBRL?: unknown }) => ({
            label: String(e?.label || "").slice(0, 160),
            precoBRL: Number(e?.precoBRL) || 0,
          }))
          .filter((e: { label: string }) => e.label)
      : [];
    const interesses: string[] = Array.isArray(body.interesses)
      ? body.interesses.slice(0, 10).map((i: unknown) => String(i).slice(0, 80))
      : [];

    const linhasResumo: [string, string][] = [
      ["Orçamento informado", orcamento ? `R$ ${orcamento.toLocaleString("pt-BR")}` : "Não informado"],
      ["Dias", dias ? String(dias) : "Não informado"],
      ["Pessoas", pessoas ? String(pessoas) : "Não informado"],
      ["Tipo de quarto", tipoQuarto || "Não informado"],
      ["Cidades do roteiro", cidades.length ? cidades.join(", ") : "Não informado"],
      ["Data prevista da viagem", dataViagem || "Não informado"],
      ["Categoria de hotel sugerida", categoriaHotel || "Não informado"],
      ["Classe de voo sugerida", classeAereo || "Não informado"],
      ["Valor estimado do pacote", valorEstimado ? `R$ ${valorEstimado.toLocaleString("pt-BR")}` : "Não informado"],
      ["Perfil do viajante", perfilViajante || "Não informado"],
      ["Flexibilidade das datas", flexibilidade || "Não informado"],
      ["Temas", temas.length ? temas.join(", ") : "Nenhum"],
      ["Categoria máxima de hotel", hotelMax || "Não informado"],
      ["Classe desejada do voo", classeMax || "Não informado"],
      ["Café da manhã", comCafe ? "Sim" : "Não"],
      ["Temporada", temporada || "Não informado"],
      ["Origem do voo", origemVoo || "Não informado"],
      ["Bagagem", bagagem || "Não informado"],
      ["Visto americano", vistoEUA === null ? "Não informado" : vistoEUA ? "Sim (passagem com desconto)" : "Não"],
      ["Idades dos passageiros", idades.length ? idades.join(", ") : "Não informado"],
      [
        "Itens adicionais escolhidos",
        extras.length
          ? extras.map((e) => `${e.label} (R$ ${e.precoBRL.toLocaleString("pt-BR")})`).join("; ")
          : "Nenhum",
      ],
      ["Serviços de interesse (sob consulta)", interesses.length ? interesses.join(", ") : "Nenhum"],
      ["Observações do cliente", observacoesCliente || "Nenhuma"],
    ];

    const resumoTexto = [
      "Nova simulação — Viagem Personalizada (self-service)",
      "",
      `Nome: ${nome}`,
      `E-mail: ${email || "Não informado"}`,
      `WhatsApp: ${whatsapp || "Não informado"}`,
      "",
      ...linhasResumo.map(([label, valor]) => `${label}: ${valor}`),
    ].join("\n");

    const resumoHtml = `
      <div style="font-family: Arial, sans-serif; line-height: 1.6; color: #111;">
        <h2>Nova simulação — Viagem Personalizada (self-service)</h2>
        <p><strong>Nome:</strong> ${escapeHtml(nome)}</p>
        <p><strong>E-mail:</strong> ${escapeHtml(email || "Não informado")}</p>
        <p><strong>WhatsApp:</strong> ${escapeHtml(whatsapp || "Não informado")}</p>
        ${linhasResumo.map(([label, valor]) => `<p><strong>${escapeHtml(label)}:</strong> ${escapeHtml(valor)}</p>`).join("\n")}
      </div>
    `.trim();

    const supabase = createAdminClient();

    // Parceiro (link de indicação) e canal de origem — Wilson, 21/out/2026.
    const atribuicao = await atribuicaoDaRequisicao(req, supabase);
    const { data: cliente, error: erroCliente } = await supabase
      .from("clientes")
      .insert({
        ...atribuicao,
        nome,
        email: email || null,
        telefone: whatsapp || null,
        // Página de produto ou simulador avulso (Wilson, 03/nov/2026); o lead
        // é de Viagem Personalizada (antes caía como Roteiro Personalizado).
        origem:
          body.pagina === "produto"
            ? `${TAG_SELF_SERVICE} — Viagem Personalizada (/produtos/viagem-personalizada)`
            : `${TAG_SELF_SERVICE} — Calculadora (/viagem_personalizada_selfservice)`,
        produto_principal: "viagem_personalizada",
        valor_proposta: valorEstimado,
        data_viagem: dataViagem || null,
        estagio: "novo_lead",
        observacoes: `[${TAG_SELF_SERVICE}]\n${resumoTexto}`,
      })
      .select("id")
      .single();

    if (erroCliente || !cliente) {
      console.error("Erro ao gravar lead (viagem-personalizada-selfservice):", erroCliente);
      return NextResponse.json(
        { error: "Não foi possível registrar sua simulação. Tente novamente ou fale pelo WhatsApp." },
        { status: 500 },
      );
    }

    const { error: erroInteracao } = await supabase.from("interacoes").insert({
      cliente_id: cliente.id,
      tipo: "simulacao",
      conteudo: `[${TAG_SELF_SERVICE}]\n${resumoTexto}`,
    });

    if (erroInteracao) {
      // O lead em si já foi salvo — não falha a requisição por causa do
      // histórico, só loga pra investigar depois.
      console.error("Erro ao gravar interação (viagem-personalizada-selfservice):", erroInteracao);
    }

    await notificarPorEmail({ nome, email, whatsapp, resumoTexto, resumoHtml });

    return NextResponse.json({ success: true, clienteId: cliente.id }, { status: 200 });
  } catch (error) {
    console.error("Erro no formulário de viagem-personalizada-selfservice:", error);
    return NextResponse.json(
      { error: "Erro interno do servidor. Fale com a Alpinea pelo WhatsApp." },
      { status: 500 },
    );
  }
}
