-- =====================================================================
-- Encaminhar processo entre setores: cada processo está num setor (Análise, Pendências, Exigências, Comercial,
-- Arquivo) com um status, pode ir para uma pessoa e leva uma observação do que fazer. Cada envio fica em
-- caso_encaminhamentos e avisa quem recebe. Quem recebe passa a enxergar o cliente (can_access_cliente).
-- =====================================================================
alter table public.cliente_casos
  add column if not exists setor text check (setor in ('analise', 'pendencias', 'exigencias', 'comercial', 'arquivo')),
  add column if not exists encaminhado_para uuid references public.profiles(id) on delete set null,
  add column if not exists encaminhado_por uuid references public.profiles(id) on delete set null,
  add column if not exists encaminhado_em timestamptz,
  add column if not exists encaminhamento_obs text check (char_length(encaminhamento_obs) <= 1000);
create index if not exists cliente_casos_encaminhado_para_idx on public.cliente_casos (encaminhado_para) where encaminhado_para is not null;

create or replace function public.setor_do_status(p_status text)
returns text language sql immutable set search_path = '' as $$
  select case p_status when 'em_analise' then 'analise' when 'pendencia' then 'pendencias' when 'exigencia' then 'exigencias'
                       when 'arquivo_morto' then 'arquivo' else 'comercial' end
$$;

-- setor inicial pelo status, sem disparar os gatilhos (não mexe em updated_at, histórico nem auditoria)
alter table public.cliente_casos disable trigger user;
update public.cliente_casos set setor = public.setor_do_status(status) where setor is null;
alter table public.cliente_casos enable trigger user;

-- o destinatário precisa ser da mesma empresa
drop trigger if exists zz_empresa_vinculos on public.cliente_casos;
create trigger zz_empresa_vinculos before insert or update on public.cliente_casos
  for each row execute function public.empresa_vinculos('cliente_id:clientes', 'assessor_id:assessores', 'encaminhado_para:@');

-- Antes de gravar: quem encaminhou; e, numa troca de status sem encaminhamento, o setor acompanha o status
create or replace function public.cliente_caso_setor()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.setor := coalesce(new.setor, public.setor_do_status(new.status));
    return new;
  end if;
  if new.encaminhado_em is distinct from old.encaminhado_em then
    new.encaminhado_por := auth.uid();
  elsif new.status is distinct from old.status then
    new.setor := public.setor_do_status(new.status);
    new.encaminhado_para := null;
  end if;
  return new;
end $$;
revoke execute on function public.cliente_caso_setor() from public, anon, authenticated;
drop trigger if exists trg_cliente_caso_setor on public.cliente_casos;
create trigger trg_cliente_caso_setor before insert or update on public.cliente_casos
  for each row execute function public.cliente_caso_setor();

-- Histórico dos encaminhamentos
create table if not exists public.caso_encaminhamentos (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null default public.empresa_atual() references public.empresas(id) on delete cascade,
  caso_id uuid not null references public.cliente_casos(id) on delete cascade,
  cliente_id uuid not null references public.clientes(id) on delete cascade,
  de_setor text, para_setor text not null,
  de_status text, para_status text not null,
  destinatario_id uuid references public.profiles(id) on delete set null,
  observacao text check (char_length(observacao) <= 1000),
  por uuid references public.profiles(id) on delete set null,
  em timestamptz not null default now()
);
create index if not exists caso_encaminhamentos_caso_idx on public.caso_encaminhamentos (caso_id, em desc);
create index if not exists caso_encaminhamentos_dest_idx on public.caso_encaminhamentos (destinatario_id, em desc);
alter table public.caso_encaminhamentos enable row level security;
drop policy if exists caso_enc_empresa on public.caso_encaminhamentos;
create policy caso_enc_empresa on public.caso_encaminhamentos as restrictive for all to authenticated
  using (empresa_id = (select public.empresa_atual())) with check (empresa_id = (select public.empresa_atual()));
drop policy if exists caso_enc_select on public.caso_encaminhamentos;
create policy caso_enc_select on public.caso_encaminhamentos for select to authenticated
  using ((select public.tem_permissao('clientes.ver_todos')) or destinatario_id = (select auth.uid()) or por = (select auth.uid())
         or public.can_access_cliente(cliente_id));
-- sem insert/update/delete pelo usuário: só o gatilho grava

-- Depois de gravar: registra o encaminhamento e avisa quem recebe
create or replace function public.cliente_caso_encaminhado()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_dest uuid[]; v_cliente text; v_nome_setor text; u uuid; v_quem uuid := auth.uid();
begin
  if new.encaminhado_em is not distinct from old.encaminhado_em or new.encaminhado_em is null then return null; end if;
  insert into public.caso_encaminhamentos (empresa_id, caso_id, cliente_id, de_setor, para_setor, de_status, para_status, destinatario_id, observacao, por, em)
  values (new.empresa_id, new.id, new.cliente_id, old.setor, coalesce(new.setor, public.setor_do_status(new.status)), old.status, new.status,
          new.encaminhado_para, new.encaminhamento_obs, v_quem, new.encaminhado_em);

  v_nome_setor := case new.setor when 'analise' then 'Análise' when 'pendencias' then 'Pendências' when 'exigencias' then 'Exigências'
                                 when 'comercial' then 'Comercial' else 'Arquivo' end;
  if new.encaminhado_para is not null then
    v_dest := array[new.encaminhado_para];
  elsif new.setor in ('analise', 'pendencias', 'exigencias') then
    v_dest := array(select dm.user_id from public.departamento_membros dm join public.departamentos d on d.id = dm.departamento_id
                     where d.empresa_id = new.empresa_id and d.nome = v_nome_setor and dm.ativo);
  elsif new.setor = 'comercial' then
    v_dest := public.habilitadores(new.empresa_id)
              || array(select a.user_id from public.assessores a join public.clientes c on c.assessor_id = a.id
                        where c.id = new.cliente_id and a.user_id is not null);
  end if;
  select nome into v_cliente from public.clientes where id = new.cliente_id;
  foreach u in array coalesce(v_dest, '{}'::uuid[]) loop
    continue when u is null or u = v_quem;
    continue when not exists (select 1 from public.empresa_membros m where m.user_id = u and m.empresa_id = new.empresa_id and m.ativo);
    insert into public.notificacoes (user_id, empresa_id, titulo, mensagem, link, chave)
    values (u, new.empresa_id, 'Processo encaminhado para ' || case when new.encaminhado_para is not null then 'você' else v_nome_setor end,
            coalesce(v_cliente, 'Cliente') || ' — ' || new.tipo || coalesce(': ' || left(new.encaminhamento_obs, 140), ''),
            '/administrativo/encaminhados',
            'caso_enc:' || new.id || ':' || extract(epoch from new.encaminhado_em)::bigint)
    on conflict (user_id, chave) where chave is not null do nothing;
  end loop;
  return null;
end $$;
revoke execute on function public.cliente_caso_encaminhado() from public, anon, authenticated;
drop trigger if exists trg_cliente_caso_encaminhado on public.cliente_casos;
create trigger trg_cliente_caso_encaminhado after update on public.cliente_casos
  for each row execute function public.cliente_caso_encaminhado();

-- O aviso antigo por troca de status não repete o aviso quando a troca veio de um encaminhamento
do $$
declare v_def text := pg_get_functiondef('public.cliente_caso_avisar_setor'::regproc);
begin
  v_def := replace(v_def, 'if v_quem is null or new.status is not distinct from old.status',
                          'if v_quem is null or new.status is not distinct from old.status or new.encaminhado_em is distinct from old.encaminhado_em');
  if position('new.encaminhado_em is distinct from old.encaminhado_em' in v_def) = 0 then
    raise exception 'cliente_caso_avisar_setor: trecho não encontrado';
  end if;
  execute v_def;
end $$;

-- Quem recebe um processo enxerga o cliente dele
do $$
declare v_def text := pg_get_functiondef('public.can_access_cliente'::regproc);
begin
  v_def := replace(v_def,
    'or exists (select 1 from public.fichas_pendencia f',
    'or exists (select 1 from public.cliente_casos k0 where k0.cliente_id = c.id and k0.encaminhado_para = auth.uid())
            or exists (select 1 from public.fichas_pendencia f');
  if position('k0.encaminhado_para = auth.uid()' in v_def) = 0 then
    raise exception 'can_access_cliente: trecho não encontrado';
  end if;
  execute v_def;
end $$;
