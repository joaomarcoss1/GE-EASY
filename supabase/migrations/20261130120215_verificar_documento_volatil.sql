-- verificar_documento_cliente grava o limitador de consultas (_rate_limit); marcada STABLE, a API a executava em
-- transação somente leitura e ela falhava, fazendo todo CPF já cadastrado parecer "de outra carteira".
alter function public.verificar_documento_cliente(text) volatile;
