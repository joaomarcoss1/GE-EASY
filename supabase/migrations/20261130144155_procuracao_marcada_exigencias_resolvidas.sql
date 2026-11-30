-- Procuração/contrato marcados como enviados (sem arquivo) também valem no processo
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
   where d.cliente_id = p_cliente and d.excluido_em is null and (d.storage_path is not null or d.marcado_enviado);
  if coalesce(v_contrato, false) or coalesce(v_procuracao, false) then
    update public.cliente_casos c
       set contrato_assinado = case when v_contrato then true else c.contrato_assinado end,
           procuracao_assinada = case when v_procuracao then true else c.procuracao_assinada end
     where c.cliente_id = p_cliente
       and c.status not in ('arquivo_morto', 'indeferido')
       and ((v_contrato and c.contrato_assinado is distinct from true) or (v_procuracao and c.procuracao_assinada is distinct from true));
  end if;
end $$;
drop trigger if exists trg_documento_assinaturas on public.documentos;
create trigger trg_documento_assinaturas after insert or update of categoria, nome, excluido_em, cliente_id, marcado_enviado on public.documentos
  for each row when (new.cliente_id is not null) execute function public.documento_sincroniza_assinaturas();

-- Resumo do dia: exigências resolvidas com o documento que resolveu (lista, como as ligações)
alter table public.resumos_diarios
  add column if not exists exigencias_detalhe jsonb not null default '[]'
    check (jsonb_typeof(exigencias_detalhe) = 'array' and jsonb_array_length(exigencias_detalhe) <= 200);
