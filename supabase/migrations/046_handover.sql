-- =============================================================
-- Alpinea CRM — migração 046 (Wilson, 01/dez/2026)
-- Handover Comercial → Execução (/crm/handover).
--
-- Quem vende (Comercial: originação, venda, administrativo, contábil e a
-- liquidação dos pagamentos) passa o cliente fechado para quem entrega
-- (Execução: roteiro, contato com o cliente antes e durante a viagem,
-- subcontratação e gestão dos fornecedores). Até aqui isso acontecia por
-- áudio; agora cada venda fechada tem:
--   handovers              — o dossiê da passagem + status (rascunho →
--                            enviado → aceito, ou devolvido com pergunta)
--                            + apuração do resultado no fim
--   handover_pendencias    — o que cada lado está devendo, com prazo
--   handover_fornecedores  — subcontratações; a Execução fecha e pede o
--                            pagamento, o Comercial liquida
--   handover_eventos       — histórico de quem fez o quê
-- As etapas da execução continuam em clientes.estagio_entrega (migração
-- 009) — o handover não duplica esse fluxo.
-- Leitura e escrita só pelo servidor (service role), depois de checar a
-- equipe. Rode DEPOIS da 045. É seguro rodar de novo.
-- =============================================================

create table if not exists public.handovers (
  id uuid primary key default gen_random_uuid(),
  cliente_id uuid not null unique references public.clientes (id) on delete cascade,
  status text not null default 'rascunho' check (status in ('rascunho', 'enviado', 'devolvido', 'aceito')),
  responsavel_comercial_id uuid references public.perfis (id) on delete set null,
  responsavel_execucao_id uuid references public.perfis (id) on delete set null,
  -- Dossiê
  ja_vendido text[] not null default '{}',
  resumo text,
  grupo text,
  cuidados text,
  interesses text,
  ja_feito text,
  cronograma text,
  valores text,
  contato_apoio text,
  relevancia text not null default 'normal' check (relevancia in ('normal', 'alta', 'vip')),
  pergunta_devolucao text,
  enviado_em timestamptz,
  aceito_em timestamptz,
  -- Fechamento (depois da viagem concluída)
  apuracao_status text not null default 'pendente' check (apuracao_status in ('pendente', 'em_apuracao', 'distribuida')),
  apuracao_previsao date,
  apuracao_obs text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by_email text
);
alter table public.handovers enable row level security;
grant select, insert, update, delete on table public.handovers to service_role;

create table if not exists public.handover_pendencias (
  id uuid primary key default gen_random_uuid(),
  handover_id uuid not null references public.handovers (id) on delete cascade,
  lado text not null check (lado in ('comercial', 'execucao')),
  texto text not null,
  prazo date,
  concluida_em timestamptz,
  concluida_por text,
  criado_por text,
  created_at timestamptz not null default now()
);
create index if not exists handover_pendencias_handover_idx on public.handover_pendencias (handover_id);
alter table public.handover_pendencias enable row level security;
grant select, insert, update, delete on table public.handover_pendencias to service_role;

create table if not exists public.handover_fornecedores (
  id uuid primary key default gen_random_uuid(),
  handover_id uuid not null references public.handovers (id) on delete cascade,
  servico text not null,
  fornecedor_id uuid references public.fornecedores (id) on delete set null,
  fornecedor_nome text,
  data_servico date,
  valor numeric(14, 2) check (valor is null or valor >= 0),
  moeda text not null default 'JPY' check (moeda in ('JPY', 'BRL', 'USD')),
  -- Execução faz o serviço ela mesma em vez de terceirizar (fica com o valor).
  executado_internamente boolean not null default false,
  status text not null default 'cotando' check (status in ('cotando', 'fechado', 'prestado', 'pagamento_solicitado', 'pago', 'cancelado')),
  pagar_ate date,
  pago_em timestamptz,
  observacoes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists handover_fornecedores_handover_idx on public.handover_fornecedores (handover_id);
alter table public.handover_fornecedores enable row level security;
grant select, insert, update, delete on table public.handover_fornecedores to service_role;

create table if not exists public.handover_eventos (
  id uuid primary key default gen_random_uuid(),
  handover_id uuid not null references public.handovers (id) on delete cascade,
  autor text,
  texto text not null,
  created_at timestamptz not null default now()
);
create index if not exists handover_eventos_handover_idx on public.handover_eventos (handover_id, created_at desc);
alter table public.handover_eventos enable row level security;
grant select, insert, update, delete on table public.handover_eventos to service_role;

notify pgrst, 'reload schema';
