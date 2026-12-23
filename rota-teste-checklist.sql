-- Rota de TESTE para o José testar o checklist do veículo no app de campo (veículo de teste TST1A23).
-- Rode no Supabase › SQL Editor. Cria só esta rota; para apagar depois, use o bloco no fim.
insert into public.rotas (empresa_id, nome, data, consultor_id, veiculo_id, exige_checklist, objetivo, status)
select 'bdee63cf-d92f-4c1c-bc07-c48d30ffb7d6', 'TESTE — checklist do veículo', (now() at time zone 'America/Sao_Paulo')::date,
       p.id, 'cd5e34f8-670f-460f-b752-f15cf4e75751', true, 'Rota de teste do app de campo (pode excluir)', 'planejada'
  from public.profiles p
 where p.usuario = 'jose'
returning id, nome, data, status;

-- Para apagar a rota de teste depois (com os checklists e fotos registrados nela):
-- delete from public.rota_checklists where rota_id in (select id from public.rotas where nome = 'TESTE — checklist do veículo');
-- delete from public.rotas where nome = 'TESTE — checklist do veículo';
