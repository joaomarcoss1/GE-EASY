-- =====================================================================
-- Setor Ajuizamento: processos que vão para a Justiça. Status "Para ajuizar" (ajuizar) e "Judicializado" ficam
-- nesse setor. Responsáveis: membros do departamento "Ajuizamento" (Alyson e Vanuza na EASY), que recebem o aviso
-- do encaminhamento e enxergam o cliente dos processos do setor (can_access_cliente).
-- =====================================================================
alter table public.cliente_casos drop constraint cliente_casos_status_check;
alter table public.cliente_casos add constraint cliente_casos_status_check check (status = any (array[
  'arquivo_morto', 'habilitado', 'habilitacao', 'pendencia', 'exigencia', 'em_analise', 'deferido', 'indeferido',
  'aguardando_idade', 'ajuizar', 'judicializado', 'outros']));
alter table public.cliente_casos drop constraint cliente_casos_setor_check;
alter table public.cliente_casos add constraint cliente_casos_setor_check
  check (setor = any (array['analise', 'pendencias', 'exigencias', 'comercial', 'ajuizamento', 'arquivo']));

create or replace function public.setor_do_status(p_status text)
returns text language sql immutable set search_path = '' as $$
  select case p_status when 'em_analise' then 'analise' when 'pendencia' then 'pendencias' when 'exigencia' then 'exigencias'
                       when 'ajuizar' then 'ajuizamento' when 'judicializado' then 'ajuizamento'
                       when 'arquivo_morto' then 'arquivo' else 'comercial' end
$$;

-- processos já judicializados passam para o setor (sem disparar gatilhos)
alter table public.cliente_casos disable trigger user;
update public.cliente_casos set setor = 'ajuizamento' where status in ('ajuizar', 'judicializado') and setor is distinct from 'ajuizamento';
alter table public.cliente_casos enable trigger user;

-- departamento Ajuizamento com Alyson e Vanuza (EASY)
do $$
declare v_emp uuid := 'bdee63cf-d92f-4c1c-bc07-c48d30ffb7d6'; v_dep uuid; u uuid;
begin
  if not exists (select 1 from public.empresas where id = v_emp) then return; end if;
  select id into v_dep from public.departamentos where empresa_id = v_emp and nome = 'Ajuizamento';
  if v_dep is null then
    insert into public.departamentos (empresa_id, nome, sigla, descricao, cor)
    values (v_emp, 'Ajuizamento', 'AJZ', 'Processos encaminhados para ajuizar (ação judicial)', 'violet')
    returning id into v_dep;
  end if;
  for u in select p.id from public.profiles p join public.empresa_membros m on m.user_id = p.id and m.empresa_id = v_emp
            where p.full_name in ('Alyson Barbosa', 'Vanuza Barbosa') loop
    insert into public.departamento_membros (departamento_id, user_id, empresa_id, funcao)
    values (v_dep, u, v_emp, 'responsavel')
    on conflict do nothing;
  end loop;
end $$;

-- membro ativo do departamento Ajuizamento da empresa atual
create or replace function public.eh_ajuizador()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.departamento_membros dm join public.departamentos d on d.id = dm.departamento_id
                  where dm.user_id = auth.uid() and dm.ativo and d.ativo and d.nome = 'Ajuizamento'
                    and d.empresa_id = public.empresa_atual())
$$;
revoke execute on function public.eh_ajuizador() from public, anon;
grant execute on function public.eh_ajuizador() to authenticated;

-- aviso do encaminhamento: o setor Ajuizamento avisa os membros do departamento
do $$
declare v_def text := pg_get_functiondef('public.cliente_caso_encaminhado'::regproc);
begin
  v_def := replace(v_def, 'when ''comercial'' then ''Comercial'' else ''Arquivo'' end',
                          'when ''comercial'' then ''Comercial'' when ''ajuizamento'' then ''Ajuizamento'' else ''Arquivo'' end');
  v_def := replace(v_def, 'elsif new.setor in (''analise'', ''pendencias'', ''exigencias'') then',
                          'elsif new.setor in (''analise'', ''pendencias'', ''exigencias'', ''ajuizamento'') then');
  if position('''ajuizamento'' then ''Ajuizamento''' in v_def) = 0 or position('''exigencias'', ''ajuizamento'')' in v_def) = 0 then
    raise exception 'cliente_caso_encaminhado: trecho não encontrado';
  end if;
  execute v_def;
end $$;

-- quem é do Ajuizamento enxerga o cliente dos processos do setor
do $$
declare v_def text := pg_get_functiondef('public.can_access_cliente'::regproc);
begin
  v_def := replace(v_def,
    'or exists (select 1 from public.cliente_casos k0 where k0.cliente_id = c.id and k0.encaminhado_para = auth.uid())',
    'or exists (select 1 from public.cliente_casos k0 where k0.cliente_id = c.id and k0.encaminhado_para = auth.uid())
            or (public.eh_ajuizador() and exists (select 1 from public.cliente_casos k2 where k2.cliente_id = c.id and k2.setor = ''ajuizamento''))');
  if position('k2.setor = ''ajuizamento''' in v_def) = 0 then
    raise exception 'can_access_cliente: trecho não encontrado';
  end if;
  execute v_def;
end $$;
