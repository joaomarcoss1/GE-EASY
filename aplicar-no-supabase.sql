-- Nome da empresa: EASY Consultoria Jurídica (aparece no menu, nos PDFs, planilhas e relatórios)
update public.empresas set nome = 'EASY Consultoria Jurídica'
 where id = 'bdee63cf-d92f-4c1c-bc07-c48d30ffb7d6';

update public.configuracoes
   set valor = jsonb_set(valor, '{nome}', to_jsonb('EASY Consultoria Jurídica'::text))
 where chave = 'empresa' and valor->>'nome' ilike '%cons_rcio%';

select nome from public.empresas where id = 'bdee63cf-d92f-4c1c-bc07-c48d30ffb7d6';
