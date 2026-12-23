# GE EASY — Gestão Especializada EASY

**ERP multiempresa (SaaS)** de gestão, análise e controle: áreas Consultor, Administrativo, Jurídico, RH e
Financeiro, com auditoria completa. O jurídico (processos, prazos, audiências, intimações) é um departamento
entre outros. Decisões e entrega das fases 1–3: `docs/ERP-MULTIEMPRESA.md` e `docs/adr/`.

## Multiempresa (leia antes de mexer em dados)
- Toda tabela de negócio tem `empresa_id` + política RLS **restritiva** `empresa_id = (select empresa_atual())`.
  Tabela nova de negócio: adicione `empresa_id ... default public.empresa_atual()`, a política restritiva e o
  gatilho `zz_empresa_vinculos` (ver `20261022200748_multiempresa.sql`).
- A empresa ativa vai no cabeçalho `x-empresa-id` (cookie `ge_empresa`, `src/lib/tenant.ts`); o banco confere o vínculo.
- **Service role ignora o isolamento**: sempre filtre/grave `empresa_id` da sessão (`session.empresa.id`).
- Papel/ativo são por vínculo (`empresa_membros`); `profiles.role` é legado. Listas de usuários: visão `membros`.
- Políticas novas: funções sem dependência da linha dentro de `(select ...)` (ADR-0003).
- DELETE em clientes/processos/documentos/oportunidades é lógico (lixeira); use `excluirRegistro()`.
- Testes do banco: `wsl -d Ubuntu -u postgres -- bash /mnt/c/Users/joaom/Projetos/GE-EASY/scripts/db-test.sh`.

## Comercial, assessores e processos (reestruturação 2026-11)
- A área `consultor` (enum) aparece como **Comercial**; pessoas que trazem clientes são **assessores** (tabela `assessores`,
  CPF, contato, comprovante em `empresas/<id>/assessores/<id>/`, `acordo_comercial`). Gerir: `consultores.manage`.
  Assessor da empresa "Administrativo G7" (categoria `administrativo`) recebe clientes de assessor que saiu ou não pode atender.
- Cadastro enxuto do cliente: `/comercial/clientes/novo` → `cadastrarClienteComercial` (`actions/comercial.ts`): senha gov (campo `password` do `ResourceForm` com botão "Ver" por 5 s)
  cifrada em `clientes.senha_gov_enc` (nunca enviar ao navegador; ver com `verSenhaGov`, auditado), anexos só PDF/JPEG,
  e abre o processo em `cliente_casos` com status `em_analise`. Endereço completo (CEP, rua, número, complemento, bairro, cidade, UF,
  `ponto_referencia`); anexos do cadastro vão do navegador direto ao Storage (até 20 MB cada, `registerDocumento`), o servidor só
  recebe `vai_documentos`/`vai_contrato`; campo `cep` do `ResourceForm` preenche rua/bairro/cidade/UF pelo ViaCEP (só campos vazios).
- Status de `cliente_casos` (`CASO_STATUS`): em_analise, pendencia, exigencia, habilitado, deferido, indeferido,
  aguardando_idade, judicializado, arquivo_morto, outros. Definidos pela equipe (`alterarStatusCaso`).
  `pendencia`/`exigencia`/`em_analise` só com `processos.status_restritos` (política RLS restritiva).
- Funcionalidades da área `financeiro` só valem para o administrador master (`permissoes_de`).
- Exigência: ao entrar em `exigencia` o banco grava prazo = hoje + 7 (corridos); `prorrogarExigencia` liga
  `exigencia_prorrogada` (+7, uma vez; o gatilho ignora outras mudanças de prazo). Alertas: `alertas_exigencias()` (8h).
- `cliente_casos_historico` (gatilho) guarda cada troca de status; meta `analises` = processos que saíram de `em_analise`
  no mês, por quem mudou (`components/metas/carregar.ts`).
- Resumo diário dos assessores: `resumo_assessores_dia(data)` (só números; gestão vê todos, assessor vê o dele via
  `assessores.user_id`), tela `/comercial/resumo-diario` e notificação `resumo_diario_assessores()` (20h30).
- Painel (`/dashboard`): `components/dashboard/painel-escritorio.tsx` (processos, prazos, metas, reuniões e tarefas).
- Especificação de metas/painel/rotas: `docs/especificacao-metas-rotas-2026-11.md`. Master entra em `/dashboard`
  (`painel-diretoria.tsx`); demais em `painel-escritorio.tsx`.
- `cliente_casos.assessor_id` (gatilho: assessor do cliente → `assessores.apelidos` × corretor da planilha) é a base de
  metas e relatórios. Habilitar exige `protocolo_inss` e `situacao_atual` (ação + gatilho); `habilitado_em` e `habilitado_por`
  (quem habilitou) automáticos; a gestão (`metas.ver_equipe`) corrige ambos em "Editar processo" (`casoFields(pessoas)`). Relatório da
  equipe, relatório de trabalho e resumo do dia contam a habilitação por `habilitado_por` + `habilitado_em`.
- Metas: `metas_processos` (recorrentes; alvo empresa/assessor/categoria/usuario) + `metas_processos_painel(ref)`; tela
  `/metas/processos` (`metas.manage` edita). Indicadores por pessoa (`pendencias_resolvidas`, `exigencias_cumpridas`, …) contam
  pelo histórico de status de quem mudou. Setores do Administrativo: Pendências, Exigências, Análise.
- Ficha de pendências (folha de acompanhamento): `fichas_pendencia` (uma aberta por processo; nº sequencial; encerrada =
  imutável, com destino, assinatura e `encaminhado_para`) + `ficha_pendencia_itens` (seções `pendencia`/`retorno`, sempre
  com data; só a marcação `resolvida` muda). Telas `/administrativo/pendencias` (fila, "enviados para mim", encerradas),
  `/administrativo/pendencias/[id]` e `/imprimir`; ações em `actions/fichas-pendencia.ts` (`encerrarFicha` muda o status
  com a sessão de quem encerra e chama `notificar_ficha_encaminhada`). Acesso: `processos.status_restritos`.
  `fichas_pendencia.tipo` = `pendencia` (Vânia, `/administrativo/pendencias`) ou `exigencia` (Vitória,
  `/administrativo/exigencias`, prazo do INSS e "exigência cumprida" → `exigencia_situacao`). Ambas encaminham para
  análise (setor Análise) ou habilitação (`configuracoes.fluxo_processos.habilitacao`; status `habilitacao`).
  Quem recebe (`encaminhado_para`) lê a ficha, o processo e o cliente (`can_access_cliente` + `clientes_select_encaminhado`)
  e trabalha em `/administrativo/encaminhados`.
  Quem abre/anota/encerra: funcionalidades `fichas.pendencias` e `fichas.exigencias` (RLS por tipo; liberar/bloquear em
  `/acessos` › Por usuário).
- Fila de habilitação: `habilitadores(empresa)`/`eh_habilitador()` (de `configuracoes.fluxo_processos.habilitacao`) veem todo
  processo em `habilitacao` e os que já mudaram (via `can_access_cliente`); fila em `/administrativo/encaminhados`.
  Habilitados por mês: filtro "Habilitação" de `/administrativo/processos` (`?habilitado=AAAA-MM` → `habilitado_em` no mês; `p_hab_mes` em
  `cliente_casos_resumo`); `/administrativo/habilitacoes` só redireciona. A fila "para habilitar" = status `habilitacao`.
  Gatilho `cliente_caso_avisar_setor`: troca de status por uma pessoa para pendência/exigência/análise/habilitação avisa o
  setor (chave `caso_status:<caso>:<status>:<dia>`; o aviso da ficha usa a mesma chave e substitui texto e link).
- Clientes do assessor: `clientes.assessor_id` → `assessores.user_id` (o assessor vê os seus; a supervisora, os da equipe via
  `is_supervisor_de`), em `can_access_cliente` + política `clientes_select_assessor`. A carteira (prazo de documentação) não muda.
- Documentos do processo e dossiê: `documento_tipos.escopo` = `cadastro` (completa o cadastro; `situacao_documental` só olha
  esses) ou `processo` (com `tipos_acao` e `destinos` inss/justica). `checklist_processo(caso, destino)`; dossiê em
  `src/lib/dossie/gerar.ts` (ZIP: resumo PDF, PDF único com PDFs/imagens, pasta Documentos; nunca a senha gov) pela rota
  `/api/casos/[id]/dossie` (GET checklist + anteriores, POST gera), gravado no bucket privado `dossies` (ZIP + PDF único,
  até 50 MB cada) e registrado em `dossies`. Reclassificar documento (só a categoria): `reclassificar_documento()`.
  Botão `DossieButton` na ficha do cliente, lista de processos, fila de habilitação e ficha de pendências/exigências.
- Linha do tempo do processo (PDF formal com logo, cliente, processo, resumo de prazos e cada data em ordem): `src/lib/linha-do-tempo`
  (`eventos.ts` puro: histórico de status, datas do processo, encaminhamentos, fichas, documentos, dossiês e anotações; `pdf.ts`),
  rota `/api/casos/[id]/linha-do-tempo` (RLS de quem pede; acesso registrado) e `LinhaDoTempoButton` ao lado do `DossieButton`.
  Nome da empresa nos documentos = `empresas.nome` (EASY Consultoria Jurídica).
- Relatório da equipe interna: `produtividade_equipe(de, ate)` (definer; exige `clientes.ver_todos`; conta pelo histórico de status,
  fichas, dossiês e resumos), tela `/relatorios/equipe` e cartão "Equipe no mês" no painel da diretoria (`src/lib/equipe.ts`).
- Relatório de trabalho (formato da planilha entregue à administração: item, cliente, CPF, senha INSS, semana, causa,
  pendências, corretor, resolução, autodeclaração): `relatorio_trabalho(usuario, de, ate)` (definer; o próprio, ou outra
  pessoa/todos com `metas.ver_equipe`; junta histórico de status, encaminhamentos, fichas, documentos anexados/marcados,
  exigências do resumo do dia, dossiês e anotações), `src/lib/relatorio-trabalho` (Excel e PDF), tela `/relatorios/trabalho`
  (diário/mensal) e download `/api/relatorios/trabalho`. Senha INSS sempre no arquivo (uso interno) para quem tem `clientes.write`; acesso registrado.
  Resumo automático: `contarAtividades` (`relatorio-trabalho/formato.ts`) classifica as linhas (análises, pendências/exigências cumpridas,
  habilitações, encaminhamentos, documentos, fichas, dossiês, ligações, visitas) e o relatório junta o que a pessoa completou em
  `resumos_diarios` (ligações, ligações sem cadastro, `atividades` = trabalho fora do sistema, dificuldades). Aparece em "Meu resumo do dia"
  (quadro "Relatório automático do dia" + downloads), na tela do relatório, no PDF e nas abas "Resumo automático"/"Fora do sistema" do Excel.
  Menu enxuto: telas parecidas são UMA função no menu com abas no topo (`src/lib/funcoes-agrupadas.ts` + `AbasFuncao` no `AppShell`):
  Fichas (pendências/exigências), Clientes (+ base/redistribuição), Relatórios de trabalho (por funcionário, equipe, processos, produção dos
  assessores, resumo diário dos assessores), Painel do comercial (+ consórcios e seguros), Rotas e visitas, Leads e atendimentos (+ funil),
  Relatórios gerenciais e Financeiro. O item do menu leva à 1ª aba que a pessoa pode abrir (`menuDaArea`); endereços antigos seguem válidos.
  Não crie item novo no menu para o que cabe como filtro ou aba.
- Painel administrativo (`/administrativo`): `painel_processos_adm()` (invoker; status, filas dos setores, benefícios, exigências,
  atenção) em `components/administrativo/painel-processos.tsx` + metas/ritmo/movimentações da equipe em `painel-equipe.tsx`.
- Metas são privadas: só o master e quem tem `metas.ver_equipe` (Vanuza) veem as de todos e a produção da equipe
  (`metas_processos`/`metas` RLS, `metas_processos_painel`, `produtividade_equipe`); os demais veem só as próprias
  (funcionário ou o seu cadastro de assessor, `minhas_metas_assessor()`). Editar metas exige também `metas.ver_equipe`.
- Data de entrada retroativa: `cliente_casos.recebido_em` = data em que o processo chegou ao escritório (pode ser anterior ao
  lançamento; nunca futura). Informada no cadastro do comercial, em "Novo processo" e em "Editar processo" (`editarCaso`, não muda
  o `ano` da planilha). Metas/painéis de "processos novos" contam por ela. "Cliente desde" = a mais antiga entre o cadastro e as entradas.
- Vários processos por cliente: `abrirProcessoCliente` (ficha do cliente › "Novo processo", `?novo_processo=1` abre o formulário);
  outro do mesmo tipo exige confirmação e grava `cliente_casos.mesmo_tipo_confirmado` (fora da inconsistência "duplicado").
  O cadastro do comercial com CPF já existente oferece abrir mais um processo para o cliente.
- Encaminhar processo entre setores: `cliente_casos.setor` (analise/pendencias/exigencias/comercial/ajuizamento/arquivo; `setor_do_status()`;
  `SETORES_PROCESSO` em constants), `encaminhado_para/por/em`, `encaminhamento_obs`. Botão `EncaminharButton` (ficha do cliente,
  lista de processos, Encaminhados para mim) → `encaminharCaso` → RPC `encaminhar_caso` (definer: confere que a pessoa vê e pode
  editar o processo e deixa enviar para qualquer setor). Gatilhos gravam `caso_encaminhamentos` e avisam quem recebe; quem recebe
  passa a ver o cliente (`can_access_cliente`). Troca de status comum ajusta o setor sozinha.
  Setor `ajuizamento` (status `ajuizar` "Para ajuizar" e `judicializado`): departamento "Ajuizamento" (Alyson e Vanuza),
  `eh_ajuizador()`; recebem o aviso, veem o cliente (`can_access_cliente`) e a fila "Ajuizamento" em `/administrativo/encaminhados`.
- Checklist do cadastro › "Marcar enviado": RPC `marcar_documento_enviado` (arquivo já anexado ou registro sem arquivo) grava
  `documentos.marcado_enviado/_em/_por`; `situacao_documental` mostra "enviado", conta como entregue (completa o cadastro) e
  a fila da Central de documentação ignora esses registros. O quadro também lista "Documentos do processo" (procuração assinada,
  autodeclaração assinada, provas rurais, certidão de nascimento e laudos/atestados) com o mesmo botão; documentos "em análise" também podem ser marcados (o arquivo
  em conferência já vem escolhido e sai da fila); procuração/contrato marcados sem arquivo também ligam as assinaturas do processo.
- Envio de documentos: um, vários ou a pasta inteira na ficha do cliente, na aba do processo jurídico e na tela `/documentos`
  (`EnviarDocumentosCliente`: escolhe o cliente e envia ali). Formatos em `components/documentos/mime.ts` (PDF, Word DOC/DOCX/RTF/ODT,
  Excel XLS/XLSX/ODS, imagens JPG/PNG/WEBP/HEIC/HEIF/GIF/BMP/TIFF, TXT, CSV; bucket `documentos` igual) com assinatura conferida.
- Envio da pasta do cliente: `DocumentUploader` aceita pasta (arrastar ou "Enviar a pasta inteira", até 300 arquivos, 3 envios
  simultâneos); `/documentos/importar-pastas` sobe a pasta com as pastas de vários clientes e reconhece cada cliente
  (`localizarClientesDasPastas`: CPF no nome da pasta, nome igual ou provável único; busca manual `buscarClienteParaPasta`).
  Regras puras em `src/lib/documentos/pasta.ts` (ignora arquivos de sistema, nome = caminho sem a pasta do cliente, categoria pelo
  arquivo e depois pela subpasta, nunca pelo nome do cliente); arquivo já enviado (mesmo nome e tamanho) é pulado.
- Contrato/procuração anexados valem no processo: gatilho em `documentos` → `sincronizar_assinaturas_cliente()` liga
  `cliente_casos.contrato_assinado`/`procuracao_assinada` (categorias `contrato_assinado`/`contrato`/`procuracao`/`contrato_procuracao`;
  contrato com "procura" no nome conta como procuração; só liga, nunca desliga). Envio de arquivos sugere a categoria pelo nome
  (`src/lib/documentos/categoria-pelo-nome.ts`; uploader em "Automático").
- Prazos de documentação e de processos: `_prazos_operacionais(empresa, de, ate)` (só service role; exigência, perícia, avaliação,
  `cliente_casos.prazo_em`/`prazo_motivo` (prazo livre em "Editar processo"), itens de ficha com prazo e documentação do cadastro, cada um
  com o setor e os responsáveis: departamento pelo nome via `membros_departamento`/`responsaveis_setor_caso`, habilitadores, encaminhado,
  assessor; sem ninguém = admin/gestor) e `prazos_operacionais(de, ate)` (o que a pessoa responde; `clientes.ver_todos` vê todos).
  Alerta `alertas_prazos_processos()` (8h; D-3, D-1, no dia, vencido no 1º dia e a cada 7; substituiu `alertas_exigencias`;
  documentação usa a chave `doc-prazo:` da rotina da carteira). Tela `/administrativo/prazos`, Agenda (somente leitura) e Google Agenda
  de cada responsável (`sincronizarPrazosOperacionaisGoogle`, vínculos em `agenda_google_itens`).
- Botões de conclusão (`components/processos/concluir-caso-buttons.tsx`; ficha do cliente, lista de processos, Encaminhados):
  "Pendência cumprida"/"Exigência cumprida" → `cumprirCaso` → RPC `cumprir_caso` (exige `processos.status_restritos`; grava
  `pendencia_cumprida_em/_por` ou `exigencia_cumprida_em/_por` + `exigencia_situacao`, recusa se há ficha aberta do mesmo tipo e encaminha
  para análise ou habilitação via `encaminhar_caso`). "Concedido" → `concederCaso` → RPC `conceder_caso`: status `deferido` (rótulo
  "Concedido"), `concedido_em/_por`; `setor_do_status('deferido')` = `arquivo` (vai para o arquivamento).
- Texto do encaminhamento editável só por quem escreveu: RPC `editar_encaminhamento(id | caso, texto)` (grava `caso_encaminhamentos.editado_em`;
  o último envio também atualiza `cliente_casos.encaminhamento_obs`), botão `EditarEncaminhamentoButton` no histórico da ficha do cliente,
  na lista de processos e em `/administrativo/encaminhados` (seção "Enviados por mim").
- Inconsistências: `inconsistencias_processos()`/`inconsistencias_rotas()` (invoker), tela `/administrativo/inconsistencias`.
- Planilhas: `src/lib/planilha` (exceljs, logo embutida, cabeçalho, data/autor). Exportações devolvem .xlsx (`?formato=csv` legado).
- Rotas: `objetivo_tipo`, `cidades`, `corretores`, `participantes`; `rota_checklists` (saída/chegada, foto do painel, km,
  tanque, avaria assinada) obrigatórios para iniciar/finalizar rotas com veículo; `rota_assinaturas`; relatório
  `/rotas/[id]/relatorio`. App de campo: `/campo` (tipos de fila `checklist` e `assinatura_rota`).
- App de campo (2026-12): entrada própria `/campo/entrar` (pública; login do celular que leva direto a `/campo`, instalar na tela inicial;
  atalho curto `/app`; sem sessão, `/campo*` e `/app` vão para lá; sair/revogado voltam para lá via `signOutCampo`). Acesso só com `podeUsarCampo` (`src/lib/campo/acesso.ts`: rotas, cadastro, despesas ou ponto). Carteira =
  clientes do consultor OU do assessor (`clientes.assessor_id` → `assessores.user_id`) com a ficha resumida (processos visíveis e
  documentos obrigatórios faltando) na tela "Clientes". Cadastro do app = o do Comercial (tipo de ação, assessor, entrada retroativa,
  abre `cliente_casos` em análise, origem `app_campo`). Scanner: tipos filtrados pelo tipo de ação, anexar arquivos (até 25 MB, os
  grandes vão direto ao Storage e o `/api/campo/sync` só confere) e "Já entregue" (fila `marcar_enviado` → `marcar_documento_enviado`).
  Chegadas da rota contam como visitas no resumo do dia e entram no relatório de trabalho ("Visita (rota)").
- App de campo — offline sem perda (2026-12-23): fila em `lib/campo/fila.ts` com regras puras em `lib/campo/agenda-fila.ts`
  (ordem só por cliente/rota, novas tentativas com intervalo crescente, 401/403 viram aviso "entre de novo"). Recusa do servidor
  NUNCA apaga: o registro vai para o store `retidos` (IndexedDB v2) e a pessoa tenta de novo, troca o cliente ou descarta (confirmado).
  CPF já existente no pré-cadastro: `sync` devolve `dados.cliente_id` e a fila remapeia os documentos; o processo é aberto no cliente existente.
  `navigator.storage.persist()` ao abrir; rascunho do scanner cifrado (`kv rascunho_scanner`). Com PIN (mín. 6) a chave dos dados é
  cifrada por PBKDF2-SHA-512 do PIN (`chave_pin`); bloquear tira a chave da memória; 5 erros apagam os dados pessoais mas guardam
  fila/retidos e encerram a sessão (`signOutCampoPin`). Lembrete `lembrar_envios_campo()` (10h/14h/18h) para aparelho com pendências.
- Checklist do veículo (`lib/campo/checklist.ts`): painel + frente/traseira/laterais (fotos na hora, com data/hora/placa/GPS gravados
  pelo `carimbar`), itens conferidos, observação, dano também na SAÍDA (dano prévio), GPS e `dispositivo_em`. O banco guarda
  `km_anterior` (última chegada do mesmo veículo) e `inconsistencias_rotas()` aponta diferença > 5 km. Relatório da rota mostra tudo;
  histórico em `/rotas/veiculos`.
- Resumo do dia: `resumos_diarios` (um por usuário/dia; só hoje ou ontem), tela `/comercial/meu-resumo`
  (`salvarResumoDia`; ligações para clientes viram `interacoes` uma única vez), gestão em `/comercial/resumo-diario`,
  planilha `/api/resumos`, lembrete `lembrar_resumo_diario()` às 18h. Quem tem `fichas.exigencias` também informa
  `exigencias_cumpridas` e `processos_habilitados` (sugeridos pelo histórico de status do dia de quem preenche).
  Listas `exigencias_detalhe` e `pendencias_detalhe` (cliente + o que resolveu + descrição; viram nota no histórico do cliente, uma vez,
  e entram no relatório de trabalho; pendências aparecem para `fichas.pendencias` ou `fichas.exigencias`). Meta `ligacoes` = por dia, o maior entre o
  declarado no resumo e as ligações do histórico.
- Login por nome de usuário: `profiles.usuario` (único, só o servidor define) e conta com e-mail técnico
  `<usuario>@usuarios.geeasy.invalid` (`src/lib/usuario-login.ts`). `signIn` aceita e-mail ou usuário; criação em
  `criarUsuario` (usuário e/ou e-mail) e `criarAcessoAssessor` (liga `assessores.user_id`). Senha dessas contas: pela gestão.

## Permissões
- `can(profile, "chave")` com as funcionalidades efetivas da sessão (`src/lib/rbac.ts` = catálogo de
  `public.funcionalidades`; o teste `rbac.test.ts` confere os dois). Níveis/exceções: tela `/acessos` (admin master).
- `requirePermission()`, `requireArea()`, `requireMaster()`, `requirePlataforma()` em `@/lib/auth`.

## Stack
- Next.js 15 (App Router, Server Components, Server Actions) + React 19 + TypeScript estrito
- Supabase (Postgres + Auth + Storage) — projeto `oiwmydggyloqezfsajxp`
- Tailwind CSS 3 (tokens em `tailwind.config.ts` e `src/app/globals.css`), lucide-react, recharts, zod, date-fns

## Regras de segurança (obrigatórias)
1. **Toda tabela tem RLS.** A autorização real está no banco (`supabase/migrations`). Nunca contorne o RLS no
   front-end. O cliente `createAdminClient()` (service role) só é usado no servidor para: convites de usuários,
   tokens do Google e operações que o RLS não cobre — e SEMPRE depois de `guard()`/`requirePermission()`.
2. **Server Actions** (`src/lib/actions/*.ts`, com `"use server"`): sempre começam com `guard("permissao")`,
   validam a entrada com **zod** (`zs.*` de `actions/utils.ts`), usam `createClient()` (sessão do usuário) e
   retornam `ActionState` (`{ ok, message, error, fieldErrors, id }`). Erros do banco passam por `dbError()`.
   Arquivos `"use server"` só podem exportar funções async.
3. **Páginas** em `src/app/(app)/**` chamam `requireSession()` ou `requirePermission()` de `@/lib/auth`.
4. Nunca exponha `SUPABASE_SERVICE_ROLE_KEY`, `APP_ENCRYPTION_KEY` ou `GOOGLE_CLIENT_SECRET` ao cliente.
5. Saída CSV deve neutralizar fórmulas (prefixar `'` em valores iniciados por `= + - @`).
6. Redirecionamentos com `next` só aceitam caminhos relativos (`/x`, nunca `//x`).

## Papéis (enum `app_role`) — definem o ESCOPO dos dados, por empresa
`admin`, `gestor`, `financeiro`, `advogado`, `assistente_juridico`, `administrativo`, `consultor` (interno), `consultor_externo`.
- admin/gestor: veem e editam tudo; financeiro: lê processos, lança custas/honorários e gere comissões;
- advogado/assistente jurídico: processos do(s) seu(s) departamento(s), dos quais são responsáveis ou equipe;
- consultores (comercial): só a própria carteira e sem acesso a processos.
- `profiles.is_master`: administrador master, imutável por outros usuários.

## Núcleo jurídico
- Tabelas: `departamentos`, `departamento_membros`, `processos`, `processo_partes`, `processo_andamentos`,
  `prazos`, `audiencias`, `processo_lancamentos` (+ `processo_id`/`departamento_id` em tarefas, documentos e agenda).
- RLS por departamento: `is_membro_departamento()`, `is_responsavel_departamento()`, `can_access_processo()`,
  `can_edit_processo()`. Triggers gravam andamentos automáticos (prazos, audiências, mudança de fase/situação).
- `src/lib/juridico/cnj.ts`: validação/formatação do número CNJ (DV módulo 97) e identificação do tribunal.
- `src/lib/juridico/prazos.ts`: contagem de prazos em dias úteis (CPC arts. 219, 220 e 224) com feriados
  nacionais e recesso forense. Feriados locais via parâmetro `extras`.
- Escritório: `contratos_honorarios`, `financeiro_lancamentos` (receber/pagar), `horas_lancamentos` (timesheet),
  `atendimentos` (triagem → cliente/processo/contrato), `publicacoes` (vínculo automático por CNJ) e
  `modelos_documentos` (`{{placeholders}}` resolvidos por `src/lib/juridico/merge.ts`, sempre com escape HTML).
Permissões da interface em `src/lib/rbac.ts` (`can(role, "perm")`).

## Integrações
- `src/lib/juridico/datajud.ts` (puro) + `src/lib/integracoes/datajud.ts`: API pública do DataJud (CNJ); movimentos viram
  `processo_andamentos` com `origem='datajud'` e `externo_id` único.
- `src/lib/juridico/djen.ts` + `src/lib/integracoes/djen.ts`: intimações do DJEN (Comunica PJe) por OAB → `publicacoes`
  (hash `djen:*`, publicação = 1º dia útil após a disponibilização).
- `src/lib/integracoes/agenda.ts`: prazos → evento de dia inteiro no Google Agenda do responsável (`prazos.google_event_id`).
- `src/lib/integracoes/drive.ts`: Drive do escritório (`configuracoes.drive_escritorio`), pastas por cliente/processo/
  categoria com cache em `drive_pastas`. Funções recebem o cliente service role — chame só após autorizar o usuário.
- Rotina `src/app/api/cron/sincronizar/route.ts` (segredo `CRON_SECRET`), disparada pelo pg_cron via `disparar_sincronizacao()`.

## Segurança adicional
- APIs privadas (`src/app/api/**`, exceto `publico`, `webhooks`, `cron`): logo após `getSession()` chamem
  `protegerApi(session)` (`src/lib/api-auth.ts`: sessão, senha inicial, vínculo e 2FA). O teste `api-mfa-coverage` confere.
- App de campo: `garantirProprietario`/`limparAoSair` (`src/lib/campo/local.ts`) nunca apagam envios pendentes sem confirmação.
- `limitar(acao, max, janela)` e `registrarAcesso(acao, tabela, id, detalhes)` em `actions/utils.ts` para ações sensíveis.
- Uploads: conferir assinatura com `detectarTipoArquivo()` (`src/lib/seguranca/arquivos.ts`).
- LGPD: `actions/lgpd.ts` (anonimização) e `/api/lgpd/cliente/[id]` (relatório do titular).

## Convenções de UI
- Componentes base em `src/components/ui/*`: `Button`/`LinkButton`, `Card`/`CardHeader`/`CardBody`,
  `PageHeader`, `StatCard`, `Badge`/`StatusBadge`, `EmptyState`, `Avatar`, `Progress`, `LinkTabs`,
  `SearchInput`/`FilterSelect`/`SegmentTabs`/`Pagination` (filtros por URL), `Drawer`/`Modal`,
  `ResourceForm` + `FieldDef` (formulário por configuração), `FormDrawerButton` (botão + painel + form),
  `ConfirmAction` (excluir/confirmar), `useToast`.
- Rótulos/opções de enums em `src/lib/constants.ts`; formatação BR em `src/lib/format.ts`
  (`brl`, `date`, `dateTime`, `pct`, `maskDocumento`, `maskPhone`, `whatsappLink`, `todayISO`, `daysUntil`).
- Listas de apoio em `src/lib/data.ts` (`consultorOptions`, `clienteOptions`, `parceiroOptions`, `produtoOptions`,
  `getProfileMap`, `pageRange`, `searchTerm`).
- Cores: `brand-*` (índigo da logo, #2D2D83) e `accent-*` (laranja da logo, #E14F26). Tokens semânticos
  `bg`, `surface`, `surface-2`, `line`, `fg`, `muted` (suportam modo escuro).
- Telas de lista aceitam `?novo=1&cliente_id=<uuid>` para abrir o formulário de criação já preenchido
  (`FormDrawerButton defaultOpen`).
- Textos da interface em português do Brasil.

## Comandos
- `npm run dev` · `npm run build` · `npm run typecheck` · `npm run lint` · `npm test`
- Migrações em `supabase/migrations/` (aplicadas no projeto Supabase GE EASY).
