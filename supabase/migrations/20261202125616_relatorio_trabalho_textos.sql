-- Textos do relatório de trabalho: "Abriu o processo", tipos de anotação em português e sem os avisos automáticos.
-- (idempotente: num banco novo a migração anterior já cria a versão final e aqui nada muda)
do $$
declare v_def text := pg_get_functiondef('public.relatorio_trabalho(uuid, date, date)'::regprocedure);
begin
  v_def := replace(v_def, $a$'Status: ' || public.rotulo_status_caso(h.de) || ' -> ' || public.rotulo_status_caso(h.para) texto$a$,
    $a$case when h.de is null then 'Abriu o processo (' || public.rotulo_status_caso(h.para) || ')'
                else 'Status: ' || public.rotulo_status_caso(h.de) || ' -> ' || public.rotulo_status_caso(h.para) end texto$a$);
  v_def := replace(v_def, $a$initcap(replace(n.tipo::text, '_', ' ')) || ': ' || left(n.descricao, 240)$a$,
    $a$case n.tipo::text when 'nota' then 'Anotação' when 'ligacao' then 'Ligação' when 'whatsapp' then 'WhatsApp'
             when 'email' then 'E-mail' when 'visita' then 'Visita' else initcap(n.tipo::text) end || ': ' || left(n.descricao, 240)$a$);
  if position($a$n.tipo::text <> 'sistema'$a$ in v_def) = 0 then
    v_def := replace(v_def, $a$and n.descricao not like '%(resumo do dia)%'$a$, $a$and n.tipo::text <> 'sistema' and n.descricao not like '%(resumo do dia)%'$a$);
  end if;
  execute v_def;
end $$;
