-- Botões "Pendência cumprida", "Exigência cumprida" e "Processo concedido".
--   * cumprir_caso(caso, tipo, destino, destinatario, obs): pendência/exigência cumprida → grava data e quem cumpriu,
--     marca a exigência como cumprida e encaminha para análise (em_analise) ou habilitação, avisando o setor/pessoa.
--   * conceder_caso(caso, data, obs): benefício concedido → status "deferido" (rótulo "Concedido"), data e quem lançou,
--     e o processo vai para o setor Arquivo.

alter table public.cliente_casos
  add column if not exists pendencia_cumprida_em date,
  add column if not exists pendencia_cumprida_por uuid references public.profiles(id) on delete set null,
  add column if not exists exigencia_cumprida_em date,
  add column if not exists exigencia_cumprida_por uuid references public.profiles(id) on delete set null,
  add column if not exists concedido_em date,
  add column if not exists concedido_por uuid references public.profiles(id) on delete set null;

create index if not exists cliente_casos_concedido_idx on public.cliente_casos (empresa_id, concedido_em) where concedido_em is not null;

drop trigger if exists zz_empresa_vinculos on public.cliente_casos;
create trigger zz_empresa_vinculos before insert or update on public.cliente_casos
  for each row execute function public.empresa_vinculos('cliente_id:clientes', 'assessor_id:assessores', 'encaminhado_para:@',
    'habilitado_por:@', 'pendencia_cumprida_por:@', 'exigencia_cumprida_por:@', 'concedido_por:@');

-- Concedido (deferido) vai para o arquivamento
create or replace function public.setor_do_status(p_status text)
returns text language sql immutable set search_path = '' as $$
  select case p_status when 'em_analise' then 'analise' when 'pendencia' then 'pendencias' when 'exigencia' then 'exigencias'
                       when 'ajuizar' then 'ajuizamento' when 'judicializado' then 'ajuizamento'
                       when 'arquivo_morto' then 'arquivo' when 'deferido' then 'arquivo' else 'comercial' end
$$;
update public.cliente_casos set setor = 'arquivo' where status = 'deferido' and setor is distinct from 'arquivo';

create or replace function public.cumprir_caso(p_caso uuid, p_tipo text, p_destino text, p_destinatario uuid, p_obs text)
returns void language plpgsql security definer set search_path = '' as $$
declare v record; v_hoje date := (now() at time zone 'America/Sao_Paulo')::date; v_status text; v_setor text; v_ficha int;
begin
  if not public.is_active_user() or not public.tem_permissao('clientes.write') or not public.tem_permissao('processos.status_restritos') then
    raise exception 'Sem permissão para concluir pendências e exigências.' using errcode = '42501';
  end if;
  if p_tipo not in ('pendencia', 'exigencia') then raise exception 'Tipo inválido.' using errcode = '22023'; end if;
  if p_destino not in ('analise', 'habilitacao') then raise exception 'Escolha para onde o processo vai.' using errcode = '22023'; end if;
  select c.id, c.status, c.cliente_id into v from public.cliente_casos c where c.id = p_caso and c.empresa_id = public.empresa_atual() for update;
  if not found then raise exception 'Processo não encontrado.' using errcode = '42501'; end if;
  if v.status <> p_tipo then
    raise exception 'O processo não está em %.', case p_tipo when 'pendencia' then 'pendência' else 'exigência' end using errcode = '22023';
  end if;
  select f.numero into v_ficha from public.fichas_pendencia f where f.caso_id = p_caso and f.tipo = p_tipo and f.status = 'aberta' limit 1;
  if found then
    raise exception 'Há a ficha de % nº % aberta para este processo: encerre pela ficha (ela registra o destino e a assinatura).',
      case p_tipo when 'pendencia' then 'pendência' else 'exigência' end, v_ficha using errcode = '22023';
  end if;
  v_status := case p_destino when 'analise' then 'em_analise' else 'habilitacao' end;
  v_setor := public.setor_do_status(v_status);
  if p_tipo = 'pendencia' then
    update public.cliente_casos set pendencia_cumprida_em = v_hoje, pendencia_cumprida_por = auth.uid() where id = p_caso;
  else
    update public.cliente_casos
       set exigencia_cumprida_em = v_hoje, exigencia_cumprida_por = auth.uid(),
           exigencia_situacao = 'Cumprida em ' || to_char(v_hoje, 'DD/MM/YYYY')
     where id = p_caso;
  end if;
  perform public.encaminhar_caso(p_caso, v_setor, v_status, p_destinatario,
    case p_tipo when 'pendencia' then 'Pendência cumprida' else 'Exigência cumprida' end
      || coalesce(': ' || nullif(trim(p_obs), ''), ''));
end $$;
revoke all on function public.cumprir_caso(uuid, text, text, uuid, text) from public, anon;
grant execute on function public.cumprir_caso(uuid, text, text, uuid, text) to authenticated;

create or replace function public.conceder_caso(p_caso uuid, p_data date, p_obs text)
returns void language plpgsql security definer set search_path = '' as $$
declare v record; v_hoje date := (now() at time zone 'America/Sao_Paulo')::date; v_data date := coalesce(p_data, (now() at time zone 'America/Sao_Paulo')::date);
begin
  if not public.is_active_user() or not public.tem_permissao('clientes.write') then
    raise exception 'Sem permissão para alterar processos.' using errcode = '42501';
  end if;
  if v_data > v_hoje or v_data < date '2000-01-01' then raise exception 'Data da concessão inválida.' using errcode = '22023'; end if;
  select c.id, c.status, c.cliente_id into v from public.cliente_casos c where c.id = p_caso and c.empresa_id = public.empresa_atual() for update;
  if not found then raise exception 'Processo não encontrado.' using errcode = '42501'; end if;
  if not ((public.tem_permissao('clientes.ver_todos') or public.is_backoffice() or public.can_access_cliente(v.cliente_id))
          and (v.status <> all (array['pendencia', 'exigencia', 'em_analise']) or public.tem_permissao('processos.status_restritos'))) then
    raise exception 'Processo não encontrado ou sem permissão.' using errcode = '42501';
  end if;
  if v.status = 'deferido' then raise exception 'Este processo já está como concedido.' using errcode = '22023'; end if;
  update public.cliente_casos
     set status = 'deferido', concedido_em = v_data, concedido_por = auth.uid(),
         situacao_atual = left(coalesce(nullif(trim(p_obs), ''), 'Benefício concedido em ' || to_char(v_data, 'DD/MM/YYYY')), 300),
         prazo_em = null, prazo_motivo = null
   where id = p_caso;
end $$;
revoke all on function public.conceder_caso(uuid, date, text) from public, anon;
grant execute on function public.conceder_caso(uuid, date, text) to authenticated;
