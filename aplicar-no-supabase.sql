-- Resumo da base de processos com o filtro por mês de entrada (recebido_em, 'AAAA-MM')
drop function if exists public.cliente_casos_resumo(text, text, text, boolean, text, int, text, text, boolean, text, text);

create or replace function public.cliente_casos_resumo(
  p_status text default null, p_tipo text default null, p_corretor text default null, p_principal boolean default false,
  p_cidade text default null, p_ano int default null, p_pendencia text default null, p_busca text default null,
  p_habilitado boolean default null, p_exigencia text default null, p_assinaturas text default null, p_mes text default null)
returns jsonb language sql stable security invoker set search_path = '' as $$
  with f as (
    select c.* from public.cliente_casos c
    join public.clientes cl on cl.id = c.cliente_id and cl.excluido_em is null
    where (p_status is null or c.status = p_status)
      and (p_tipo is null or c.tipo = p_tipo)
      and (p_corretor is null or (case when p_principal then c.corretor_principal = upper(p_corretor) else upper(p_corretor) = any (c.corretores) end))
      and (p_cidade is null or c.cidade_chave = public.sem_acento(p_cidade))
      and (p_ano is null or c.ano = p_ano)
      and (p_pendencia is null or c.pendencia = p_pendencia)
      and (p_habilitado is null or (c.habilitado_em is not null) = p_habilitado)
      and (p_exigencia is null or (p_exigencia = 'nenhuma' and c.exigencia_estado is null) or c.exigencia_estado = p_exigencia)
      and (p_assinaturas is null or c.assinaturas = p_assinaturas)
      and (p_mes is null or (c.recebido_em >= to_date(p_mes || '-01', 'YYYY-MM-DD') and c.recebido_em < (to_date(p_mes || '-01', 'YYYY-MM-DD') + interval '1 month')::date))
      and (p_busca is null
           or (length(regexp_replace(p_busca, '\D', '', 'g')) >= 3 and cl.documento like '%' || regexp_replace(p_busca, '\D', '', 'g') || '%')
           or not exists (select 1 from regexp_split_to_table(public.sem_acento(p_busca), '\s+') w where w <> '' and cl.nome_busca not like '%' || w || '%'))
  )
  select jsonb_build_object(
    'total', (select count(*) from f),
    'clientes', (select count(distinct cliente_id) from f),
    'por_status', coalesce((select jsonb_object_agg(status, n) from (select status, count(*) n from f group by 1) s), '{}'),
    'indicadores', jsonb_build_object(
      'habilitados', (select count(*) from f where habilitado_em is not null),
      'exigencia_aberta', (select count(*) from f where exigencia_estado = 'aberta'),
      'exigencia_cumprida', (select count(*) from f where exigencia_estado = 'cumprida'),
      'sem_assinatura', (select count(*) from f where assinaturas = 'faltando'),
      'pericia_agendada', (select count(*) from f where pericia_em is not null or avaliacao_em is not null),
      'arquivo_morto', (select count(*) from f where status = 'arquivo_morto')),
    'por_tipo', coalesce((select jsonb_agg(jsonb_build_object('chave', tipo, 'total', n, 'status', st) order by n desc) from (
        select tipo, sum(k)::int n, jsonb_object_agg(status, k) st from (
          select tipo, status, count(*) k from f group by 1, 2) x
        group by tipo) s), '[]'),
    'por_corretor', coalesce((select jsonb_agg(jsonb_build_object('chave', cor, 'total', n, 'principal', coalesce(pr.np, 0), 'status', st) order by n desc) from (
        select cor, sum(k)::int n, jsonb_object_agg(status, k) st from (
          select cor, status, count(*) k from f, unnest(case when cardinality(f.corretores) = 0 then array['(SEM CONSULTOR)'] else f.corretores end) cor group by 1, 2) x
        group by cor) s
        left join (select corretor_principal cp, count(*) np from f group by 1) pr on pr.cp = s.cor), '[]'),
    'por_cidade', coalesce((select jsonb_agg(jsonb_build_object('chave', rot, 'total', n, 'status', st) order by n desc) from (
        select max(rot) rot, sum(k)::int n, jsonb_object_agg(status, k) st from (
          select coalesce(cidade_chave, '') ch, coalesce(max(cidade), '(sem cidade)') rot, status, count(*) k from f group by 1, 3) x
        group by ch) s), '[]'),
    'por_ano', coalesce((select jsonb_object_agg(coalesce(ano::text, '—'), n) from (select ano, count(*) n from f group by 1) s), '{}'),
    'por_pendencia', coalesce((select jsonb_object_agg(pendencia, n) from (select pendencia, count(*) n from f where pendencia is not null group by 1) s), '{}'),
    'sem_assinatura', (select count(*) from f where assinaturas = 'faltando')
  )
$$;
revoke execute on function public.cliente_casos_resumo(text, text, text, boolean, text, int, text, text, boolean, text, text, text) from public, anon;
grant execute on function public.cliente_casos_resumo(text, text, text, boolean, text, int, text, text, boolean, text, text, text) to authenticated;

-- Libera "Exportar a base de clientes" para Aline, Vitória, Vânia e Tati (empresa EASY)
insert into public.usuario_permissoes_extra (empresa_id, user_id, funcionalidade, tipo, motivo, concedido_por)
select 'bdee63cf-d92f-4c1c-bc07-c48d30ffb7d6', p.id, 'clientes.exportar', 'concessao',
       'Baixar planilha e PDF de Processos dos clientes', 'de9bb02a-d8ea-4e0c-9f5d-8eafebfada24'
from public.profiles p where p.usuario in ('aline', 'vitoria', 'vania', 'tati')
on conflict (empresa_id, user_id, funcionalidade) do update set tipo = 'concessao', motivo = excluded.motivo;

select p.usuario, x.funcionalidade, x.tipo from public.usuario_permissoes_extra x join public.profiles p on p.id = x.user_id
where x.funcionalidade = 'clientes.exportar';
