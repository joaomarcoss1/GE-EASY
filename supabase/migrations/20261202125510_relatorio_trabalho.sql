-- =====================================================================
-- Relatório de trabalho do funcionário (diário ou mensal), no formato da planilha que a equipe entrega à
-- administração: ITEM, NOME DO CLIENTE, CPF, SENHA INSS, SEMANA, CAUSA, PENDÊNCIAS, CORRETOR, RESOLUÇÃO,
-- AUTODECLARAÇÃO. Uma linha por cliente/processo em que a pessoa trabalhou no período; "PENDÊNCIAS" junta o que
-- ela fez (trocas de status, encaminhamentos, fichas, documentos anexados/marcados, exigências resolvidas no
-- resumo do dia, dossiês e anotações). A senha INSS não sai daqui: o servidor a acrescenta só para quem pode vê-la.
-- Cada um vê o próprio relatório; o de outra pessoa (ou de todos) exige metas.ver_equipe.
-- =====================================================================
create or replace function public.rotulo_status_caso(p text)
returns text language sql immutable set search_path = '' as $$
  select case p when 'em_analise' then 'Em análise' when 'pendencia' then 'Pendência' when 'exigencia' then 'Exigência'
    when 'habilitacao' then 'Para habilitação' when 'habilitado' then 'Habilitado' when 'deferido' then 'Deferido'
    when 'indeferido' then 'Indeferido' when 'aguardando_idade' then 'Aguardando idade' when 'ajuizar' then 'Para ajuizar'
    when 'judicializado' then 'Judicializado' when 'arquivo_morto' then 'Arquivo morto' when 'outros' then 'Outros'
    else coalesce(p, '—') end
$$;

create or replace function public.relatorio_trabalho(p_usuario uuid, p_de date, p_ate date)
returns table (
  usuario_id uuid, cliente_id uuid, caso_id uuid, cliente_nome text, cpf text, semana int, primeira date,
  causa text, pendencias text, corretor text, resolucao date, autodeclaracao date, status_atual text, acoes int
) language plpgsql stable security definer set search_path = '' as $$
declare
  v_emp uuid := public.empresa_atual();
  v_ini timestamptz := (p_de::timestamp at time zone 'America/Sao_Paulo');
  v_fim timestamptz := ((p_ate + 1)::timestamp at time zone 'America/Sao_Paulo');
begin
  if v_emp is null or not public.is_active_user() then
    raise exception 'Sem permissão.' using errcode = '42501';
  end if;
  if (p_usuario is null or p_usuario <> auth.uid()) and not public.tem_permissao('metas.ver_equipe') then
    raise exception 'Você só pode gerar o seu próprio relatório.' using errcode = '42501';
  end if;
  if p_de is null or p_ate is null or p_ate < p_de or p_ate - p_de > 92 then
    raise exception 'Período inválido (até 3 meses).' using errcode = '22023';
  end if;

  return query
  with
  -- caso mais recente do cliente (documentos e anotações são do cliente, não do processo)
  ult as (
    select distinct on (k.cliente_id) k.cliente_id, k.id caso_id
      from public.cliente_casos k where k.empresa_id = v_emp
     order by k.cliente_id, k.updated_at desc
  ),
  enc as (
    select e.caso_id, e.cliente_id, e.por u, e.em,
           'Encaminhou para ' || case e.para_setor when 'analise' then 'Análise' when 'pendencias' then 'Pendências'
             when 'exigencias' then 'Exigências' when 'comercial' then 'Comercial' when 'ajuizamento' then 'Ajuizamento' else 'Arquivo' end
           || ' (' || public.rotulo_status_caso(e.para_status) || ')' || coalesce(': ' || e.observacao, '') texto
      from public.caso_encaminhamentos e
     where e.empresa_id = v_emp and e.em >= v_ini and e.em < v_fim and (p_usuario is null or e.por = p_usuario)
  ),
  a as (
    -- trocas de status (menos as que vieram de um encaminhamento, que já está acima)
    select h.caso_id, k.cliente_id, h.usuario_id u, h.em,
           case when h.de is null then 'Abriu o processo (' || public.rotulo_status_caso(h.para) || ')'
                else 'Status: ' || public.rotulo_status_caso(h.de) || ' -> ' || public.rotulo_status_caso(h.para) end texto
      from public.cliente_casos_historico h join public.cliente_casos k on k.id = h.caso_id
     where h.empresa_id = v_emp and h.em >= v_ini and h.em < v_fim and h.usuario_id is not null
       and (p_usuario is null or h.usuario_id = p_usuario)
       and not exists (select 1 from enc where enc.caso_id = h.caso_id and enc.u = h.usuario_id
                        and abs(extract(epoch from enc.em - h.em)) < 10)
    union all select enc.caso_id, enc.cliente_id, enc.u, enc.em, enc.texto from enc
    -- fichas de pendência/exigência: anotações, abertura e encerramento
    union all
    select f.caso_id, f.cliente_id, i.criado_por, i.created_at,
           case i.secao when 'pendencia' then (case f.tipo when 'exigencia' then 'Exigência: ' else 'Pendência: ' end) else 'Retorno: ' end || i.texto
      from public.ficha_pendencia_itens i join public.fichas_pendencia f on f.id = i.ficha_id
     where i.empresa_id = v_emp and i.created_at >= v_ini and i.created_at < v_fim and (p_usuario is null or i.criado_por = p_usuario)
    union all
    select f.caso_id, f.cliente_id, f.responsavel_id, f.created_at,
           'Abriu a ficha de ' || case f.tipo when 'exigencia' then 'exigência' else 'pendência' end || ' nº ' || f.numero
      from public.fichas_pendencia f
     where f.empresa_id = v_emp and f.created_at >= v_ini and f.created_at < v_fim and (p_usuario is null or f.responsavel_id = p_usuario)
    union all
    select f.caso_id, f.cliente_id, f.encerrada_por, f.encerrada_em,
           'Encerrou a ficha nº ' || f.numero || coalesce(' -> ' || public.rotulo_status_caso(f.destino_status), '')
           || case when f.exigencia_cumprida then ' (exigência cumprida)' else '' end
      from public.fichas_pendencia f
     where f.empresa_id = v_emp and f.encerrada_em >= v_ini and f.encerrada_em < v_fim and (p_usuario is null or f.encerrada_por = p_usuario)
    -- documentos anexados e marcados como enviados
    union all
    select ult.caso_id, d.cliente_id, d.enviado_por, d.created_at,
           'Anexou: ' || coalesce((select t.nome from public.documento_tipos t where t.empresa_id = v_emp and t.categoria = d.categoria limit 1),
                                  initcap(replace(coalesce(d.categoria, 'documento'), '_', ' ')))
      from public.documentos d left join ult on ult.cliente_id = d.cliente_id
     where d.empresa_id = v_emp and d.cliente_id is not null and d.excluido_em is null
       and d.created_at >= v_ini and d.created_at < v_fim and (p_usuario is null or d.enviado_por = p_usuario)
    union all
    select ult.caso_id, d.cliente_id, d.marcado_enviado_por, d.marcado_enviado_em,
           'Marcou como enviado: ' || coalesce((select t.nome from public.documento_tipos t where t.empresa_id = v_emp and t.categoria = d.categoria limit 1),
                                  initcap(replace(coalesce(d.categoria, 'documento'), '_', ' ')))
      from public.documentos d left join ult on ult.cliente_id = d.cliente_id
     where d.empresa_id = v_emp and d.cliente_id is not null and d.excluido_em is null and d.marcado_enviado
       and d.marcado_enviado_em >= v_ini and d.marcado_enviado_em < v_fim and (p_usuario is null or d.marcado_enviado_por = p_usuario)
    -- exigências resolvidas informadas no resumo do dia
    union all
    select ult.caso_id, (x->>'cliente_id')::uuid, r.usuario_id, (r.data::timestamp + interval '12 hours') at time zone 'America/Sao_Paulo',
           'Exigência resolvida: ' || coalesce(x->>'documento', '') || coalesce(' - ' || nullif(x->>'obs', ''), '')
      from public.resumos_diarios r cross join lateral jsonb_array_elements(coalesce(r.exigencias_detalhe, '[]'::jsonb)) x
      left join ult on ult.cliente_id = case when coalesce(x->>'cliente_id', '') ~ '^[0-9a-f-]{36}$' then (x->>'cliente_id')::uuid end
     where r.empresa_id = v_emp and r.data between p_de and p_ate and (p_usuario is null or r.usuario_id = p_usuario)
       and coalesce(x->>'cliente_id', '') ~ '^[0-9a-f-]{36}$'
    -- dossiês gerados
    union all
    select g.caso_id, g.cliente_id, g.gerado_por, g.created_at,
           'Gerou o dossiê (' || case g.destino when 'justica' then 'Justiça' else 'INSS' end || ')'
      from public.dossies g
     where g.empresa_id = v_emp and g.created_at >= v_ini and g.created_at < v_fim and (p_usuario is null or g.gerado_por = p_usuario)
    -- anotações e contatos registrados no histórico do cliente (sem repetir as que vieram do resumo do dia)
    union all
    select ult.caso_id, n.cliente_id, n.autor_id, n.created_at,
           case n.tipo::text when 'nota' then 'Anotação' when 'ligacao' then 'Ligação' when 'whatsapp' then 'WhatsApp'
             when 'email' then 'E-mail' when 'visita' then 'Visita' else initcap(n.tipo::text) end || ': ' || left(n.descricao, 240)
      from public.interacoes n left join ult on ult.cliente_id = n.cliente_id
     where n.empresa_id = v_emp and n.created_at >= v_ini and n.created_at < v_fim and n.autor_id is not null
       and (p_usuario is null or n.autor_id = p_usuario)
       and n.tipo::text <> 'sistema' and n.descricao not like '%(resumo do dia)%'
  ),
  g as (
    select a.u, a.cliente_id, a.caso_id, min(a.em) ini, max(a.em) fim, count(*)::int n
      from a where a.u is not null and a.cliente_id is not null
     group by a.u, a.cliente_id, a.caso_id
  )
  select g.u, g.cliente_id, g.caso_id, c.nome, c.documento,
         ((extract(day from g.ini at time zone 'America/Sao_Paulo')::int - 1) / 7 + 1),
         (g.ini at time zone 'America/Sao_Paulo')::date,
         coalesce(k.tipo, ''),
         -- na ordem em que aconteceu
         (select string_agg(s.t, E'\n' order by s.m) from (select a2.texto t, min(a2.em) m from a a2
            where a2.u = g.u and a2.cliente_id = g.cliente_id and a2.caso_id is not distinct from g.caso_id group by a2.texto) s),
         coalesce(ass.nome, k.corretor_principal, k.corretor, ''),
         (g.fim at time zone 'America/Sao_Paulo')::date,
         (select max(coalesce(d.marcado_enviado_em, d.created_at) at time zone 'America/Sao_Paulo')::date from public.documentos d
           where d.cliente_id = g.cliente_id and d.excluido_em is null and d.categoria = 'autodeclaracao_rural'),
         public.rotulo_status_caso(k.status),
         g.n
    from g
    join public.clientes c on c.id = g.cliente_id and c.empresa_id = v_emp
    left join public.cliente_casos k on k.id = g.caso_id
    left join public.assessores ass on ass.id = coalesce(k.assessor_id, c.assessor_id)
   order by g.u, g.ini, c.nome;
end $$;
revoke execute on function public.relatorio_trabalho(uuid, date, date) from public, anon;
grant execute on function public.relatorio_trabalho(uuid, date, date) to authenticated;
