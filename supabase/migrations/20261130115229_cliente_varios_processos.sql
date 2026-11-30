-- =====================================================================
-- Mesmo cliente em mais de um processo (benefício): outro tipo ou outro do mesmo tipo. Quem abre um segundo
-- processo do mesmo tipo confirma (mesmo_tipo_confirmado) e ele deixa de aparecer como "duplicado" nas inconsistências.
-- =====================================================================
alter table public.cliente_casos add column if not exists mesmo_tipo_confirmado boolean not null default false;
comment on column public.cliente_casos.mesmo_tipo_confirmado is
  'Aberto de propósito como outro processo do mesmo tipo para o cliente (não é duplicidade).';

-- "duplicado": só pares em que nenhum dos dois foi confirmado como outro processo do mesmo tipo
do $$
declare v_def text := pg_get_functiondef('public.inconsistencias_processos'::regproc);
begin
  v_def := replace(v_def,
    'from c where c.status not in (''arquivo_morto'', ''indeferido'')
     and exists (select 1 from public.cliente_casos o where o.cliente_id = c.cliente_id and o.id <> c.id and o.tipo = c.tipo and o.status not in (''arquivo_morto'', ''indeferido''))',
    'from c where c.status not in (''arquivo_morto'', ''indeferido'') and not c.mesmo_tipo_confirmado
     and exists (select 1 from public.cliente_casos o where o.cliente_id = c.cliente_id and o.id <> c.id and o.tipo = c.tipo and o.status not in (''arquivo_morto'', ''indeferido'') and not o.mesmo_tipo_confirmado)');
  if position('not c.mesmo_tipo_confirmado' in v_def) = 0 then
    raise exception 'inconsistencias_processos: trecho de duplicado não encontrado';
  end if;
  execute v_def;
end $$;
