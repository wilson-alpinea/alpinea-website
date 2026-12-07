-- =============================================================
-- Alpinea CRM — migração 047 (Wilson, 04/dez/2026)
-- Cadastro da guia Adrianne Soares em /crm/guias. Dados bancários NÃO
-- ficam aqui (o cadastro de guias não tem campo para isso).
-- Rode DEPOIS da 045. É seguro rodar de novo (não duplica pelo e-mail).
-- =============================================================

insert into public.guias (nome, tipo, idiomas, cidades, base_cidade, email, diaria_jpy, licenciado, ativo, observacoes, updated_by_email)
select
  'Adrianne Sayuri Igarashi Monteiro Soares',
  'brasileiro',
  array['Português', 'Inglês', 'Japonês'],
  array['Tóquio', 'Fujikawaguchiko (Monte Fuji)', 'Yokohama'],
  'Kawasaki',
  'adriannesoares53@gmail.com',
  null,
  false,
  true,
  concat_ws(E'\n',
    'Estuda na Waseda (campus a ~5 min da estação Waseda); mora em Kawasaki.',
    'Prefere Tóquio e Yokohama (locomoção mais fácil). Monte Fuji em fim de semana, se a empresa cobrir o deslocamento.',
    'Mais disponível nos fins de semana, de preferência domingo. Nas férias (fev–abr e ago–set) a agenda fica mais aberta.',
    'Sem restrição de tamanho de grupo. Flexível quanto ao valor da diária de 6h.',
    'Idiomas: mais confiança em português e inglês.',
    'Pagamento: só conta no Japão (Japan Post Bank) — a conta brasileira não funcionou.'
  ),
  'wilson@alpinea.io'
where not exists (
  select 1 from public.guias where lower(email) = 'adriannesoares53@gmail.com'
);
