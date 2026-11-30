-- =====================================================================
-- Contrato e procuração anexados na aba Documentos passam a valer no processo: o documento marca
-- cliente_casos.contrato_assinado / procuracao_assinada (o gatilho do processo recalcula "assinaturas" e tira a
-- pendência "Falta assinatura"). Só liga (nunca desliga o que veio da planilha ou foi marcado à mão).
-- Categorias: contrato_assinado / contrato → contrato; procuracao → procuração; contrato_procuracao → os dois.
-- Arquivo de contrato com "procura" no nome (ex.: "PROCURAÇÃO E CONTRATO.pdf") conta também como procuração.
-- =====================================================================
create or replace function public.sincronizar_assinaturas_cliente(p_cliente uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_contrato boolean; v_procuracao boolean;
begin
  if p_cliente is null then return; end if;
  select bool_or(d.categoria in ('contrato_assinado', 'contrato', 'contrato_procuracao')),
         bool_or(d.categoria in ('procuracao', 'contrato_procuracao')
                 or (d.categoria in ('contrato_assinado', 'contrato') and translate(lower(d.nome), 'ç', 'c') like '%procura%'))
    into v_contrato, v_procuracao
    from public.documentos d
   where d.cliente_id = p_cliente and d.excluido_em is null and d.storage_path is not null;
  if coalesce(v_contrato, false) or coalesce(v_procuracao, false) then
    update public.cliente_casos c
       set contrato_assinado = case when v_contrato then true else c.contrato_assinado end,
           procuracao_assinada = case when v_procuracao then true else c.procuracao_assinada end
     where c.cliente_id = p_cliente
       and c.status not in ('arquivo_morto', 'indeferido')
       and ((v_contrato and c.contrato_assinado is distinct from true) or (v_procuracao and c.procuracao_assinada is distinct from true));
  end if;
end $$;
revoke execute on function public.sincronizar_assinaturas_cliente(uuid) from public, anon, authenticated;

create or replace function public.documento_sincroniza_assinaturas()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform public.sincronizar_assinaturas_cliente(new.cliente_id);
  return null;
end $$;
revoke execute on function public.documento_sincroniza_assinaturas() from public, anon, authenticated;
drop trigger if exists trg_documento_assinaturas on public.documentos;
create trigger trg_documento_assinaturas after insert or update of categoria, nome, excluido_em, cliente_id on public.documentos
  for each row when (new.cliente_id is not null) execute function public.documento_sincroniza_assinaturas();

-- processo novo de um cliente que já mandou contrato/procuração também já nasce com eles
create or replace function public.caso_sincroniza_assinaturas()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform public.sincronizar_assinaturas_cliente(new.cliente_id);
  return null;
end $$;
revoke execute on function public.caso_sincroniza_assinaturas() from public, anon, authenticated;
drop trigger if exists trg_caso_assinaturas on public.cliente_casos;
create trigger trg_caso_assinaturas after insert on public.cliente_casos
  for each row execute function public.caso_sincroniza_assinaturas();

-- acerta o que já foi enviado
do $$ declare r record; begin
  for r in select distinct d.cliente_id from public.documentos d where d.cliente_id is not null and d.excluido_em is null
            and d.categoria in ('contrato_assinado', 'contrato', 'contrato_procuracao', 'procuracao') loop
    perform public.sincronizar_assinaturas_cliente(r.cliente_id);
  end loop;
end $$;
