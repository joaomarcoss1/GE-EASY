alter table public.clientes add column if not exists ponto_referencia text check (char_length(ponto_referencia) <= 200);
comment on column public.clientes.ponto_referencia is 'Ponto de referência do endereço (ex.: zona rural, perto da escola).';
