-- Categoria "administrativo" para o assessor da própria empresa (G7), usado quando o assessor do cliente sai ou não pode atendê-lo
alter table public.assessores drop constraint if exists assessores_categoria_check;
alter table public.assessores add constraint assessores_categoria_check check (categoria in ('consultor', 'corretor', 'diretoria', 'administrativo'));

insert into public.assessores (empresa_id, nome, categoria, apelidos, acordo_comercial, ativo, observacoes)
select e.id, 'Administrativo G7', 'administrativo', array['G7', 'ADMINISTRATIVO G7', 'ADM G7'], false, true,
       'Assessor da própria empresa: recebe os clientes quando o assessor não está mais presente ou não pode ficar com o cliente.'
  from public.empresas e
 where e.id = 'bdee63cf-d92f-4c1c-bc07-c48d30ffb7d6'
   and not exists (select 1 from public.assessores a where a.empresa_id = e.id and a.nome = 'Administrativo G7');

-- Resumo do dia: processos habilitados (setor de Exigências)
alter table public.resumos_diarios
  add column if not exists processos_habilitados integer not null default 0 check (processos_habilitados between 0 and 500);
