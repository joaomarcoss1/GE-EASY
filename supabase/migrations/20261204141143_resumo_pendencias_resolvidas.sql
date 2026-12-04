-- Resumo do dia: lista de pendências resolvidas (cliente + o que resolveu + descrição), como a de exigências.
-- Entra no histórico do cliente (uma vez) e no relatório de trabalho.
alter table public.resumos_diarios
  add column if not exists pendencias_detalhe jsonb not null default '[]'::jsonb;
do $$ begin
  alter table public.resumos_diarios add constraint resumos_diarios_pendencias_detalhe_check
    check (jsonb_typeof(pendencias_detalhe) = 'array' and jsonb_array_length(pendencias_detalhe) <= 200);
exception when duplicate_object then null; end $$;

do $$
declare v_def text := pg_get_functiondef('public.relatorio_trabalho(uuid, date, date)'::regprocedure);
begin
  if position('Pendência resolvida: ' in v_def) = 0 then
    v_def := replace(v_def, $a$select g.caso_id, g.cliente_id, g.gerado_por, g.created_at,$a$,
      $a$select ult.caso_id, (x->>'cliente_id')::uuid, r.usuario_id, (r.data::timestamp + interval '12 hours') at time zone 'America/Sao_Paulo',
           'Pendência resolvida: ' || coalesce(x->>'documento', '') || coalesce(' - ' || nullif(x->>'obs', ''), '')
      from public.resumos_diarios r cross join lateral jsonb_array_elements(coalesce(r.pendencias_detalhe, '[]'::jsonb)) x
      left join ult on ult.cliente_id = case when coalesce(x->>'cliente_id', '') ~ '^[0-9a-f-]{36}$' then (x->>'cliente_id')::uuid end
     where r.empresa_id = v_emp and r.data between p_de and p_ate and (p_usuario is null or r.usuario_id = p_usuario)
       and coalesce(x->>'cliente_id', '') ~ '^[0-9a-f-]{36}$'
    union all
    select g.caso_id, g.cliente_id, g.gerado_por, g.created_at,$a$);
    if position('Pendência resolvida: ' in v_def) = 0 then raise exception 'relatorio_trabalho: trecho não encontrado'; end if;
    execute v_def;
  end if;
end $$;
