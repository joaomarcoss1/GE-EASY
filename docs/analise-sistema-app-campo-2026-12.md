# Análise do sistema GE EASY e do app de campo — 23/12/2026

Escopo: código (Next.js), banco (88 migrações), segurança e, com prioridade, o app de campo dos corretores
externos (`/campo`): integração, scanner, cadastro, rotas, checklist do veículo, modo offline e segurança.

## 1. Situação geral

| Item | Resultado |
|---|---|
| Tamanho | 97 telas, 26 APIs, 47 arquivos de ações, ~55 mil linhas TS/TSX, 88 migrações |
| Verificação de tipos (TypeScript estrito) | passa, sem erros |
| Lint | passa, sem avisos |
| Testes automáticos | 25 arquivos, 111 testes, todos passam |
| RLS | as 107 tabelas têm RLS (algumas ligadas por laço nas migrações de RH/financeiro) |
| Cabeçalhos de segurança | CSP restritiva, HSTS, X-Frame-Options DENY, nosniff, Permissions-Policy |
| APIs privadas | todas passam por `protegerApi` (sessão, senha inicial, empresa, 2FA) — conferido por teste |
| Dependências (`npm audit`) | 4 alertas: `ws` (alto, DoS; vem do Supabase Realtime), `unzipper` (alto; vem do exceljs, só usado para gerar planilhas), `semver` (moderado). `ws` e `semver` saem com `npm audit fix` |
| Resto do nome antigo | `package.json` ainda descreve "Consórcio & Seguros" |

Conclusão geral: a base é sólida (autorização no banco, isolamento por empresa, auditoria, testes passando).
Os riscos reais estão concentrados no app de campo, principalmente em **perda silenciosa de registros feitos
offline** e num **checklist do veículo fraco como prova**.

## 2. App de campo — o que já existe

- PWA instalável (`/campo`, atalho `/app`), entrada própria, service worker com cópia local da tela.
- Banco local no aparelho (IndexedDB) com dados e arquivos cifrados (AES-GCM 256).
- Fila offline com id gerado no aparelho (reenviar não duplica), envio em ordem, histórico de envios.
- Revogação remota do aparelho, PIN de bloqueio (5 erros apagam os dados), bloqueio após 5 min fora.
- Cadastro igual ao do Comercial (tipo de ação, assessor, entrada retroativa, consentimento LGPD com GPS/hora/versão)
  e abertura do processo em análise.
- Scanner: bordas automáticas, ajuste de cantos, correção de perspectiva, filtros, várias páginas em PDF;
  anexar arquivos de até 25 MB (grandes sobem direto ao Storage) e "Já entregue".
- Rotas: iniciar com GPS, chegada/saída por parada com raio e justificativa, sinais de fraude conferidos no
  banco (velocidade, etc.), finalizar com motivo das paradas não visitadas, assinaturas da equipe.
- Checklist do veículo obrigatório para iniciar/finalizar (km, tanque, foto do painel; avaria assinada na chegada),
  exigido também pelo banco.
- Despesas com comprovante, ponto, notificações push, OCR opcional (Google Vision).

## 3. Problemas encontrados no app de campo

### Críticos — podem perder trabalho feito em campo

**C1. Documentos de cliente novo se perdem quando o CPF já existe.**
O corretor cadastra offline e escaneia os documentos. Ao sincronizar, o cadastro volta "duplicado" (CPF já
existe) e os documentos ligados ao id novo voltam "Cliente não encontrado" — são tirados da fila e o PDF é
apagado do aparelho. (`api/campo/sync` casos `pre_cadastro`/`documento`, `lib/campo/fila.ts`.)
Correção: o servidor passa a devolver o cliente existente e grava os documentos nele quando o corretor tem
acesso; quando não tem, o documento fica guardado para a gestão decidir, nunca descartado.

**C2. Um envio com erro trava todos os outros para sempre.**
A fila para no primeiro erro "temporário" para manter a ordem. Um erro que nunca passa (arquivo que o Storage
recusa, falha repetida do servidor) é tratado como "sem conexão" e bloqueia tudo o que vem depois, inclusive
check-ins e checklists de outras rotas.
Correção: só manter a ordem entre registros que dependem um do outro (mesmo cliente / mesma rota), tentar de novo
com intervalo crescente e marcar como "precisa de atenção" depois de N tentativas.

**C3. O celular pode apagar a fila offline sozinho.**
O app não pede armazenamento persistente (`navigator.storage.persist()`). Com pouco espaço, o Android pode
apagar o banco local; no iPhone, o Safari apaga dados de sites não usados por 7 dias. Os envios pendentes vão junto.
Correção: pedir armazenamento persistente ao abrir, mostrar o espaço usado e avisar quando houver itens antigos
sem enviar.

**C4. Sessão vencida, 2FA ou troca de senha aparecem como "Sem conexão com o servidor".**
O servidor responde 401/403 (e a mensagem vem no campo `error`, que o app não lê); o corretor acha que é a
internet e os registros ficam parados sem aviso. O caminho de "acesso revogado" (410) também nunca é alcançado
porque `protegerApi` responde 403 antes.
Correção: faixa fixa "Entre de novo para enviar N registros" (ou "conclua a verificação em duas etapas") com o link.

**C5. Páginas escaneadas só existem na memória até "Salvar PDF".**
Em celular simples, o Android costuma fechar o navegador ao abrir a câmera; as páginas já fotografadas somem.
Correção: guardar cada página cifrada no aparelho assim que for aceita (rascunho do documento).

### Altos — checklist do veículo fraco como prova

**A1. O checklist cobre pouco.** Hoje: km, nível do tanque e uma foto do painel. Faltam fotos externas (frente,
traseira, dois lados), pneus/estepe, itens obrigatórios (macaco, triângulo, chave de roda, documento do carro),
luzes, limpeza e observações.

**A2. Avaria só pode ser registrada na chegada.** O banco proíbe avaria na saída
(`check (momento = 'chegada' or not avaria)`). Dano que o carro já tinha não pode ser anotado antes de sair, e quem
pegar o carro em seguida leva a culpa.

**A3. Hora e local do checklist não são confiáveis.** O banco grava a hora em que o registro chegou ao servidor
(offline, pode ser horas depois); não guarda GPS nem a hora do aparelho. As fotos não levam data/hora/local
gravados na imagem.

**A4. Quilometragem não é conferida entre rotas.** Não se confere se o km de saída bate com o km de chegada da
última rota do mesmo veículo — o que revelaria uso do carro sem rota registrada.

**A5. Não há relatório do checklist.** A avaria assinada existe, mas não sai um PDF "Checklist de saída e chegada"
com as fotos para a gestão e para o histórico do veículo.

### Médios

- **M1. Cadastro do app mais curto que o da web**: sem CEP com preenchimento automático, endereço em campos
  (rua, número, bairro, complemento, referência), data de nascimento e telefone de recado. A administração precisa
  completar depois.
- **M2. A criptografia do aparelho protege pouco contra quem tem o celular desbloqueado**: a chave fica guardada ao
  lado dos dados e o PIN só esconde a tela. Derivar a chave do PIN tornaria os dados ilegíveis sem ele.
- **M3. Revogação e 5 erros de PIN apagam também a fila pendente.** É a escolha segura para celular roubado, mas
  significa perder registros; com a chave derivada do PIN (M2), a fila pode ficar guardada cifrada.
- **M4. No iPhone a fila só é enviada com o app aberto** (o iOS não tem sincronização em segundo plano para PWA).
- **M5. GPS falso não é detectado no aparelho** (o navegador não informa; o banco só detecta saltos de velocidade).
- **M6. "Versão mínima" é comparada como texto** ("1.10.0" seria menor que "1.9.0").
- **M7. Testes**: há um arquivo de testes do app de campo, mas a rota de sincronização (o coração do offline)
  não tem testes.

## 4. Plano proposto

**Fase 1 — não perder nada (crítico):** C1, C2, C3, C4, C5 + testes da sincronização (M7).

**Fase 2 — checklist do veículo completo:** fotos guiadas (painel, frente, traseira, lados, pneus), itens de
conferência, avaria/observação também na saída, GPS e hora do aparelho em cada checklist, data/hora/placa
gravadas na foto, conferência de km com a rota anterior do mesmo veículo, PDF do checklist e histórico por veículo.

**Fase 3 — cadastro e segurança:** cadastro completo com CEP (M1), chave derivada do PIN e fila preservada (M2/M3),
versão mínima numérica (M6), `npm audit fix`, descrição do `package.json`.

**Fase 4 — avaliar app nativo (Capacitor) só se necessário:** envio em segundo plano no iPhone, detecção de GPS
falso e scanner nativo de documentos. A versão web continua valendo; a nativa usaria o mesmo código e o mesmo banco.

## 5. Situação em 23/12/2026 (depois das correções)

- Fase 1: C1–C5 e M7 resolvidos (retidos, remapeamento do CPF duplicado, fila por dependência com nova tentativa crescente,
  armazenamento persistente, aviso de sessão/2FA, rascunho do scanner, testes das regras da fila).
- Fase 2: A1–A5 resolvidos (fotos guiadas com carimbo, itens, dano na saída, GPS e hora do aparelho, km conferido com a rota anterior,
  relatório da rota imprimível com tudo e histórico por veículo). Exige o SQL `20261223150000_checklist_veiculo_completo.sql`.
- Fase 3: M1, M2, M3, M6 resolvidos; `npm audit` sem vulnerabilidades (override do `unzipper`); descrição do `package.json`.
- Fase 4 (web): envio ao voltar ao app, lembrete diário de pendências (`20261223151000_lembrete_envios_campo.sql`) e sinais de GPS
  falso marcando o check-in para revisão. App nativo (Capacitor) fica para quando houver contas nas lojas (Google Play / App Store).
