-- =============================================================
-- Alpinea — migração 048 (Wilson, 07/dez/2026)
-- Checklist de prospecção de agências (app/j6mmw4eu): primeiro contato
-- também por WhatsApp, além do e-mail. Guarda o WhatsApp do contato e a
-- data do envio. Rode DEPOIS da 043. É seguro rodar de novo.
-- =============================================================

alter table public.agencias_prospeccao add column if not exists contato_whatsapp text;
alter table public.agencias_prospeccao add column if not exists whatsapp_enviado_em date;

notify pgrst, 'reload schema';
