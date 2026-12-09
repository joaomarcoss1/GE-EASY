-- Prazos operacionais (documentação e processos) com setor responsável, alertas diários e agenda.
--   * cliente_casos.prazo_em / prazo_motivo: prazo livre do processo (ex.: aguardando idade, retorno do INSS).
--   * _prazos_operacionais(empresa, de, ate): lista única (exigência, perícia, avaliação social, prazo do processo,
--     item de ficha com prazo, documentação do cadastro) com os responsáveis (setor + pessoas ligadas).
--   * prazos_operacionais(de, ate): o que a pessoa logada vê (é responsável ou tem clientes.ver_todos).
--   * alertas_prazos_processos(): avisos D-3, D-1, no dia e vencidos (1º dia e a cada 7) para o setor.

alter table public.cliente_casos
  add column if not exists prazo_em date,
  add column if not exists prazo_motivo text check (prazo_motivo is null or char_length(prazo_motivo) <= 200);

create index if not exists cliente_casos_prazo_em_idx on public.cliente_casos (empresa_id, prazo_em) where prazo_em is not null;

-- Pessoas de um departamento (pelo nome), ativas
create or replace function public.membros_departamento(p_empresa uuid, p_nome text)
returns uuid[] language sql stable security definer set search_path = '' as $$
  select coalesce(array(
    select distinct dm.user_id from public.departamento_membros dm
      join public.departamentos d on d.id = dm.departamento_id
      join public.empresa_membros m on m.user_id = dm.user_id and m.empresa_id = d.empresa_id and m.ativo
     where d.empresa_id = p_empresa and d.ativo and dm.ativo and d.nome = p_nome
       and (dm.valido_ate is null or dm.valido_ate >= current_date)), '{}'::uuid[])
$$;

-- Responsáveis pelo setor do processo (status manda; habilitação = habilitadores)
create or replace function public.responsaveis_setor_caso(p_empresa uuid, p_status text, p_setor text)
returns uuid[] language sql stable security definer set search_path = '' as $$
  select case
    when p_status = 'habilitacao' then public.habilitadores(p_empresa)
    else case coalesce(p_setor, public.setor_do_status(p_status))
      when 'analise' then public.membros_departamento(p_empresa, 'Análise')
      when 'pendencias' then public.membros_departamento(p_empresa, 'Pendências')
      when 'exigencias' then public.membros_departamento(p_empresa, 'Exigências')
      when 'ajuizamento' then public.membros_departamento(p_empresa, 'Ajuizamento')
      when 'arquivo' then public.membros_departamento(p_empresa, 'Administrativo')
      else '{}'::uuid[] end
  end
$$;

-- Quando ninguém do setor está cadastrado: gestão da empresa
create or replace function public._gestao_empresa(p_empresa uuid)
returns uuid[] language sql stable security definer set search_path = '' as $$
  select coalesce(array(select m.user_id from public.empresa_membros m
                         where m.empresa_id = p_empresa and m.ativo and m.role in ('admin', 'gestor')), '{}'::uuid[])
$$;

create or replace function public._prazos_operacionais(p_empresa uuid, p_de date, p_ate date)
returns table (
  tipo text, chave text, data date, titulo text, detalhe text,
  cliente_id uuid, cliente_nome text, caso_id uuid, setor text, responsaveis uuid[]
)
language sql stable security definer set search_path = '' as $$
  with casos as (
    select c.*, cl.nome as cliente_nome,
           (select a.user_id from public.assessores a where a.id = coalesce(c.assessor_id, cl.assessor_id)) as assessor_user,
           cl.consultor_id
      from public.cliente_casos c
      join public.clientes cl on cl.id = c.cliente_id and cl.excluido_em is null
     where c.empresa_id = p_empresa and c.status not in ('arquivo_morto', 'indeferido')
  ),
  brutos as (
    -- exigência do INSS
    select 'exigencia'::text as tipo, 'exig:' || c.id as chave, c.exigencia_prazo as data,
           'Exigência do INSS' || case when c.exigencia_prorrogada then ' (prorrogada)' else '' end as titulo,
           c.tipo as detalhe, c.cliente_id, c.cliente_nome, c.id as caso_id, 'exigencias'::text as setor,
           public.membros_departamento(p_empresa, 'Exigências') || coalesce(array[c.encaminhado_para], '{}') as resp
      from casos c where c.status = 'exigencia' and c.exigencia_prazo is not null
    union all
    -- perícia médica
    select 'pericia', 'pericia:' || c.id, c.pericia_em, 'Perícia do INSS', c.tipo, c.cliente_id, c.cliente_nome, c.id,
           coalesce(c.setor, public.setor_do_status(c.status)),
           public.responsaveis_setor_caso(p_empresa, c.status, c.setor) || coalesce(array[c.assessor_user, c.encaminhado_para], '{}')
      from casos c where c.pericia_em is not null
    union all
    -- avaliação social
    select 'avaliacao', 'avaliacao:' || c.id, c.avaliacao_em, 'Avaliação social do INSS', c.tipo, c.cliente_id, c.cliente_nome, c.id,
           coalesce(c.setor, public.setor_do_status(c.status)),
           public.responsaveis_setor_caso(p_empresa, c.status, c.setor) || coalesce(array[c.assessor_user, c.encaminhado_para], '{}')
      from casos c where c.avaliacao_em is not null
    union all
    -- prazo livre do processo
    select 'processo', 'proc:' || c.id, c.prazo_em, coalesce(nullif(c.prazo_motivo, ''), 'Prazo do processo'), c.tipo,
           c.cliente_id, c.cliente_nome, c.id, coalesce(c.setor, public.setor_do_status(c.status)),
           public.responsaveis_setor_caso(p_empresa, c.status, c.setor)
             || coalesce(array[c.encaminhado_para], '{}')
             || case when coalesce(c.setor, public.setor_do_status(c.status)) = 'comercial' and c.status <> 'habilitacao'
                     then coalesce(array[c.assessor_user], '{}') else '{}' end
      from casos c where c.prazo_em is not null
    union all
    -- item de ficha de pendência/exigência com prazo, não resolvido
    select 'ficha', 'ficha:' || i.id, i.prazo,
           case f.tipo when 'exigencia' then 'Ficha de exigência nº ' else 'Ficha de pendência nº ' end || f.numero,
           left(i.texto, 200), f.cliente_id, cl.nome, f.caso_id,
           case f.tipo when 'exigencia' then 'exigencias' else 'pendencias' end,
           public.membros_departamento(p_empresa, case f.tipo when 'exigencia' then 'Exigências' else 'Pendências' end)
             || coalesce(array[f.responsavel_id], '{}')
      from public.ficha_pendencia_itens i
      join public.fichas_pendencia f on f.id = i.ficha_id and f.status = 'aberta'
      join public.clientes cl on cl.id = f.cliente_id and cl.excluido_em is null
     where i.empresa_id = p_empresa and i.prazo is not null and not i.resolvida
    union all
    -- documentação do cadastro (prazo da carteira)
    select 'documentacao', 'doc:' || cl.id, (cl.prazo_documentacao at time zone 'America/Sao_Paulo')::date,
           'Prazo da documentação do cadastro', null, cl.id, cl.nome, null, 'comercial',
           coalesce(array[cl.consultor_id, (select a.user_id from public.assessores a where a.id = cl.assessor_id)], '{}')
             || coalesce(array(
                  select dm2.user_id from public.departamento_membros dm
                    join public.departamentos d on d.id = dm.departamento_id and d.tipo = 'consultor'
                    join public.departamento_membros dm2 on dm2.departamento_id = d.id and dm2.ativo
                    join public.departamento_niveis n on n.id = dm2.nivel_id and n.ordem >= 2
                   where dm.user_id = cl.consultor_id), '{}')
      from public.clientes cl
     where cl.empresa_id = p_empresa and cl.excluido_em is null and cl.status_cadastro = 'pendente_documentacao'
       and cl.prazo_documentacao is not null
  )
  select b.tipo, b.chave, b.data, b.titulo, b.detalhe, b.cliente_id, b.cliente_nome, b.caso_id, b.setor,
         coalesce(nullif(array(select distinct u from unnest(b.resp) u where u is not null), '{}'), public._gestao_empresa(p_empresa))
    from brutos b
   where b.data between p_de and p_ate
$$;

revoke all on function public._prazos_operacionais(uuid, date, date) from public, anon, authenticated;
grant execute on function public._prazos_operacionais(uuid, date, date) to service_role;
revoke all on function public.membros_departamento(uuid, text) from public, anon, authenticated;
revoke all on function public.responsaveis_setor_caso(uuid, text, text) from public, anon, authenticated;
revoke all on function public._gestao_empresa(uuid) from public, anon, authenticated;

-- O que a pessoa logada vê: os prazos pelos quais responde; quem vê todos os clientes vê tudo.
create or replace function public.prazos_operacionais(p_de date, p_ate date)
returns table (
  tipo text, chave text, data date, titulo text, detalhe text,
  cliente_id uuid, cliente_nome text, caso_id uuid, setor text, meu boolean
)
language plpgsql stable security definer set search_path = '' as $$
declare v_emp uuid := public.empresa_atual(); v_uid uuid := auth.uid(); v_todos boolean;
begin
  if v_uid is null or v_emp is null then return; end if;
  if p_ate - p_de > 400 then raise exception 'Período muito longo'; end if;
  v_todos := public.tem_permissao('clientes.ver_todos');
  return query
    select p.tipo, p.chave, p.data, p.titulo, p.detalhe, p.cliente_id, p.cliente_nome, p.caso_id, p.setor,
           v_uid = any(p.responsaveis)
      from public._prazos_operacionais(v_emp, p_de, p_ate) p
     where v_todos or v_uid = any(p.responsaveis)
     order by p.data, p.cliente_nome;
end $$;
revoke all on function public.prazos_operacionais(date, date) from public, anon;
grant execute on function public.prazos_operacionais(date, date) to authenticated;

-- Alerta diário: D-3, D-1, no dia; vencido no 1º dia e a cada 7 dias (até 60 dias).
create or replace function public.alertas_prazos_processos()
returns integer language plpgsql security definer set search_path = '' as $$
declare e record; n int := 0; k int; v_hoje date;
begin
  for e in select id, coalesce(fuso, 'America/Sao_Paulo') fuso from public.empresas where status in ('trial', 'ativa') loop
    v_hoje := (now() at time zone e.fuso)::date;
    insert into public.notificacoes (empresa_id, user_id, titulo, mensagem, link, chave)
    select e.id, u,
           case when x.dias < 0 then x.rotulo || ' VENCIDO há ' || (-x.dias) || ' dia(s)'
                when x.dias = 0 then x.rotulo || ' vence HOJE'
                else x.rotulo || ' em ' || x.dias || ' dia(s)' end,
           left(coalesce(x.cliente_nome, '') || ' · ' || x.titulo
                || coalesce(' — ' || left(x.detalhe, 100), '') || ' · ' || to_char(x.data, 'DD/MM/YYYY'), 300),
           '/clientes/' || x.cliente_id,
           -- documentação usa a mesma chave da rotina da carteira (sem aviso repetido no mesmo dia)
           case when x.tipo = 'documentacao' then 'doc-prazo:' || x.cliente_id || ':' || x.dias
                else 'prazo-op:' || x.chave || ':' || v_hoje end
      from (
        select p.*, p.data - v_hoje as dias,
               case p.tipo when 'exigencia' then 'Prazo da exigência' when 'pericia' then 'Perícia'
                           when 'avaliacao' then 'Avaliação social' when 'ficha' then 'Prazo da ficha'
                           when 'documentacao' then 'Prazo da documentação' else 'Prazo do processo' end as rotulo
          from public._prazos_operacionais(e.id, v_hoje - 60, v_hoje + 3) p
      ) x
      cross join lateral unnest(x.responsaveis) u
     where x.cliente_id is not null
       and (x.dias in (3, 1, 0) or x.dias = -1 or (x.dias < -1 and (-x.dias - 1) % 7 = 0))
    on conflict (user_id, chave) where chave is not null do nothing;
    get diagnostics k = row_count; n := n + k;
  end loop;
  return n;
end $$;
revoke all on function public.alertas_prazos_processos() from public, anon, authenticated;

-- Substitui o aviso antigo de exigência (que ia para todos com processos.status_restritos)
do $$ begin
  if exists (select 1 from cron.job where jobname = 'geeasy-exigencias') then
    perform cron.unschedule('geeasy-exigencias');
  end if;
  if exists (select 1 from cron.job where jobname = 'geeasy-prazos-processos') then
    perform cron.unschedule('geeasy-prazos-processos');
  end if;
  perform cron.schedule('geeasy-prazos-processos', '0 11 * * *', 'select public.alertas_prazos_processos()');
end $$;

-- Itens da agenda enviados ao Google (por pessoa), só o servidor (service role) usa
create table if not exists public.agenda_google_itens (
  user_id uuid not null references auth.users(id) on delete cascade,
  chave text not null,
  empresa_id uuid not null references public.empresas(id) on delete cascade,
  google_event_id text not null,
  data date not null,
  titulo text not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, chave)
);
alter table public.agenda_google_itens enable row level security;
drop policy if exists agenda_google_itens_empresa on public.agenda_google_itens;
create policy agenda_google_itens_empresa on public.agenda_google_itens as restrictive for all to authenticated
  using (empresa_id = (select public.empresa_atual())) with check (empresa_id = (select public.empresa_atual()));
revoke all on public.agenda_google_itens from anon, authenticated;
