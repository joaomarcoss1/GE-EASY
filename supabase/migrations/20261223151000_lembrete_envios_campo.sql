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
