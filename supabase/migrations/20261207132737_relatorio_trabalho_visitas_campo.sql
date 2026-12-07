-- Relatório de trabalho: as visitas feitas pelo app de campo (chegada na parada de um cliente) entram na linha do cliente.
do $$
declare v_def text := pg_get_functiondef('public.relatorio_trabalho(uuid, date, date)'::regprocedure);
begin
  if position('Visita (rota)' in v_def) = 0 then
    v_def := replace(v_def, $a$select g.caso_id, g.cliente_id, g.gerado_por, g.created_at,$a$,
      $a$select ult.caso_id, rp.cliente_id, ck.consultor_id, ck.registrado_em,
           'Visita (rota)' || coalesce(': ' || replace(ck.resultado, '_', ' '), '') || coalesce(' - ' || nullif(left(ck.observacao, 200), ''), '')
      from public.checkins ck join public.rota_paradas rp on rp.id = ck.parada_id
      left join ult on ult.cliente_id = rp.cliente_id
     where ck.empresa_id = v_emp and ck.tipo = 'chegada' and rp.cliente_id is not null
       and ck.registrado_em >= v_ini and ck.registrado_em < v_fim and (p_usuario is null or ck.consultor_id = p_usuario)
    union all
    select g.caso_id, g.cliente_id, g.gerado_por, g.created_at,$a$);
    if position('Visita (rota)' in v_def) = 0 then raise exception 'relatorio_trabalho: trecho não encontrado'; end if;
    execute v_def;
  end if;
end $$;
