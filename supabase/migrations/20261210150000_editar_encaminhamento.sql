-- Texto do encaminhamento editável por quem escreveu (no histórico e no processo, quando é o último envio).
alter table public.caso_encaminhamentos
  add column if not exists editado_em timestamptz;

create or replace function public.editar_encaminhamento(p_encaminhamento uuid, p_caso uuid, p_obs text)
returns void language plpgsql security definer set search_path = '' as $$
declare v record; v_ultimo uuid; v_obs text := left(nullif(trim(coalesce(p_obs, '')), ''), 1000);
begin
  if not public.is_active_user() then raise exception 'Sem permissão.' using errcode = '42501'; end if;
  if v_obs is null then raise exception 'Escreva o que precisa ser feito.' using errcode = '22023'; end if;
  if p_encaminhamento is not null then
    select e.id, e.caso_id, e.por into v from public.caso_encaminhamentos e
     where e.id = p_encaminhamento and e.empresa_id = public.empresa_atual();
  else
    select e.id, e.caso_id, e.por into v from public.caso_encaminhamentos e
     where e.caso_id = p_caso and e.empresa_id = public.empresa_atual() order by e.em desc limit 1;
  end if;
  if not found then raise exception 'Encaminhamento não encontrado.' using errcode = '42501'; end if;
  if v.por is distinct from auth.uid() then
    raise exception 'Só quem escreveu o encaminhamento pode editar o texto.' using errcode = '42501';
  end if;
  update public.caso_encaminhamentos set observacao = v_obs, editado_em = now() where id = v.id;
  select e.id into v_ultimo from public.caso_encaminhamentos e where e.caso_id = v.caso_id order by e.em desc limit 1;
  if v_ultimo = v.id then
    update public.cliente_casos set encaminhamento_obs = v_obs where id = v.caso_id;
  end if;
end $$;
revoke all on function public.editar_encaminhamento(uuid, uuid, text) from public, anon;
grant execute on function public.editar_encaminhamento(uuid, uuid, text) to authenticated;
