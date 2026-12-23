-- =====================================================================
-- RODE TUDO DE UMA VEZ no Supabase › SQL Editor › New query › Run
-- Não apaga dados de processos, clientes ou funcionários.
-- =====================================================================

-- 1) Nome da empresa: EASY Consultoria Jurídica (menu, PDFs, planilhas e relatórios)
update public.empresas set nome = 'EASY Consultoria Jurídica'
 where id = 'bdee63cf-d92f-4c1c-bc07-c48d30ffb7d6';

update public.configuracoes
   set valor = jsonb_set(valor, '{nome}', to_jsonb('EASY Consultoria Jurídica'::text))
 where chave = 'empresa' and valor->>'nome' ilike '%cons_rcio%';

-- 2) App de campo: checklist do veículo completo
-- Checklist do veículo completo (app de campo):
-- fotos guiadas (frente, traseira, laterais, avarias), itens conferidos, observação, avaria/dano também na saída
-- (dano que o carro já tinha), GPS e hora do aparelho, e conferência do km com a última chegada do mesmo veículo.
-- Nada é apagado: só colunas novas, uma restrição afrouxada e funções substituídas.

alter table public.rota_checklists
  add column if not exists fotos jsonb not null default '[]'::jsonb,
  add column if not exists itens jsonb not null default '{}'::jsonb,
  add column if not exists observacao text,
  add column if not exists lat double precision,
  add column if not exists lng double precision,
  add column if not exists precisao_m double precision,
  add column if not exists dispositivo_em timestamptz,
  add column if not exists km_anterior integer,
  add column if not exists km_anterior_rota uuid references public.rotas(id) on delete set null;

do $$
declare c record;
begin
  -- avaria passa a valer também na saída (antes: só na chegada)
  for c in select conname from pg_constraint
            where conrelid = 'public.rota_checklists'::regclass and contype = 'c'
              and pg_get_constraintdef(oid) ilike '%momento%chegada%avaria%' loop
    execute format('alter table public.rota_checklists drop constraint %I', c.conname);
  end loop;
end $$;

alter table public.rota_checklists
  add constraint rota_checklists_fotos_ck check (jsonb_typeof(fotos) = 'array' and jsonb_array_length(fotos) <= 12),
  add constraint rota_checklists_itens_ck check (jsonb_typeof(itens) = 'object'),
  add constraint rota_checklists_obs_ck check (char_length(observacao) <= 2000),
  add constraint rota_checklists_lat_ck check (lat is null or lat between -90 and 90),
  add constraint rota_checklists_lng_ck check (lng is null or lng between -180 and 180);

create index if not exists rota_checklists_km_anterior_rota_idx on public.rota_checklists (km_anterior_rota);

/**
 * Validação do checklist:
 * - saída antes de iniciar, chegada com a rota em andamento e km de chegada >= km de saída (como antes);
 * - hora do aparelho não pode estar no futuro;
 * - na saída, guarda o km da última chegada do mesmo veículo (outra rota) para conferência — não bloqueia,
 *   aparece em Inconsistências quando difere (uso sem rota registrada ou km digitado errado).
 */
create or replace function public.rota_checklist_validar()
returns trigger language plpgsql security definer set search_path = '' as $$
declare r public.rotas; v_saida int; v_ant record;
begin
  select * into r from public.rotas where id = new.rota_id;
  if not found then raise exception 'Rota não encontrada.' using errcode = '42501'; end if;
  if new.momento = 'saida' and r.status <> 'planejada' then raise exception 'O checklist de saída é feito antes de iniciar a rota.'; end if;
  if new.momento = 'chegada' then
    if r.status <> 'em_andamento' then raise exception 'O checklist de chegada é feito com a rota em andamento, antes de finalizar.'; end if;
    select km into v_saida from public.rota_checklists where rota_id = new.rota_id and momento = 'saida';
    if v_saida is not null and new.km < v_saida then raise exception 'A quilometragem de chegada (%) é menor que a de saída (%).', new.km, v_saida; end if;
  end if;
  if new.dispositivo_em is not null and new.dispositivo_em > now() + interval '10 minutes' then
    raise exception 'A hora do aparelho está adiantada. Acerte a data e a hora do celular.';
  end if;
  if new.momento = 'saida' and r.veiculo_id is not null then
    select k.km, k.rota_id into v_ant
      from public.rota_checklists k join public.rotas o on o.id = k.rota_id
     where o.veiculo_id = r.veiculo_id and o.id <> r.id and k.momento = 'chegada' and o.empresa_id = r.empresa_id
     order by coalesce(k.dispositivo_em, k.registrado_em) desc
     limit 1;
    if found then
      new.km_anterior := v_ant.km;
      new.km_anterior_rota := v_ant.rota_id;
    end if;
  end if;
  return new;
end $$;
revoke execute on function public.rota_checklist_validar() from public, anon, authenticated;

-- Inconsistências de rota: checklist faltando (como antes) + km de saída diferente da última chegada do veículo
create or replace function public.inconsistencias_rotas()
returns table (rota_id uuid, nome text, data date, detalhe text)
language sql stable security invoker set search_path = '' as $$
  select r.id, r.nome, r.data,
         'Rota ' || r.status || ' sem checklist de ' || concat_ws(' e ',
           case when not exists (select 1 from public.rota_checklists k where k.rota_id = r.id and k.momento = 'saida') then 'saída' end,
           case when not exists (select 1 from public.rota_checklists k where k.rota_id = r.id and k.momento = 'chegada') then 'chegada' end)
    from public.rotas r
   where r.status in ('concluida', 'aprovada') and r.exige_checklist and r.veiculo_id is not null
     and ((select count(*) from public.rota_checklists k where k.rota_id = r.id) < 2)
  union all
  select r.id, r.nome, r.data,
         case when k.km < k.km_anterior
              then 'Km de saída (' || k.km || ') menor que a chegada da rota anterior do mesmo veículo (' || k.km_anterior || ')'
              else 'Veículo rodou ' || (k.km - k.km_anterior) || ' km entre a rota anterior e esta saída (uso sem rota registrada?)'
         end
    from public.rota_checklists k join public.rotas r on r.id = k.rota_id
   where k.momento = 'saida' and k.km_anterior is not null and abs(k.km - k.km_anterior) > 5
$$;
grant execute on function public.inconsistencias_rotas() to authenticated;

-- 3) App de campo: lembrete de envios pendentes (10h, 14h e 18h)
-- Lembrete de envios pendentes do app de campo (no iPhone o envio só acontece com o app aberto):
-- aparelho com registros não enviados e sem sincronizar há mais de 4 horas recebe aviso (notificação + push),
-- no máximo um por aparelho a cada dia. A gestão vê o mesmo número em dispositivos.fila_pendente.
create or replace function public.lembrar_envios_campo()
returns integer language plpgsql security definer set search_path = '' as $$
declare n int; v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  insert into public.notificacoes (empresa_id, user_id, titulo, mensagem, link, chave)
  select d.empresa_id, d.user_id, 'Registros do app de campo sem enviar',
         d.fila_pendente || ' registro(s) feitos no app ainda não chegaram ao sistema. Abra o app com internet até o contador zerar.',
         '/campo?tela=fila', 'campo-pendente:' || d.id || ':' || v_hoje
    from public.dispositivos d
    join public.profiles p on p.id = d.user_id and p.active
   where d.revogado_em is null and d.fila_pendente > 0 and d.ultimo_sync_em < now() - interval '4 hours'
  on conflict (user_id, chave) where chave is not null do nothing;
  get diagnostics n = row_count;
  return n;
end $$;
revoke execute on function public.lembrar_envios_campo() from public, anon, authenticated;

do $$
begin
  perform cron.unschedule('geeasy-lembrete-envios-campo');
exception when others then null;
end $$;
-- 10h, 14h e 18h (horário de Brasília = UTC-3)
select cron.schedule('geeasy-lembrete-envios-campo', '0 13,17,21 * * *', 'select public.lembrar_envios_campo()');

-- 4) Conferência: deve mostrar o nome novo e as 4 colunas novas (dispositivo_em, fotos, itens, km_anterior)
select (select nome from public.empresas where id = 'bdee63cf-d92f-4c1c-bc07-c48d30ffb7d6') as empresa,
       (select string_agg(column_name, ', ' order by column_name) from information_schema.columns
         where table_schema = 'public' and table_name = 'rota_checklists'
           and column_name in ('fotos', 'itens', 'dispositivo_em', 'km_anterior')) as colunas_novas;
