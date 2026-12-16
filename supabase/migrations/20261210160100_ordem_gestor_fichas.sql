-- Ao criar uma empresa, o Gestor administrativo usa a ordem 3 em todas as funcionalidades.
-- O valor 99 das fichas excede o limite de 20 de departamento_niveis.
update public.funcionalidades_padrao
   set ordem = 3
 where tipo = 'administrativo' and nivel = 'Gestor' and ordem = 99
   and funcionalidade in ('fichas.pendencias', 'fichas.exigencias');
