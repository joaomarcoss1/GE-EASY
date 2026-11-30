-- =====================================================================
-- "Marcar enviado" no checklist do cadastro: o documento fica registrado como enviado (quem e quando), conta como
-- entregue e NÃO vai para a fila de conferência da Central de documentação.
-- =====================================================================
alter table public.documentos
  add column if not exists marcado_enviado boolean not null default false,
  add column if not exists marcado_enviado_em timestamptz,
  add column if not exists marcado_enviado_por uuid references public.profiles(id) on delete set null;

-- Situação: aprovado > enviado (marcado) > em análise > recusado > vencido; "enviado" conta como entregue
create or replace function public.situacao_documental(p_cliente uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_cli record; v jsonb;
begin
  select c.id, c.empresa_id, c.tipo_pessoa into v_cli from public.clientes c where c.id = p_cliente;
  if not found or (auth.uid() is not null and not public.can_access_cliente(p_cliente)) then return null; end if;
  select jsonb_build_object(
    'exigidos', coalesce(jsonb_agg(jsonb_build_object('categoria', t.categoria, 'nome', t.nome, 'obrigatorio', t.obrigatorio,
                  'situacao', coalesce(d.situacao, 'faltando'), 'enviado_em', d.enviado_em, 'enviado_por', d.enviado_por) order by t.ordem, t.nome), '[]'::jsonb),
    'faltando', coalesce(jsonb_agg(t.nome order by t.ordem, t.nome) filter (where t.obrigatorio and coalesce(d.situacao, 'faltando') not in ('aprovado', 'enviado')), '[]'::jsonb),
    'completo', bool_and(not t.obrigatorio or coalesce(d.situacao, '') in ('aprovado', 'enviado')) is not false)
    into v
    from public.documento_tipos t
    left join lateral (
      select case
               when bool_or(x.analise_status = 'aprovado' and (x.validade is null or x.validade >= current_date)) then 'aprovado'
               when bool_or(x.marcado_enviado) then 'enviado'
               when bool_or(x.analise_status in ('enviado', 'em_analise')) then 'em_analise'
               when bool_or(x.analise_status = 'recusado') then 'recusado'
               when bool_or(x.analise_status = 'vencido' or x.validade < current_date) then 'vencido'
             end as situacao,
             max(x.marcado_enviado_em) filter (where x.marcado_enviado) as enviado_em,
             (array_agg(x.marcado_enviado_por order by x.marcado_enviado_em desc) filter (where x.marcado_enviado))[1] as enviado_por
        from public.documentos x
       where x.cliente_id = v_cli.id and x.categoria = t.categoria and x.excluido_em is null
    ) d on true
   where t.empresa_id = v_cli.empresa_id and t.ativo and t.escopo = 'cadastro'
     and ((v_cli.tipo_pessoa = 'PF' and t.aplica_pf) or (v_cli.tipo_pessoa = 'PJ' and t.aplica_pj));
  return v;
end $$;

-- O cadastro fica completo também quando a marcação de enviado muda
do $$
declare d text := pg_get_functiondef('public.documento_atualiza_cliente'::regproc);
begin
  d := replace(d, 'and new.excluido_em is not distinct from old.excluido_em then',
                  'and new.excluido_em is not distinct from old.excluido_em and new.marcado_enviado is not distinct from old.marcado_enviado then');
  if position('new.marcado_enviado is not distinct from old.marcado_enviado' in d) = 0 then
    raise exception 'documento_atualiza_cliente: trecho não encontrado';
  end if;
  execute d;
end $$;

-- Marca como enviado: um arquivo já anexado (corrige a categoria) ou um registro sem arquivo (papel, WhatsApp)
create or replace function public.marcar_documento_enviado(p_cliente uuid, p_categoria text, p_doc uuid default null, p_obs text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_emp uuid := public.empresa_atual(); v_id uuid; v_nome text;
begin
  if not public.is_active_user() or not public.tem_permissao('clientes.write') then
    raise exception 'Sem permissão.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.clientes c where c.id = p_cliente and c.empresa_id = v_emp and c.excluido_em is null)
     or not public.can_access_cliente(p_cliente) then
    raise exception 'Cliente não encontrado ou sem acesso.' using errcode = '42501';
  end if;
  select t.nome into v_nome from public.documento_tipos t where t.empresa_id = v_emp and t.categoria = p_categoria and t.ativo limit 1;
  if v_nome is null then raise exception 'Documento exigido inválido.' using errcode = '22023'; end if;
  if p_doc is not null then
    update public.documentos
       set categoria = p_categoria, marcado_enviado = true, marcado_enviado_em = now(), marcado_enviado_por = auth.uid()
     where id = p_doc and cliente_id = p_cliente and empresa_id = v_emp and excluido_em is null
     returning id into v_id;
    if v_id is null then raise exception 'Arquivo não encontrado neste cliente.' using errcode = '22023'; end if;
  else
    insert into public.documentos (empresa_id, cliente_id, categoria, nome, storage_path, enviado_por, marcado_enviado, marcado_enviado_em, marcado_enviado_por)
    values (v_emp, p_cliente, p_categoria,
            left(v_nome || ' — enviado' || coalesce(': ' || nullif(trim(p_obs), ''), ''), 255),
            null, auth.uid(), true, now(), auth.uid())
    returning id into v_id;
  end if;
  return v_id;
end $$;
revoke execute on function public.marcar_documento_enviado(uuid, text, uuid, text) from public, anon;
grant execute on function public.marcar_documento_enviado(uuid, text, uuid, text) to authenticated;
