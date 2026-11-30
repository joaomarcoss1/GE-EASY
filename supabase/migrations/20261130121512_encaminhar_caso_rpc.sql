-- =====================================================================
-- encaminhar_caso: quem enxerga e pode editar o processo agora pode mandá-lo para qualquer setor, inclusive para
-- um status que ela mesma não vê (ex.: a habilitação devolve para Pendências). As mesmas regras de leitura de
-- cliente_casos (permissivas + restritiva de status) são conferidas antes de gravar.
-- =====================================================================
create or replace function public.encaminhar_caso(
  p_caso uuid, p_setor text, p_status text, p_destinatario uuid, p_obs text,
  p_protocolo text default null, p_situacao text default null
) returns void language plpgsql security definer set search_path = '' as $$
declare v record; v_restritos text[] := array['pendencia', 'exigencia', 'em_analise'];
begin
  if not public.is_active_user() or not public.tem_permissao('clientes.write') then
    raise exception 'Sem permissão para encaminhar processos.' using errcode = '42501';
  end if;
  if p_setor is null or public.setor_do_status(p_status) <> p_setor then
    raise exception 'Status não pertence ao setor escolhido.' using errcode = '22023';
  end if;
  if nullif(trim(coalesce(p_obs, '')), '') is null then
    raise exception 'Escreva o que precisa ser feito.' using errcode = '22023';
  end if;
  select c.id, c.cliente_id, c.status, c.empresa_id into v from public.cliente_casos c
   where c.id = p_caso and c.empresa_id = public.empresa_atual();
  if not found then raise exception 'Processo não encontrado.' using errcode = '42501'; end if;
  -- a pessoa precisa enxergar o processo hoje (mesmas regras do RLS de leitura)
  if not ((public.tem_permissao('clientes.ver_todos') or public.is_backoffice() or public.can_access_cliente(v.cliente_id))
          and (v.status <> all (v_restritos) or public.tem_permissao('processos.status_restritos'))) then
    raise exception 'Processo não encontrado ou sem permissão.' using errcode = '42501';
  end if;
  if p_destinatario is not null and not exists (
       select 1 from public.empresa_membros m join public.profiles pr on pr.id = m.user_id
        where m.empresa_id = v.empresa_id and m.user_id = p_destinatario and m.ativo and pr.active) then
    raise exception 'Pessoa de destino inválida.' using errcode = '22023';
  end if;
  update public.cliente_casos
     set status = p_status, setor = p_setor, encaminhado_para = p_destinatario,
         encaminhamento_obs = left(trim(p_obs), 1000), encaminhado_em = clock_timestamp(),
         protocolo_inss = case when p_status = 'habilitado' then coalesce(nullif(trim(p_protocolo), ''), protocolo_inss) else protocolo_inss end,
         situacao_atual = case when p_status = 'habilitado' then coalesce(nullif(trim(p_situacao), ''), situacao_atual) else situacao_atual end
   where id = p_caso;
end $$;
revoke execute on function public.encaminhar_caso(uuid, text, text, uuid, text, text, text) from public, anon;
grant execute on function public.encaminhar_caso(uuid, text, text, uuid, text, text, text) to authenticated;
