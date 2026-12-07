-- =====================================================================
-- Quem habilitou cada processo: cliente_casos.habilitado_por (gravado ao entrar em "habilitado", junto com
-- habilitado_em). Preenchido para o que já foi habilitado pelo sistema, a partir do histórico de status.
-- O relatório da equipe e o relatório de trabalho passam a contar a habilitação por essa pessoa e data.
-- =====================================================================
alter table public.cliente_casos add column if not exists habilitado_por uuid references public.profiles(id) on delete set null;
create index if not exists cliente_casos_habilitado_por_idx on public.cliente_casos (habilitado_por, habilitado_em) where habilitado_por is not null;

drop trigger if exists zz_empresa_vinculos on public.cliente_casos;
create trigger zz_empresa_vinculos before insert or update on public.cliente_casos
  for each row execute function public.empresa_vinculos('cliente_id:clientes', 'assessor_id:assessores', 'encaminhado_para:@', 'habilitado_por:@');

create or replace function public.cliente_caso_habilitacao()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.status = 'habilitado' and (tg_op = 'INSERT' or old.status is distinct from 'habilitado') then
    new.habilitado_em := coalesce(new.habilitado_em, (now() at time zone 'America/Sao_Paulo')::date);
    -- quem habilitou: a pessoa logada (a menos que a gestão tenha informado outra pessoa nesta mesma gravação)
    if tg_op = 'INSERT' or new.habilitado_por is not distinct from old.habilitado_por then
      new.habilitado_por := coalesce(auth.uid(), new.habilitado_por);
    end if;
    if auth.uid() is not null and (nullif(trim(new.protocolo_inss), '') is null or nullif(trim(new.situacao_atual), '') is null) then
      raise exception 'Para habilitar, informe o número do protocolo do INSS e o estado atual do processo.' using errcode = '23514';
    end if;
  end if;
  return new;
end $$;

-- o que já foi habilitado pelo sistema: quem habilitou = quem mudou o status para "habilitado" (a última vez)
alter table public.cliente_casos disable trigger user;
update public.cliente_casos k
   set habilitado_por = x.usuario_id
  from (select distinct on (h.caso_id) h.caso_id, h.usuario_id from public.cliente_casos_historico h
         where h.para = 'habilitado' and h.usuario_id is not null order by h.caso_id, h.em desc) x
 where x.caso_id = k.id and k.habilitado_por is null;
alter table public.cliente_casos enable trigger user;

-- Relatório da equipe: habilitações contadas por quem habilitou e pela data da habilitação
do $$
declare v_def text := pg_get_functiondef('public.produtividade_equipe(date, date)'::regprocedure);
begin
  if position('k.habilitado_por = pe.user_id' in v_def) = 0 then
    v_def := replace(v_def, $a$(select count(*) from h where h.usuario_id = pe.user_id and h.para = 'habilitado')::int,$a$,
      $a$(select count(*) from public.cliente_casos k where k.empresa_id = v_emp and k.habilitado_por = pe.user_id and k.habilitado_em between p_de and p_ate)::int,$a$);
    if position('k.habilitado_por = pe.user_id' in v_def) = 0 then raise exception 'produtividade_equipe: trecho não encontrado'; end if;
    execute v_def;
  end if;
end $$;

-- Relatório de trabalho: habilitação atribuída à pessoa (inclusive quando a gestão corrige quem habilitou)
do $$
declare v_def text := pg_get_functiondef('public.relatorio_trabalho(uuid, date, date)'::regprocedure);
begin
  if position('Habilitou o processo' in v_def) = 0 then
    v_def := replace(v_def, $a$select g.caso_id, g.cliente_id, g.gerado_por, g.created_at,$a$,
      $a$select hk.id, hk.cliente_id, hk.habilitado_por, (hk.habilitado_em::timestamp + interval '12 hours') at time zone 'America/Sao_Paulo',
           'Habilitou o processo' || coalesce(' (protocolo ' || nullif(hk.protocolo_inss, '') || ')', '')
      from public.cliente_casos hk
     where hk.empresa_id = v_emp and hk.habilitado_por is not null and hk.habilitado_em between p_de and p_ate
       and (p_usuario is null or hk.habilitado_por = p_usuario)
    union all
    select g.caso_id, g.cliente_id, g.gerado_por, g.created_at,$a$);
    if position('Habilitou o processo' in v_def) = 0 then raise exception 'relatorio_trabalho: trecho não encontrado'; end if;
    execute v_def;
  end if;
end $$;
