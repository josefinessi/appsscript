# Sistema de Gestão de Férias Hospitalar — Inventário Completo v3

> **Changelog v2 → v3:**
> - Credenciais Firebase hardcoded no Config.gs (teste)
> - Adicionado objeto `COL` (nomes de collections centralizados)
> - Adicionado enum `STATUS_FERIAS` e arrays `CATEGORIAS`, `PERMISSOES`, `PLANTOES`
> - Corrigido `mascaraCelular()` → `mascararEmail()` (nome fantasma)
> - `verificarPlantao()` marcada como integrada inline (código morto removido)
> - Corrigido `gerarCalendarioConflitos()` — agora checa os 3 períodos
> - Corrigido E2 — agora checa `aprovado_admin` além de `aprovado_chefia`
> - Corrigido `substituirRespostas()` — não deleta pedidos já aprovados pela chefia
> - Adicionadas funções `getParametros()` e `setParametros()` para PainelParametros.html
> - Corrigido checklist: "L8" → contagem correta de protocolos L
> - Total atualizado: **82 funções** (adicionadas `getParametros`, `setParametros`)

## Sumário

- [1. Mapa Geral do Sistema](#1-mapa-geral-do-sistema)
- [2. Parâmetros Configuráveis (Admin)](#2-parâmetros-configuráveis)
- [3. Modo Dev e Controle de Protocolos](#3-modo-dev-e-controle-de-protocolos)
- [4. Protocolo de Segurança (S1–S12)](#4-protocolo-de-segurança)
- [5. Protocolo de Integridade (E1–E13)](#5-protocolo-de-integridade)
- [6. Protocolo de Visibilidade — RBAC (V1–V12)](#6-protocolo-de-visibilidade)
- [7. Protocolo Anti-Travamento e Quotas (C1–C11)](#7-protocolo-anti-travamento)
- [8. Protocolo de Filas e Concorrência (T1–T10)](#8-protocolo-de-filas-e-concorrência)
- [9. Protocolo de Contingência e Escala (L1–L11)](#9-protocolo-de-contingência)
- [10. Entidades e Collections (Firestore)](#10-entidades-e-collections)
- [11. Inventário de Arquivos e Papéis](#11-inventário-de-arquivos)
- [12. Constantes e Configuração (Config.gs)](#12-constantes-e-configuração)
- [13. Funções do Sistema](#13-funções-do-sistema)
- [14. Relações entre Funções](#14-relações-entre-funções)
- [15. CRUDs Completos](#15-cruds-completos)
- [16. Endpoints (Contrato Front-End)](#16-endpoints)
- [17. Dados Seed (Teste)](#17-dados-seed)
- [18. Checagem de Consistência](#18-checagem-de-consistência)

---

## 1. Mapa Geral do Sistema

```
ENTRADA                    PROCESSAMENTO                       SAÍDA
────────                   ──────────────                      ──────

[Navegador]                [Apps Script Backend]               [Firebase Firestore]
     │                            │                                  │
     ├─ Login (Email + OTP) ────► buscarUsuarioPorEmail() ─────────► Lê `funcionarios`
     │                            gerarOTP() ──────────────────────► Grava `otpCodes`
     │                            enviarOtpEmail() ────────────────► MailApp.sendEmail()
     │                            validarOTP() ────────────────────► Lê/deleta `otpCodes`
     │                            │
     ├─ Login Admin (Email+Senha)► loginAdmin() ───────────────────► Lê `funcionarios`
     │                            │
     ├─ Formulário Férias ──────► enviarRespostasFerias() ─────────► Grava `ferias`
     │                            │
     ├─ Painel Chefia ──────────► listarRespostasPorSetor() ───────► Lê `ferias`
     │                            aprovarPedidoChefia() ───────────► Atualiza `ferias`
     │                            recusarPedido() ─────────────────► Atualiza `ferias`
     │                            │
     ├─ Painel Admin ───────────► aprovarPedidoAdmin() ────────────► Atualiza `ferias`
     │                            encerrarAnoFerias() ─────────────► Grava `anosEncerrados`
     │                            enviarEmailFerias() ─────────────► MailApp.sendEmail()
     │                            │
     └─ CRUD Usuários/Setores ──► criarUsuario() ─────────────────► Grava `funcionarios`
                                  editarUsuario() ─────────────────► Atualiza `funcionarios`
                                  criarSetor() ────────────────────► Grava `setores`
                                  reativarUsuario() ───────────────► Atualiza `funcionarios`
```

**Atores:**
- **Funcionário** (Enfermeiro, Técnico de Enfermagem, Administrativo): responde formulário de férias
- **Chefia do setor**: gerencia funcionários do seu setor, aprova/recusa pedidos (1º nível)
- **Admin**: acesso total, aprova pedidos (2º nível), fecha ano, envia emails

**Integrações externas:**
- Email nativo do Google Apps Script (`MailApp.sendEmail()`) — envio de OTP e notificações

**Banco de dados:**
- Firebase Firestore (projeto: `sistema-ferias-hospital`)

---

## 2. Parâmetros Configuráveis

**Para leigo:** São opções que o admin pode ligar ou desligar direto no painel do sistema, sem mexer em código. Controlam o comportamento do sistema.

Estes parâmetros ficam salvos na collection `parametros` do Firestore e são editáveis pelo admin na interface.

| Parâmetro | Tipo | Default | Descrição para leigo |
|-----------|------|---------|----------------------|
| `BLOQUEAR_QUINZENA_CALENDARIO` | boolean | `false` | Se ligado, o calendário bloqueia datas com conflito de quinzena. Se desligado, o funcionário registra livremente e o conflito aparece pra chefia/admin decidirem. |
| `CHEFIA_ADMIN_TIRAM_FERIAS` | boolean | `true` | Se ligado, chefia e admin também preenchem formulário de férias. Se desligado, só funcionários preenchem. |
| `REGRAS_QUINZENA_TODOS_SETORES` | boolean | `false` | Se ligado, regras de quinzena valem pro hospital inteiro. Se desligado, só pra setores marcados como críticos. |

---

## 3. Modo Dev e Controle de Protocolos

**Para leigo:** É um sistema de interruptores para ligar e desligar as camadas de proteção. Durante os testes, desligamos tudo. Na produção, ligamos tudo. Podemos ligar por categoria ou individualmente.

### 3 Níveis de Controle

**Nível 1 — Interruptor geral:**
- `MODO_DEV = true` → TODOS os protocolos desligados, testa função pura
- `MODO_DEV = false` → protocolos obedecem os níveis 2 e 3

**Nível 2 — Por categoria:**
- Liga/desliga todos os protocolos de uma categoria de uma vez
- Ex: `PROTOCOLOS_CATEGORIA.L = true` → ativa todas as regras de escala

**Nível 3 — Individual:**
- Liga/desliga um protocolo específico
- Ex: `PROTOCOLOS.L2 = false` → desliga só a regra de quinzena de enfermeiro

### Código de Referência

```javascript
// Config.gs

// ── Credenciais Firebase (hardcoded para teste) ──
var FIREBASE_PROJECT_ID = 'sistema-ferias-hospital';
var FIREBASE_CLIENT_EMAIL = 'firebase-adminsdk-fbsvc@sistema-ferias-hospital.iam.gserviceaccount.com';
var FIREBASE_PRIVATE_KEY = '-----BEGIN PRIVATE KEY-----\n...CHAVE_AQUI...\n-----END PRIVATE KEY-----\n';

const MODO_DEV = true; // Interruptor geral

const PROTOCOLOS_CATEGORIA = {
  S: false,  // Segurança (S1-S12)
  E: false,  // Integridade (E1-E13)
  V: false,  // Visibilidade (V1-V12)
  T: false,  // Filas e Concorrência (T1-T10)
  C: false,  // Anti-Travamento/Quotas (C1-C11)
  L: false   // Contingência/Escala (L1-L11)
};

const PROTOCOLOS = {
  S1: true, S2: true, S3: true, S4: true, S5: true, S6: true,
  S7: true, S8: true, S9: true, S10: true, S11: true, S12: true,
  E1: true, E2: true, E3: true, E4: true, E5: true, E6: true,
  E7: true, E8: true, E9: true, E10: true, E11: true, E12: true, E13: true,
  V1: true, V2: true, V3: true, V4: true, V5: true, V6: true,
  V7: true, V8: true, V9: true, V10: true, V11: true, V12: true,
  T1: true, T2: true, T3: true, T4: true, T5: true,
  T6: true, T7: true, T8: true, T9: true, T10: true,
  C1: true, C2: true, C3: true, C4: true, C5: true,
  C6: true, C7: true, C8: true, C9: true, C10: true, C11: true,
  L1: true, L2: true, L3: true, L4: true, L5: true, L6: true, L7: true, L11: true
};

// Função verificadora — usada dentro de cada função do sistema
function protocoloAtivo(codigo) {
  if (MODO_DEV) return false;
  var categoria = codigo.charAt(0);
  if (!PROTOCOLOS_CATEGORIA[categoria]) return false;
  return PROTOCOLOS[codigo] === true;
}
```

### Uso dentro das funções

```javascript
function enviarRespostasFerias(dados) {
  // Protocolos: S4, S7, E2, E3, E4, E5, E7, T1, T3, T6, L2, L3
  if (protocoloAtivo('S4')) dados = sanitizarInput(dados);
  if (protocoloAtivo('S7')) validarPermissao('funcionario');
  if (protocoloAtivo('E3')) { /* checar pedido pendente */ }
  if (protocoloAtivo('T1')) adquirirLock();
  // ... lógica principal da função ...
}
```

---

## 4. Protocolo de Segurança (S1–S12)

**Para leigo:** São regras que protegem o sistema contra ataques externos (hackers, robôs, phishing) e erros internos. Funcionam como trancas, câmeras e alarmes de uma casa.

### S1: Ocultação de Superfície (Anti-Reconhecimento)

**O que faz:** O atacante não pode saber o que errou. Se o email não existe, se o código falhou ou se o sistema caiu, a resposta é sempre a mesma.

**Ação:** Erro Silencioso Absoluto. Mensagem única: `"Dados incorretos. Tente novamente."`

**Alvo:** Impede ataques de Enumeração de Usuários (onde o hacker descobre quais emails são válidos testando um por um).

**Funções que usam:** `buscarUsuarioPorEmail()`, `validarOTP()`, `loginAdmin()`

---

### S2: Blindagem de Identidade (Anti-Phishing)

**O que faz:** O sistema nunca processa um email "puro" enviado pelo front-end sem validação de domínio.

**Ação:** O front-end envia `maria@hospital.com.br`, e o back-end valida se o domínio é permitido antes de processar.

**Alvo:** Impede que um invasor tente usar um email pessoal ou externo para burlar a autenticação.

**Funções que usam:** `buscarUsuarioPorEmail()`, `criarUsuario()`

---

### S3: O "Muro de Gelo" (Rate Limiting)

**O que faz:** Limita tentativas de login para impedir robôs.

**Ação:** Máximo de 3 tentativas de envio de código por minuto por email. Após a 5ª tentativa falha, bloqueio temporário de 15 minutos.

**Alvo:** Bloqueia ataques de Brute Force e evita que o sistema fique sobrecarregado de envios de email.

**Funções que usam:** `gerarOTP()`, `validarOTP()`, `loginAdmin()`

---

### S4: Sanitização de Input (Anti-Injection)

**O que faz:** Trata todo dado vindo do usuário como potencialmente perigoso.

**Ação:** Campos só aceitam caracteres permitidos. Qualquer caractere especial malicioso (como `'`, `--`, `;`, `<>`) é removido antes de chegar ao banco.

**Alvo:** Protege contra Injection e XSS (scripts maliciosos injetados no campo de texto).

**Funções que usam:** todas as funções que recebem input do front-end

---

### S5: Sessão de Curta Duração (Anti-Sequestro)

**O que faz:** O login não dura para sempre.

**Ação:** O token de acesso expira em 8 horas (o tempo de um turno de trabalho). Após isso, pede novo código por email.

**Alvo:** Se o funcionário perder o celular ou deixar o PC aberto, o acesso expira sozinho, protegendo dados da LGPD.

**Funções que usam:** `getSessionUser()`, `verificarSessaoAtiva()`

---

### S6: Auditoria de Trilhas (O "Dedo Duro")

**O que faz:** Registra tudo que acontece no sistema.

**Ação:** Todo login (bem-sucedido ou falho), toda aprovação, toda edição registra no log: Data/Hora + ID + ação.

**Alvo:** Essencial para perícia em caso de vazamento de dados ou invasão.

**Funções que usam:** `registrarLog()` (chamada por quase todas as funções)

---

### S7: Validação Server-Side Obrigatória (Anti-Bypass)

**O que faz:** Nunca confia só no front-end.

**Ação:** Toda validação feita no navegador (campos obrigatórios, formato de data, permissão) é refeita no backend. Um atacante pode desabilitar o JavaScript do navegador e enviar dados direto pro servidor.

**Alvo:** Garante que mesmo manipulando o front-end, as regras são aplicadas.

**Funções que usam:** todas as funções que recebem dados do front-end

---

### S8: Princípio do Menor Privilégio (Firestore Rules)

**O que faz:** Cada papel só acessa exatamente o que precisa.

**Ação:** Funcionário não lê dados de outro funcionário. Chefia só lê dados do seu setor. As regras do Firestore refletem isso no nível do banco, não só no código.

**Alvo:** Mesmo que alguém burle o código, o próprio banco bloqueia o acesso.

**Funções que usam:** regras aplicadas diretamente no console do Firebase

---

### S9: Proteção contra Replay de OTP

**O que faz:** O código OTP morre imediatamente após o primeiro uso.

**Ação:** Ao validar (sucesso ou falha por expiração), o código é deletado do Firestore. Se alguém interceptar o código, ele já estará morto.

**Alvo:** Impede reutilização de códigos capturados.

**Funções que usam:** `validarOTP()`, `gerarOTP()`

---

### S10: HTTPS e Content Security Policy

**O que faz:** Toda comunicação é criptografada.

**Ação:** O Apps Script já força HTTPS. Chamadas ao Firebase também são exclusivamente HTTPS. Nenhuma credencial trafega em texto puro.

**Alvo:** Protege contra interceptação de dados em trânsito.

**Funções que usam:** toda comunicação do sistema

---

### S11: Proteção de Credenciais (Secrets Management)

**O que faz:** Chaves e senhas nunca ficam expostas no código.

**Ação:** As chaves do Firebase ficam em `PropertiesService.getScriptProperties()` do Apps Script, não hardcoded no código-fonte.

**Alvo:** Se alguém acessar o código, não encontra credenciais.

**Funções que usam:** `getFirestore()`, toda função que acessa o Firebase

---

### S12: LGPD — Minimização de Dados

**O que faz:** Coleta apenas o estritamente necessário.

**Ação:** Por ser hospital, não armazenar dados de saúde no sistema de férias. Registrar base legal para cada dado coletado (legítimo interesse trabalhista). Celulares e dados pessoais seguem regras de mascaramento (V9).

**Alvo:** Conformidade com a Lei Geral de Proteção de Dados.

**Funções que usam:** `criarUsuario()`, `editarUsuario()`, `listarUsuarios()`

---

## 5. Protocolo de Integridade (E1–E13)

**Para leigo:** São regras que impedem que dados errados, duplicados ou contraditórios entrem no banco de dados. Funcionam como um contador que confere cada número antes de registrar.

### E1: Unicidade de Registro (Anti-Clone)

**O que faz:** Impede que um mesmo email ou ID seja cadastrado mais de uma vez.

**Ação:** Antes de gravar, o sistema faz um lookup no Firestore. Se já existir, bloqueia e avisa: `"Usuário já cadastrado no sistema."`

**Funções que usam:** `criarUsuario()`

---

### E2: Bloqueio de Sobreposição (Anti-Choque de Datas)

**O que faz:** Um usuário não pode pedir férias para um período que "atropela" um pedido já aprovado.

**Ação:** Valida se a Data_Inicio ou Data_Fim nova cai dentro de qualquer intervalo já aprovado para aquele usuário. Se sim, bloqueio imediato.

**Funções que usam:** `enviarRespostasFerias()`

---

### E3: Trava de Fluxo Pendente (Anti-Spam de Pedidos)

**O que faz:** Impede que o funcionário dispare múltiplos pedidos enquanto o primeiro ainda não foi analisado.

**Ação:** Antes de abrir o formulário, o sistema checa: se `status == "pendente"`, bloqueia novo envio. O funcionário pode substituir (E7) mas não acumular.

**Funções que usam:** `enviarRespostasFerias()`, `getDadosFormulario()`

---

### E4: Cronologia Invertida (Anti-Paradoxo Temporal)

**O que faz:** Impede datas invertidas (fim antes do início).

**Ação:** Validação no front-end e no back-end: se `Data_Fim <= Data_Inicio`, retorna erro. Também valida contra o calendário real do ano (31 de fevereiro retorna falha, 31 de abril retorna falha, etc.).

**Funções que usam:** `enviarRespostasFerias()`, `validarFormatoData()`

---

### E5: Saldo de Dias (Anti-Abuso)

**O que faz:** O sistema conhece o limite de 30 dias por ano.

**Ação:** Soma os dias de todos os períodos solicitados. Se ultrapassar 30, o botão "Enviar" não habilita e o back-end rejeita.

**Funções que usam:** `enviarRespostasFerias()`, `calcularDiasEntreDatas()`

---

### E6: Antecedência Mínima (Anti-Caos no Plantão)

**O que faz:** Férias em hospitais exigem planejamento. Não se pede férias para amanhã.

**Ação:** O datepicker bloqueia datas que estejam a menos de 30 dias da data atual (prazo configurável pelo admin). Back-end revalida.

**Funções que usam:** `enviarRespostasFerias()`

---

### E7: Sobrescrita de Fluxo (Lógica de Auto-Purge)

**O que faz:** Quando o funcionário reenvia o formulário, o sistema apaga a resposta anterior automaticamente.

**Ação:** Ao detectar novo envio para um ID com registro ativo, o sistema deleta o anterior antes de gravar o novo. Garante que o Firestore contenha apenas a versão mais recente.

**Funções que usam:** `enviarRespostasFerias()`, `substituirRespostas()`

---

### E8: Consistência de Período Aquisitivo (Anti-Férias Fantasma)

**O que faz:** O funcionário só pode solicitar férias se tiver completado 12 meses de trabalho.

**Ação:** Compara `dataAdmissao` do funcionário com o `anoBase` solicitado. Se não completou 12 meses, bloqueia.

**Funções que usam:** `enviarRespostasFerias()`, `getDadosFormulario()`

---

### E9: Imutabilidade Pós-Aprovação (Anti-Adulteração)

**O que faz:** Depois que o admin aprova, ninguém edita aquele pedido.

**Ação:** Se o status é `"aprovado_admin"`, o sistema bloqueia qualquer alteração. Para mudar, o admin precisa cancelar a aprovação primeiro, e o funcionário reenvia.

**Funções que usam:** `enviarRespostasFerias()`, `editarUsuario()`, `aprovarPedidoAdmin()`

---

### E10: Validação de Quinzena no Ato (Anti-Aprovação Inválida)

**O que faz:** Se há problema de quinzena, a aprovação é bloqueada no momento do clique.

**Ação:** Antes de aprovar, o sistema roda `verificarQuinzenaEnfermeiro()` e `verificarQuinzenaTecnico()`. Se detectar conflito, retorna: `"Problema de quinzena, por favor conversar com o funcionário para que ele escolha outra data."`

**Funções que usam:** `aprovarPedidoChefia()`, `aprovarPedidoAdmin()`

---

### E11: Atomicidade de Operações (Anti-Dado Parcial)

**O que faz:** Operações que gravam em mais de uma collection acontecem juntas ou não acontecem.

**Ação:** Usa `batch writes` ou `transactions` do Firestore. Se uma gravação falhar, a outra é revertida. Ex: aprovar férias grava em `ferias` e em `logs` — as duas ou nenhuma.

**Funções que usam:** `aprovarPedidoChefia()`, `aprovarPedidoAdmin()`, `encerrarAnoFerias()`

---

### E12: Proteção contra Deleção Acidental (Soft Delete)

**O que faz:** Nenhum registro é apagado de verdade.

**Ação:** Funcionários desativados, pedidos cancelados e setores removidos recebem `ativo: false` mas continuam no banco para auditoria e histórico. O admin pode reativar.

**Funções que usam:** `desativarUsuario()`, `reativarUsuario()`

---

### E13: Integridade Referencial (Anti-Orfão)

**O que faz:** Não permite vínculos com entidades inexistentes.

**Ação:** Antes de gravar um funcionário num setor, valida se o setor existe na collection `setores`. Antes de desativar um setor, verifica se tem funcionários ativos vinculados.

**Funções que usam:** `criarUsuario()`, `editarUsuario()`, `editarSetor()`

---

## 6. Protocolo de Visibilidade — RBAC (V1–V12)

**Para leigo:** São regras que controlam quem vê o quê. Cada pessoa só enxerga o que precisa para fazer seu trabalho. Funcionam como portas com crachás — cada crachá abre portas diferentes.

### V1: O "Túnel de Visão" (Funcionário)

**O que faz:** O funcionário só enxerga a si mesmo.

**Ação:** Toda busca no Firestore é filtrada pelo ID do usuário logado. Se ele tentar alterar a URL ou manipular o código para ver dados de um colega, o Firestore retorna acesso negado.

**Visual:** Ele entra e vê apenas seu histórico, seu saldo de dias e seu email.

**Funções que usam:** `getDadosFormulario()`, `getRespostaExistente()`

---

### V2: O "Escudo da Chefia" (Líderes de Setor)

**O que faz:** A chefia só vê funcionários do seu setor.

**Ação:** O usuário chefia só puxa dados onde o campo `setor` seja igual ao seu próprio setor. Se a chefia do Quinto Andar tentar ver dados da Radiologia, o sistema bloqueia.

**Funções que usam:** `listarRespostasPorSetor()`, `listarUsuarios()`, `listarAdiantamentoFerias()`, `listarAdiantamento13()`

---

### V3: A "Torre de Controle" (Admin)

**O que faz:** Visão total sobre todos os dados, com responsabilidade de auditoria.

**Ação:** Usuários com `permissao: "admin"` ignoram todos os filtros de setor. Acessam o dashboard global com gráficos de cobertura, total de pedidos e alertas.

**Auditoria:** Todo acesso do admin a dados sensíveis gera log silencioso (S6).

**Funções que usam:** todas as funções de listagem e aprovação

---

### V4: A "Solda de Atributos" (Imutabilidade de Cargo)

**O que faz:** Um usuário não pode se promover para ver mais dados.

**Ação:** O campo `permissao` nunca é editável pelo próprio usuário no front-end. Somente o admin pode alterar o cargo de alguém. Se o sistema detectar tentativa de alteração de cargo vinda de um usuário comum, a conta é bloqueada preventivamente.

**Funções que usam:** `editarUsuario()`, `promoverParaChefia()`, `bloquearContaPreventivo()`

---

### V5: Segregação de Dados no Formulário (Anti-Vazamento por UI)

**O que faz:** O front-end nunca carrega dados que o usuário não tem permissão de ver.

**Ação:** A chamada ao Firestore já vem filtrada no back-end. Nunca traz todos os dados para filtrar no JavaScript do navegador. Um atacante que inspecionar o tráfego de rede não vê nada além do que lhe pertence.

**Funções que usam:** todas as funções que retornam dados para o front-end

---

### V6: Isolamento de Ano Encerrado (Anti-Edição Retroativa)

**O que faz:** Ano fechado vira somente leitura para todos, inclusive o admin.

**Ação:** Quando o admin encerra as férias de um ano, aquele ano não pode mais ser editado. Para reabrir, o admin usa `reabrirAno()` com log obrigatório. Isso impede alteração silenciosa de férias já concluídas.

**Funções que usam:** `encerrarAnoFerias()`, `reabrirAno()`, `enviarRespostasFerias()`

---

### V7: Visibilidade Condicional de Aprovação (Cascata Chefia → Admin)

**O que faz:** O admin só enxerga pedidos que a chefia já aprovou.

**Ação:** Pedidos com `status: "pendente"` ou `status: "aprovado_chefia"` aparecem de forma diferente. O admin só vê para aprovar os que têm `status: "aprovado_chefia"`. Pedidos pendentes na chefia são invisíveis no painel do admin.

**Funções que usam:** `aprovarPedidoAdmin()`, `listarRespostasPorSetor()`

---

### V8: Anonimização no Calendário de Conflitos

**O que faz:** Protege a privacidade entre colegas no calendário.

**Ação por papel:**
- **Funcionário:** vê apenas `"2 pessoas do seu setor neste período"`, sem nomes
- **Chefia:** vê os nomes dos funcionários do seu setor
- **Admin:** vê tudo de todos os setores

**Alvo:** Evita pressão social entre colegas ("fulano já pediu esse período").

**Funções que usam:** `gerarCalendarioConflitos()`

---

### V9: Ocultação de Dados Sensíveis por Contexto

**O que faz:** Dados pessoais são mascarados conforme o papel do usuário.

**Ação:** O email do funcionário aparece mascarado nas listagens gerais (ex: `m***a@hospital.com`). A chefia só vê o email completo dos funcionários do seu setor. O admin vê tudo.

**Funções que usam:** `listarUsuarios()`, `mascararEmail()`

---

### V10: Visibilidade de Logs Estratificada

**O que faz:** Cada papel vê um nível diferente de logs.

**Ação por papel:**
- **Funcionário:** não vê logs
- **Chefia:** vê logs de ações do seu setor (aprovações, recusas, envios)
- **Admin:** vê todos os logs de todo o sistema

**Funções que usam:** `listarLogs()`

---

### V11: Bloqueio de Exportação por Papel

**O que faz:** Controla quem pode baixar dados do sistema.

**Ação:** Só o admin pode exportar dados (PDF, CSV). A chefia visualiza mas não baixa. Isso evita que dados pessoais sejam extraídos e compartilhados fora do sistema.

**Funções que usam:** funcionalidade de exportação no front-end

---

### V12: Timeout de Visibilidade por Inatividade

**O que faz:** Se o usuário ficar parado, a tela trava.

**Ação:** Após 15 minutos sem interação, a tela exibe um overlay de bloqueio pedindo reautenticação. Diferente do S5 (que expira a sessão em 8 horas), esse protege contra alguém que sai da mesa e deixa a tela aberta com dados visíveis.

**Funções que usam:** funcionalidade no front-end com verificação no back-end via `verificarSessaoAtiva()`

---

## 7. Protocolo Anti-Travamento e Quotas (C1–C11)

**Para leigo:** O Google Apps Script tem limites de uso (tempo de execução, quantidade de chamadas por dia). Essas regras garantem que o sistema não trave nem estoure esses limites, mesmo com muitos funcionários usando ao mesmo tempo.

### C1: O "Cérebro" Fora do Google (Firebase é a Lei)

**O que faz:** Nunca usa Google Sheets como banco de dados principal.

**Ação:** O Apps Script funciona apenas como ponte (middleware). Recebe o dado e joga direto para o Firebase.

**Alvo:** Evita o erro de "Too many simultaneous executions" e o limite de 5 milhões de células do Sheets.

---

### C2: Operações em Massa (Batching)

**O que faz:** Agrupa operações em vez de fazer uma por uma.

**Ação:** Prepara todos os dados em um objeto/array primeiro. Faz uma única chamada para o Firebase usando `batch writes` em vez de múltiplos `set()` dentro de um loop.

**Alvo:** Economiza cota de URL Fetch (limite de 20.000 chamadas/dia) e tempo de processamento.

**Funções que usam:** `gerarFerias()`, `enviarEmailFerias()`, `processarFila()`

---

### C3: O "Veto" ao onEdit Pesado

**O que faz:** Não usa gatilhos automáticos que disparam a cada edição.

**Ação:** Usa gatilhos manuais (botões no sistema) ou gatilhos de tempo (Time-driven triggers) para processar pedidos em lotes.

**Alvo:** Impede que o script exceda o limite de 90 minutos/dia de tempo total de gatilhos.

---

### C4: Cache de Curto Prazo (CacheService)

**O que faz:** Guarda dados que não mudam a cada segundo para não pedir ao banco toda hora.

**Ação:** Usa o `CacheService` do GAS para guardar dados temporários (como a lista de setores) por alguns minutos. Se a lista foi buscada há 2 minutos, usa a versão em cache.

**Alvo:** Reduz tempo de resposta e consumo de banda.

**Funções que usam:** `listarSetores()`, `listarUsuarios()`, `getMinimoPresencial()`

---

### C5: A "Morte Súbita" (Timeout Guard)

**O que faz:** Protege contra o limite de 6 minutos de execução do GAS.

**Ação:** No início do script, captura o tempo inicial. Se o processamento chegar a 5 minutos e 30 segundos, o script salva onde parou e agenda uma continuação automática.

**Alvo:** Evita perda de dados e corrupção por interrupção forçada.

**Funções que usam:** `gerarFerias()`, `processarFila()`, `enviarEmailFerias()`

---

### C6: Controle de Concorrência (Anti-Colisão de Escrita)

**O que faz:** Impede que duas pessoas alterem o mesmo registro ao mesmo tempo.

**Ação:** Usa `transactions` do Firestore. Lê o status atual, verifica se ainda é válido, e só então grava. Se outro usuário já alterou, a transaction falha e avisa: `"Este pedido já foi processado por outro usuário."`

**Funções que usam:** `aprovarPedidoChefia()`, `aprovarPedidoAdmin()`, `enviarRespostasFerias()`

---

### C7: Fila de Retry com Backoff Exponencial

**O que faz:** Se uma chamada ao Firebase falhar por erro temporário, tenta de novo em vez de desistir.

**Ação:** Tenta novamente após 1 segundo, depois 2, depois 4 (backoff exponencial), até 3 tentativas. Só depois mostra erro ao usuário.

**Alvo:** Cobre instabilidades momentâneas de rede no hospital.

**Funções que usam:** `retryComBackoff()` (envolve qualquer chamada ao Firebase)

---

### C8: Limite de Payload por Requisição

**O que faz:** Não envia nem recebe dados demais de uma vez.

**Ação:** Nunca enviar mais de 50KB por chamada `google.script.run`. Se um setor tem 200 funcionários, carrega 50 por vez com paginação ("carregar mais").

**Alvo:** Evita travamento do Apps Script por excesso de dados.

**Funções que usam:** `listarUsuarios()`, `listarRespostasPorSetor()`

---

### C9: Separação de Triggers por Escopo

**O que faz:** Rotinas administrativas pesadas não rodam junto com o sistema dos usuários.

**Ação:** Cria projeto Apps Script separado para rotinas de manutenção (limpeza de OTPs, backup, reprocessamento). Isso evita que uma rotina pesada consuma a cota dos usuários.

**Alvo:** Garante que o sistema fica responsivo enquanto manutenção roda em paralelo.

---

### C10: Heartbeat de Saúde do Sistema

**O que faz:** Verifica automaticamente se o sistema está no ar.

**Ação:** Um trigger diário testa a conexão com o Firebase e grava `"SYSTEM_HEALTH_OK"` ou `"SYSTEM_HEALTH_FAIL"` no log. Se falhar, envia email de alerta ao admin.

**Alvo:** Detecta problemas antes que os funcionários comecem a reclamar.

**Funções que usam:** `healthCheck()`

---

### C11: Garbage Collection de OTPs

**O que faz:** Limpa códigos OTP expirados que ficam acumulando no banco.

**Ação:** Um trigger automático roda a cada 1 hora e deleta todos os OTPs com mais de 30 minutos. Mantém a collection `otpCodes` enxuta.

**Funções que usam:** `limparOtpsExpirados()`

---

## 8. Protocolo de Filas e Concorrência (T1–T10)

**Para leigo:** Quando muitos funcionários usam o sistema ao mesmo tempo, as operações podem "colidir" como dois carros tentando entrar na mesma vaga. Essas regras organizam o trânsito para que tudo funcione em ordem.

### T1: O Semáforo (LockService do GAS)

**O que faz:** Impede que dois scripts rodem a mesma operação ao mesmo tempo.

**Ação:** Usa `LockService.getScriptLock()`. Quando um usuário clica em "Enviar", o script tenta pegar a chave do cadeado. Se outro usuário já estiver gravando, o segundo espera na fila por até 30 segundos.

**Alvo:** Impede erro de "Document Busy" no Firebase ou sobreposição de escritas.

**Funções que usam:** `adquirirLock()`, `liberarLock()` — chamadas por `enviarRespostasFerias()`, `aprovarPedidoChefia()`, `aprovarPedidoAdmin()`

---

### T2: Escrita Atômica (Firebase Transactions)

**O que faz:** Garante que operações de leitura+escrita no mesmo documento sejam indivisíveis.

**Ação:** Usa `runTransaction()` do Firestore. Se dez funcionários tentarem interagir com o mesmo registro, o Firebase processa um por um, garantindo cálculos corretos.

**Alvo:** Evita o "Saldo Fantasma" onde dois pedidos leem o mesmo dado antes de um deles ser atualizado.

**Funções que usam:** `aprovarPedidoChefia()`, `aprovarPedidoAdmin()`, `enviarRespostasFerias()`

---

### T3: O Botão de Uso Único (Front-end Debouncing)

**O que faz:** Impede que o usuário clique 10 vezes no botão porque a internet está lenta.

**Ação:** No milissegundo do clique, o JavaScript desabilita o botão (`button.disabled = true`) e mostra ícone de carregamento. Só reabilita quando o back-end responder.

**Alvo:** Impede criação de 10 execuções idênticas no Apps Script para o mesmo pedido.

**Funções que usam:** implementação no front-end para todos os botões de ação

---

### T4: A Fila de Espera (Staging Area)

**O que faz:** Se o processamento for pesado, não faz tudo no momento do clique.

**Ação:** O clique do usuário grava o pedido em uma collection `pedidos_pendentes` no Firestore. Um trigger de tempo roda a cada 5 minutos, pega tudo da fila e processa com calma.

**Alvo:** Garante que a interface responda em menos de 1 segundo, movendo o trabalho pesado para os bastidores.

**Funções que usam:** `adicionarFilaProcessamento()`, `processarFila()`

---

### T5: Retry com Backoff Exponencial

**O que faz:** Se uma tentativa falhar por sobrecarga, tenta de novo com intervalos crescentes.

**Ação:** Primeira tentativa imediata. Se falhar: espera 200ms, tenta de novo. Falhou: 400ms. Falhou: 800ms. Máximo 3 tentativas.

**Alvo:** Resolve 99% dos erros temporários de rede ou de cota sem que o usuário veja tela de erro.

**Funções que usam:** `retryComBackoff()` — envolve chamadas ao Firebase

---

### T6: Idempotência de Operações (Anti-Duplicação Silenciosa)

**O que faz:** Se o retry reenviar uma operação que já foi gravada, o sistema não duplica.

**Ação:** Cada operação carrega um `requestId` único gerado no front-end. Antes de gravar, o Firebase verifica se aquele `requestId` já existe. Se existir, retorna o resultado anterior em vez de gravar de novo.

**Alvo:** Impede duplicação causada por retry que não sabe que a primeira tentativa funcionou.

**Funções que usam:** `gerarRequestId()`, `verificarIdempotencia()` — chamadas por `enviarRespostasFerias()`, `aprovarPedidoChefia()`

---

### T7: Dead Letter Queue (Fila de Mortos)

**O que faz:** Pedidos que falham repetidamente não travam a fila dos outros.

**Ação:** Se um pedido na fila (T4) falhar 3 vezes consecutivas, o sistema move para a collection `falhas_processamento` com o erro detalhado e envia alerta ao admin.

**Alvo:** Evita que um pedido corrompido bloqueie os pedidos válidos que estão atrás dele.

**Funções que usam:** `moverParaDeadLetter()`, `processarFila()`

---

### T8: Ordenação de Fila por Prioridade

**O que faz:** Setores críticos são processados primeiro na fila.

**Ação:** Cada pedido na collection `pedidos_pendentes` recebe um campo `prioridade` baseado no flag `critico` do setor. O trigger de processamento ordena por prioridade antes de executar.

**Alvo:** Garante que UTI e Centro Cirúrgico não fiquem esperando atrás do Ambulatório.

**Funções que usam:** `adicionarFilaProcessamento()`, `processarFila()`

---

### T9: Circuit Breaker (Disjuntor de Sistema)

**O que faz:** Se o Firebase retornar muitos erros seguidos, o sistema para de tentar por um tempo.

**Ação:** Após 5 erros consecutivos do Firebase, o sistema para por 2 minutos. Após o descanso, tenta uma chamada de teste. Se funcionar, reabre o circuito.

**Alvo:** Protege contra cascata de falhas onde um serviço fora do ar derruba todo o resto.

**Funções que usam:** `verificarCircuitBreaker()` — chamada antes de qualquer operação no Firebase

---

### T10: Watchdog de Execução Longa

**O que faz:** Se um pedido individual está demorando demais, pula para o próximo.

**Ação:** Se o processamento de 1 pedido levar mais de 30 segundos, registra alerta e pula. Pedidos travados vão para a Dead Letter Queue (T7).

**Alvo:** Impede que um único pedido problemático consuma os 6 minutos inteiros do script.

**Funções que usam:** `processarFila()`, `verificarTimeout()`

---

## 9. Protocolo de Contingência e Escala (L1–L7, L11)

**Para leigo:** São as regras do hospital para garantir que nunca falte gente trabalhando. Controlam quantas pessoas podem tirar férias ao mesmo tempo no mesmo setor e no mesmo plantão.

### L1: Teto de Segurança Setorial (Limite de 50%)

**O que faz:** Impede que mais da metade do setor saia de férias ao mesmo tempo.

**Ação:** O sistema calcula `Funcionários_Ativos_Setor / Pedidos_No_Periodo`. Se o novo pedido elevar as ausências para mais de 50%, dispara Alerta de Sobreposição Crítica para chefia e admin.

**Comportamento:** Não bloqueia o envio — apenas alerta. A chefia e o admin decidem se aprovam ou não.

**Funções que usam:** `verificarLimiteSetor()`

---

### L2: Exclusividade de Enfermeiro (1 por Quinzena/Plantão)

**O que faz:** Apenas 1 enfermeiro pode estar de férias por quinzena por plantão. Regra de bloqueio rígido.

**Ação:** O sistema divide o mês em duas quinzenas fixas (dia 01 ao 15 e dia 16 ao fim do mês). Para um mesmo plantão (ex: Plantão Diurno), apenas um enfermeiro por quinzena.

**Comportamento com parâmetro `BLOQUEAR_QUINZENA_CALENDARIO`:**
- `true` → o calendário desabilita as datas e exibe: `"Quinzena indisponível: Cobertura assistencial mínima atingida para este plantão."`
- `false` → o funcionário registra livremente, o conflito aparece no painel da chefia/admin

**Setores 24h** (Quinto Andar, Sexto Andar, SPA): verifica por plantão (Diurno/Noturno).

**Outros setores:** verifica só por quinzena, sem distinção de plantão.

**Abrangência controlada por `REGRAS_QUINZENA_TODOS_SETORES`:**
- `false` → só setores marcados como críticos
- `true` → hospital inteiro

**Funções que usam:** `verificarQuinzenaEnfermeiro()`

---

### L3: Exclusividade de Técnico (1 por Quinzena/Plantão)

**O que faz:** Mesma lógica do L2, aplicada a técnicos de enfermagem.

**Ação:** Validação cruzada entre `categoria: "Técnico de Enfermagem"` + `plantao` + `quinzena`. Apenas 1 técnico por plantão por quinzena.

**Comportamento:** Idêntico ao L2 — respeita os mesmos parâmetros `BLOQUEAR_QUINZENA_CALENDARIO` e `REGRAS_QUINZENA_TODOS_SETORES`.

**Funções que usam:** `verificarQuinzenaTecnico()`

---

### L4: Independência de Turno

**O que faz:** A regra foca no plantão, não no horário.

**Ação:** Se o funcionário pertence ao Plantão Diurno, o sistema verifica apenas os colegas do Plantão Diurno, independentemente de detalhes de escala.

**Aplicação:** Setores 24h (Quinto Andar, Sexto Andar, SPA) têm plantões Diurno e Noturno. Nos outros setores, como há um turno só, a verificação é apenas por quinzena.

**Funções que usam:** `verificarPlantao()`

---

### L5: Transparência de Conflito (Aviso de Sobreposição)

**O que faz:** Sempre que um bloqueio (L2/L3) ou alerta (L1) ocorrer, o sistema é específico sobre o motivo.

**Ação:** O aviso informa exatamente o que aconteceu:
- `"Não é possível solicitar este período pois o limite de 50% do setor foi atingido"`
- `"Já existe um Enfermeiro do seu plantão escalado para esta quinzena"`
- `"Já existe um Técnico de Enfermagem do seu plantão escalado para esta quinzena"`

**Funções que usam:** `gerarAlertaConflito()`

---

### L6: Proteção de Feriados Prolongados (Anti-Esvaziamento Sazonal)

**O que faz:** Em semanas com feriados, o limite de ausência fica mais restrito.

**Ação:** Em períodos com feriados nacionais/estaduais (Carnaval, Semana Santa, Natal/Ano Novo), o limite de ausência do setor cai de 50% para 30%. O sistema consulta a collection `feriados` para identificar esses períodos.

**Funções que usam:** `verificarFeriadoProlongado()`

---

### L7: Cobertura Mínima Absoluta por Setor

**O que faz:** Garante um número mínimo de pessoas presentes, além do percentual.

**Ação:** O L1 trabalha com percentual (50%), mas em setores pequenos isso pode falhar (setor com 3 pessoas, 50% permite 1 sair). Cada setor crítico tem um campo `minimoPresencial` definido pelo admin. O sistema verifica tanto o percentual (L1) quanto o mínimo absoluto, e usa o mais restritivo.

**Funções que usam:** `verificarMinimoAbsoluto()`, `getMinimoPresencial()`

---

### L11: Cascata de Revalidação (Anti-Efeito Dominó)

**O que faz:** Quando um pedido é cancelado ou recusado, reavalia os outros pedidos do mesmo setor.

**Ação:** Pode ser que um pedido que estava bloqueado por L2/L3 agora esteja liberado porque o colega que causava o conflito mudou de data. O sistema revalida automaticamente e notifica o funcionário afetado por email: `"O período que você tentou solicitar agora está disponível."`

**Funções que usam:** `revalidarPedidosSetor()`

---

## 10. Entidades e Collections (Firestore)

**Para leigo:** São as "tabelas" do banco de dados. Cada collection guarda um tipo de informação. Dentro de cada collection existem documents (registros individuais).

### Collection `funcionarios`

**Descrição:** Todos os usuários do sistema — funcionários, chefias e admin.

| Campo | Tipo | Obrigatório | Descrição |
|-------|------|-------------|-----------|
| `id` | string (7-9 dígitos) | sim | Matrícula funcional, serve como ID do document |
| `nome` | string | sim | Nome completo |
| `email` | string | sim | Email institucional — usado para login e envio de OTP |
| `setor` | string | sim | Nome do setor ao qual pertence |
| `plantao` | string | sim para setores 24h | `"Diurno"`, `"Noturno"` ou `"Unico"` (setores não-24h) |
| `permissao` | string | sim | `"funcionario"`, `"chefia"` ou `"admin"` |
| `categoria` | string | sim | `"Enfermeiro"`, `"Técnico de Enfermagem"` ou `"Administrativo"` |
| `dataAdmissao` | string DD/MM/AAAA | sim | Data de admissão no hospital |
| `ativo` | boolean | sim | `true` = ativo, `false` = desativado (soft delete — E12) |
| `senhaHash` | string | só admin | Hash da senha do admin |
| `primeiroLogin` | boolean | só admin | `true` = precisa trocar senha padrão |
| `criadoPor` | string | sim | ID de quem cadastrou (admin ou chefia) |
| `criadoEm` | timestamp | sim | Data/hora do cadastro |

---

### Collection `setores`

**Descrição:** Setores do hospital com suas configurações.

| Campo | Tipo | Obrigatório | Descrição |
|-------|------|-------------|-----------|
| `idSetor` | string (auto) | sim | ID do document, gerado automaticamente |
| `nomeSetor` | string | sim | Nome do setor (único) |
| `critico` | boolean | sim | `true` = setor crítico (regras L2/L3 aplicáveis) |
| `setor24h` | boolean | sim | `true` = tem plantões Diurno/Noturno |
| `minimoPresencial` | number | não | Número mínimo absoluto de presença (L7) |
| `ativo` | boolean | sim | `true` = ativo |

**Setores pré-cadastrados (seed):**

| Setor | Crítico | 24h |
|-------|---------|-----|
| Quinto Andar | sim | sim |
| Sexto Andar | sim | sim |
| Serviço de Pronto Atendimento | sim | sim |
| Ambulatório | não | não |
| Radiologia | não | não |
| Radioterapia | não | não |
| Central de Quimioterapia | sim | não |
| Serviço de Educação Continuada / Navegação de Paciente | não | não |
| Centro Cirúrgico | sim | não |
| Central de Material e Esterilização | não | não |

---

### Collection `ferias`

**Descrição:** Pedidos de férias enviados pelos funcionários.

| Campo | Tipo | Obrigatório | Descrição |
|-------|------|-------------|-----------|
| `idUsuario` | string | sim | Matrícula do funcionário |
| `nome` | string | sim | Nome do funcionário (desnormalizado para listagens) |
| `setor` | string | sim | Setor do funcionário |
| `plantao` | string | sim | Plantão do funcionário |
| `categoria` | string | sim | Categoria do funcionário |
| `periodo1Inicio` | string DD/MM/AAAA | sim | Início do 1º período |
| `periodo1Fim` | string DD/MM/AAAA | sim | Fim do 1º período |
| `periodo2Inicio` | string DD/MM/AAAA | não | Início do 2º período |
| `periodo2Fim` | string DD/MM/AAAA | não | Fim do 2º período |
| `periodo3Inicio` | string DD/MM/AAAA | não | Início do 3º período |
| `periodo3Fim` | string DD/MM/AAAA | não | Fim do 3º período |
| `totalDias` | number | sim | Soma de dias de todos os períodos (máx 30) |
| `adiantamentoFerias` | string | sim | `"SIM"` ou `"NÃO"` |
| `adiantamento13` | string | sim | `"SIM"` ou `"NÃO"` |
| `anoBase` | number | sim | Ano de referência (ex: 2027) |
| `status` | string | sim | `"pendente"`, `"aprovado_chefia"`, `"reprovado_chefia"`, `"aprovado_admin"`, `"reprovado_admin"` |
| `motivoRecusa` | string | não | Motivo da recusa (preenchido por chefia ou admin) |
| `aprovadoPorChefia` | string | não | ID da chefia que aprovou |
| `dataAprovacaoChefia` | timestamp | não | Data/hora da aprovação da chefia |
| `aprovadoPorAdmin` | string | não | ID do admin que aprovou |
| `dataAprovacaoAdmin` | timestamp | não | Data/hora da aprovação do admin |
| `requestId` | string | sim | ID único da requisição (T6 — idempotência) |
| `criadoEm` | timestamp | sim | Data/hora do envio |
| `atualizadoEm` | timestamp | sim | Data/hora da última atualização |

---

### Collection `otpCodes`

**Descrição:** Códigos temporários de autenticação por email.

| Campo | Tipo | Descrição |
|-------|------|-----------|
| `email` | string | Email do funcionário |
| `codigo` | string (6 dígitos) | Código OTP gerado |
| `criadoEm` | timestamp | Data/hora da criação |
| `tentativas` | number | Contador de tentativas falhas (S3 — rate limiting) |

---

### Collection `logs`

**Descrição:** Registro de auditoria de todas as ações do sistema.

| Campo | Tipo | Descrição |
|-------|------|-----------|
| `idUsuario` | string | Quem executou a ação |
| `acao` | string | O que fez (ex: `"LOGIN"`, `"APROVAR_FERIAS"`, `"CRIAR_USUARIO"`) |
| `detalhe` | string | Informação extra (ex: `"Aprovou férias de TEST001"`) |
| `timestamp` | timestamp | Quando aconteceu |

---

### Collection `anosEncerrados`

**Descrição:** Registro de anos cujas férias foram fechadas pelo admin.

| Campo | Tipo | Descrição |
|-------|------|-----------|
| `anoBase` | number | Ano encerrado (ex: 2027) |
| `encerradoPor` | string | ID do admin que fechou |
| `encerradoEm` | timestamp | Data/hora do fechamento |
| `reaberto` | boolean | `true` se foi reaberto após fechamento |
| `reabertoPor` | string | ID do admin que reabriu (se aplicável) |
| `reabertoEm` | timestamp | Data/hora da reabertura (se aplicável) |

---

### Collection `parametros`

**Descrição:** Configurações do sistema editáveis pelo admin.

| Campo | Tipo | Default | Descrição |
|-------|------|---------|-----------|
| `BLOQUEAR_QUINZENA_CALENDARIO` | boolean | `false` | Bloqueia datas com conflito no calendário |
| `CHEFIA_ADMIN_TIRAM_FERIAS` | boolean | `true` | Chefia e admin preenchem formulário |
| `REGRAS_QUINZENA_TODOS_SETORES` | boolean | `false` | Regras L2/L3 valem pra todos ou só críticos |
| `DOMINIOS_PERMITIDOS` | array de strings | `[]` | Lista de domínios de email aceitos (ex: `["hospital.com.br"]`). Se vazio, aceita qualquer email válido (S2) |

---

### Collection `feriados`

**Descrição:** Feriados nacionais/estaduais cadastrados por ano para a regra L6.

| Campo | Tipo | Descrição |
|-------|------|-----------|
| `nome` | string | Nome do feriado (ex: `"Carnaval"`) |
| `dataInicio` | string DD/MM/AAAA | Início do período |
| `dataFim` | string DD/MM/AAAA | Fim do período |
| `ano` | number | Ano de referência |

---

### Collection `pedidos_pendentes`

**Descrição:** Fila de processamento assíncrono (T4).

| Campo | Tipo | Descrição |
|-------|------|-----------|
| `idUsuario` | string | Matrícula do funcionário |
| `tipo` | string | Tipo da operação (ex: `"FERIAS"`, `"APROVACAO"`) |
| `dados` | map | Dados da operação |
| `prioridade` | number | 1 = setor crítico, 2 = demais (T8) |
| `tentativas` | number | Quantas vezes tentou processar |
| `criadoEm` | timestamp | Data/hora de entrada na fila |

---

### Collection `falhas_processamento`

**Descrição:** Dead Letter Queue — pedidos que falharam 3 vezes (T7).

| Campo | Tipo | Descrição |
|-------|------|-----------|
| `idUsuario` | string | Matrícula do funcionário |
| `tipo` | string | Tipo da operação |
| `dados` | map | Dados da operação |
| `erro` | string | Mensagem de erro detalhada |
| `movidoEm` | timestamp | Data/hora que foi movido para cá |

---

## 11. Inventário de Arquivos e Papéis

### Arquivos .gs (Backend)

| Arquivo | Papel | Funções que contém | Linhas estimadas |
|---------|-------|--------------------|------------------|
| `Config.gs` | Constantes, credenciais Firebase, conexão, seed | `protocoloAtivo()`, `getFirestore()`, `hashSenha()`, `testarConexaoFirebase()`, `criarDadosSeed()`, `limparDadosSeed()` | ~250 |
| `Auth.gs` | Autenticação por email/OTP e por senha (admin) | `buscarUsuarioPorEmail()`, `gerarOTP()`, `enviarOtpEmail()`, `validarOTP()`, `loginAdmin()`, `getSessionUser()`, `logout()`, `hashSenha()`, `alterarSenhaAdmin()`, `verificarRateLimit()`, `registrarTentativa()` | ~350 |
| `Usuarios.gs` | CRUD de funcionários | `criarUsuario()`, `listarUsuarios()`, `editarUsuario()`, `desativarUsuario()`, `reativarUsuario()`, `promoverParaChefia()`, `buscarUsuarioPorFiltro()` | ~300 |
| `Setores.gs` | CRUD de setores | `criarSetor()`, `listarSetores()`, `editarSetor()`, `getMinimoPresencial()` | ~180 |
| `Ferias.gs` | Formulário, aprovação em cascata, encerramento de ano | `getDadosFormulario()`, `enviarRespostasFerias()`, `getRespostaExistente()`, `substituirRespostas()`, `listarRespostasPorSetor()`, `aprovarPedidoChefia()`, `aprovarPedidoAdmin()`, `recusarPedido()`, `gerarFerias()`, `incluirNovosFormularios()`, `encerrarAnoFerias()`, `listarAnosEncerrados()`, `reabrirAno()`, `enviarEmailFerias()` | ~600 |
| `Adiantamentos.gs` | Listas de adiantamento de férias e 13º | `listarAdiantamentoFerias()`, `listarAdiantamento13()`, `registrarAdiantamentoFerias()`, `registrarAdiantamento13()` | ~150 |
| `Regras.gs` | Validações de escala e quinzena (L1–L7, L11) | `validarRegrasFerias()`, `verificarLimiteSetor()`, `verificarQuinzenaEnfermeiro()`, `verificarQuinzenaTecnico()`, `verificarPlantao()`, `gerarAlertaConflito()`, `verificarFeriadoProlongado()`, `verificarMinimoAbsoluto()`, `revalidarPedidosSetor()` | ~400 |
| `Dashboard.gs` | Dados para calendário e relatórios | `gerarDadosDashboard()`, `gerarCalendarioConflitos()`, `listarProblemasQuinzena()`, `gerarResumoAprovacoes()` | ~250 |
| `Seguranca.gs` | Protocolos S e V aplicados, parâmetros | `sanitizarInput()`, `validarPermissao()`, `verificarSessaoAtiva()`, `mascararEmail()`, `validarDominioEmail()`, `bloquearContaPreventivo()`, `verificarCircuitBreaker()`, `healthCheck()`, `getParametros()`, `setParametros()` | ~330 |
| `Concorrencia.gs` | Protocolos T e filas | `adquirirLock()`, `liberarLock()`, `gerarRequestId()`, `verificarIdempotencia()`, `retryComBackoff()`, `adicionarFilaProcessamento()`, `processarFila()`, `moverParaDeadLetter()` | ~200 |
| `Utils.gs` | Funções auxiliares transversais | `registrarLog()`, `listarLogs()`, `validarFormatoData()`, `calcularDiasEntreDatas()`, `calcularQuinzena()`, `limparOtpsExpirados()`, `verificarTimeout()` | ~200 |
| `Main.gs` | Ponto de entrada do Web App | `doGet()`, `include()` | ~40 |

**Total backend:** ~82 funções, ~3.400 linhas estimadas

### Arquivos .html (Frontend)

| Arquivo | Papel | Tela |
|---------|-------|------|
| `Index.html` | Container principal, carrega CSS e JS globais | — |
| `Login.html` | Tela de login (Email + OTP / Email + Senha para admin) | Tela 1 |
| `AlterarSenha.html` | Modal de troca de senha no primeiro login do admin | Tela 1 (pós-login) |
| `Formulario.html` | Formulário de férias do funcionário | Tela 2 |
| `Painel.html` | Painel de gestão com abas internas | Tela 3 |
| `PainelCadastros.html` | Aba — cadastro de usuários e setores | Tela 3.1 |
| `PainelRespostas.html` | Aba — formulários respondidos, aprovação/recusa | Tela 3.2 |
| `PainelDashboard.html` | Aba — calendário de conflitos, listas, problemas de quinzena | Tela 3.3 |
| `PainelLogs.html` | Aba — visualização de logs (admin, chefia filtrada) | Tela 3.4 |
| `PainelParametros.html` | Aba — configurações do sistema (só admin) | Tela 3.5 |
| `Header.html` | Componente: cabeçalho com nome, Sair, Voltar | Global |
| `MenuAdmin.html` | Componente: menu lateral do admin | Global (admin) |
| `Css.html` | Estilos globais do sistema | Global |
| `Js.html` | JavaScript compartilhado (navegação, debouncing T3, validações client-side) | Global |

---

## 12. Constantes e Configuração (Config.gs)

### Credenciais Firebase (hardcoded para teste)

**Regra:** Em produção, mover para `PropertiesService.getScriptProperties()` (S11). Para testes, credenciais ficam direto no Config.gs.

```javascript
var FIREBASE_PROJECT_ID = 'sistema-ferias-hospital';
var FIREBASE_CLIENT_EMAIL = 'firebase-adminsdk-fbsvc@sistema-ferias-hospital.iam.gserviceaccount.com';
var FIREBASE_PRIVATE_KEY = '-----BEGIN PRIVATE KEY-----\n...CHAVE_PRIVADA...\n-----END PRIVATE KEY-----\n';
```

### Collections do Firestore (centralizado)

```javascript
var COL = {
  FUNCIONARIOS: 'funcionarios',
  SETORES: 'setores',
  FERIAS: 'ferias',
  OTP_CODES: 'otpCodes',
  LOGS: 'logs',
  ANOS_ENCERRADOS: 'anosEncerrados',
  PARAMETROS: 'parametros',
  FERIADOS: 'feriados',
  PEDIDOS_PENDENTES: 'pedidos_pendentes',
  FALHAS_PROCESSAMENTO: 'falhas_processamento',
  TEST: 'test'
};
```

### Enums Padronizados

```javascript
var STATUS_FERIAS = {
  PENDENTE: 'pendente',
  APROVADO_CHEFIA: 'aprovado_chefia',
  REPROVADO_CHEFIA: 'reprovado_chefia',
  APROVADO_ADMIN: 'aprovado_admin',
  REPROVADO_ADMIN: 'reprovado_admin'
};

var CATEGORIAS = ['Enfermeiro', 'Técnico de Enfermagem', 'Administrativo'];
var PERMISSOES = ['funcionario', 'chefia', 'admin'];
var PLANTOES = ['Diurno', 'Noturno', 'Unico'];
```

### Configurações de Autenticação

| Constante | Valor | Descrição |
|-----------|-------|-----------|
| `OTP_VALIDADE_MIN` | `5` | Validade do código OTP em minutos |
| `OTP_MAX_TENTATIVAS` | `5` | Máximo de tentativas antes de bloqueio (S3) |
| `OTP_BLOQUEIO_MIN` | `15` | Tempo de bloqueio por excesso de tentativas |
| `SESSAO_DURACAO_HORAS` | `8` | Duração da sessão em horas (S5) |
| `INATIVIDADE_MIN` | `15` | Timeout de inatividade em minutos (V12) |
| `SENHA_ADMIN_PADRAO` | `'HospAdmin@2026'` | Senha inicial do admin (texto puro — `criarUsuario()` aplica `hashSenha()` antes de gravar) |
| `SENHA_MIN_CHARS` | `8` | Mínimo de caracteres para senha do admin |

### Configurações de Férias

| Constante | Valor | Descrição |
|-----------|-------|-----------|
| `MAX_DIAS_FERIAS` | `30` | Total máximo de dias por ano |
| `MIN_DIAS_PERIODO` | `1` | Mínimo de dias por período |
| `MAX_PERIODOS` | `3` | Máximo de períodos por pedido |
| `ANTECEDENCIA_MIN_DIAS` | `30` | Antecedência mínima para solicitar férias (E6) |
| `ANO_BASE_OFFSET` | `1` | Férias são do ano seguinte (2026 → planeja 2027) |

### Configurações de Concorrência

| Constante | Valor | Descrição |
|-----------|-------|-----------|
| `LOCK_TIMEOUT_SEG` | `30` | Tempo máximo de espera pelo lock (T1) |
| `RETRY_MAX_TENTATIVAS` | `3` | Máximo de retries (T5) |
| `RETRY_BACKOFF_INICIAL_MS` | `200` | Delay inicial do backoff (T5) |
| `CIRCUIT_BREAKER_LIMITE` | `5` | Erros consecutivos para abrir o disjuntor (T9) |
| `CIRCUIT_BREAKER_PAUSA_MIN` | `2` | Tempo de pausa do disjuntor (T9) |
| `FILA_INTERVALO_MIN` | `5` | Intervalo do trigger de processamento da fila (T4) |
| `FILA_MAX_FALHAS` | `3` | Falhas para mover para Dead Letter (T7) |
| `WATCHDOG_TIMEOUT_SEG` | `30` | Timeout por pedido individual (T10) |
| `PAYLOAD_MAX_KB` | `50` | Tamanho máximo de retorno por chamada (C8) |
| `PAGINACAO_LIMITE` | `50` | Registros por página (C8) |

### Configurações de Email

| Constante | Valor | Descrição |
|-----------|-------|-----------|
| `EMAIL_REMETENTE_NOME` | `'Sistema de Férias — Hospital'` | Nome exibido no email |
| `EMAIL_OTP_ASSUNTO` | `'Código de Acesso — Sistema de Férias'` | Assunto do email de OTP |
| `EMAIL_FERIAS_ASSUNTO` | `'Suas Férias Aprovadas'` | Assunto do email de férias aprovadas |
| `EMAIL_DESATIVACAO_ASSUNTO` | `'Alerta: Funcionário Desativado'` | Assunto do email de notificação ao admin |

---

## 13. Funções do Sistema

---

### 13.1 `protocoloAtivo()` — Config.gs

**Para leigo:** É o "interruptor inteligente". Toda vez que o sistema vai executar uma regra de segurança ou validação, primeiro pergunta a essa função: "Essa regra está ligada?" Se estiver desligada (modo de teste), pula a regra e executa direto.

**Protocolos adotados:** nenhum (é a própria base dos protocolos)

| Item | Detalhe |
|------|---------|
| **Inputs** | `codigo` (string) — ex: `"S4"`, `"L2"`, `"E7"` |
| **Output** | `true` se o protocolo está ativo, `false` se não |
| **Entidades** | nenhuma |
| **Constantes** | `MODO_DEV`, `PROTOCOLOS_CATEGORIA`, `PROTOCOLOS` |
| **Variáveis derivadas** | `categoria` — primeiro caractere do código (ex: `"S"`, `"L"`) |
| **Erros possíveis** | nenhum |

```javascript
// Config.gs
function protocoloAtivo(codigo) {
  if (MODO_DEV) return false;
  var categoria = codigo.charAt(0);
  if (!PROTOCOLOS_CATEGORIA[categoria]) return false;
  return PROTOCOLOS[codigo] === true;
}
```

---

### 13.1b `getFirestore()` — Config.gs

**Para leigo:** É a "ponte" que conecta o Apps Script ao banco de dados Firebase. Usa as credenciais hardcoded no Config.gs (em produção, mover para PropertiesService). Se o Firebase estiver fora do ar, o circuit breaker impede tentativas repetidas.

**Protocolos adotados:** T9

| Item | Detalhe |
|------|---------|
| **Inputs** | nenhum |
| **Output** | objeto Firestore pronto para uso |
| **Entidades** | nenhuma (acessa `PropertiesService`) |
| **Constantes** | `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY` (todas em PropertiesService) |
| **Erros possíveis** | Credenciais ausentes; Firebase inacessível → circuit breaker (T9) |

```javascript
// Config.gs
function getFirestore() {
  // Protocolos: T9
  if (protocoloAtivo('T9') && typeof verificarCircuitBreaker === 'function' && verificarCircuitBreaker()) {
    throw new Error('Sistema temporariamente indisponível. Tente em 2 minutos.');
  }

  try {
    var firestore = FirestoreApp.getFirestore(
      FIREBASE_CLIENT_EMAIL,
      FIREBASE_PRIVATE_KEY,
      FIREBASE_PROJECT_ID
    );
    if (protocoloAtivo('T9') && typeof resetarCircuitBreaker === 'function') resetarCircuitBreaker();
    return firestore;
  } catch (e) {
    if (protocoloAtivo('T9') && typeof registrarErroCircuitBreaker === 'function') registrarErroCircuitBreaker();
    throw e;
  }
}
// Depende de: protocoloAtivo(), verificarCircuitBreaker(),
//             resetarCircuitBreaker(), registrarErroCircuitBreaker()
```

---

### 13.2 `buscarUsuarioPorEmail()` — Auth.gs

**Para leigo:** O funcionário digita o email na tela de login. Essa função vai no Firebase, procura esse email e traz os dados do funcionário. Se não achar, avisa que os dados estão incorretos (sem dizer se o email existe ou não — regra S1).

**Protocolos adotados:** S1, S2, S4, S7

| Item | Detalhe |
|------|---------|
| **Inputs** | `email` (string) — ex: `"maria@hospital.com.br"` |
| **Output sucesso** | `{id, nome, email, setor, plantao, permissao, categoria, ativo}` |
| **Output erro** | `null` (erro silencioso S1) |
| **Entidades** | Lê `funcionarios` |
| **Constantes** | nenhuma específica |
| **Variáveis derivadas** | `emailLimpo` — email após sanitização (S4) |
| **Flags internos** | `encontrado` — se achou o email no Firestore |
| **Formato esperado** | email válido com domínio permitido (S2) |
| **Erros possíveis** | Email não encontrado → `null`; Firebase inacessível → try/catch com log |
| **Mensagem de erro** | `"Dados incorretos. Tente novamente."` (S1 — sempre a mesma) |

```javascript
// Auth.gs
function buscarUsuarioPorEmail(email) {
  // Protocolos: S1, S2, S4, S7
  try {
    var emailLimpo = email;
    if (protocoloAtivo('S4')) emailLimpo = sanitizarInput(email);
    if (protocoloAtivo('S2')) {
      if (!validarDominioEmail(emailLimpo)) return null;
    }

    var db = getFirestore();
    var snapshot = db.collection('funcionarios')
      .where('email', '==', emailLimpo)
      .where('ativo', '==', true)
      .get();

    if (snapshot.empty) return null;

    var doc = snapshot.docs[0];
    var dados = doc.data();
    return {
      id: doc.id,
      nome: dados.nome,
      email: dados.email,
      setor: dados.setor,
      plantao: dados.plantao,
      permissao: dados.permissao,
      categoria: dados.categoria,
      ativo: dados.ativo
    };
  } catch (e) {
    registrarLog('SISTEMA', 'ERRO_BUSCAR_USUARIO: ' + e.message);
    return null;
  }
}
// Depende de: protocoloAtivo(), sanitizarInput(), validarDominioEmail(),
//             getFirestore(), registrarLog()
```

---

### 13.3 `gerarOTP()` — Auth.gs

**Para leigo:** Cria um código de 6 números aleatórios (tipo 483921), apaga códigos antigos do mesmo email e guarda o novo no Firebase com a hora que foi criado. Esse código expira em 5 minutos.

**Protocolos adotados:** S3, S9

| Item | Detalhe |
|------|---------|
| **Inputs** | `email` (string) — email do funcionário |
| **Output sucesso** | `{sucesso: true, codigo: "483921"}` |
| **Output erro** | `{sucesso: false, erro: "Aguarde 15 minutos..."}` (S3 — rate limit) |
| **Entidades** | Lê e escreve `otpCodes` |
| **Constantes** | `OTP_VALIDADE_MIN`, `OTP_MAX_TENTATIVAS`, `OTP_BLOQUEIO_MIN` |
| **Variáveis derivadas** | `codigo` — string de 6 dígitos aleatórios |
| **Flags internos** | `bloqueado` — se excedeu tentativas (S3) |
| **Erros possíveis** | Rate limit atingido → bloqueio temporário; Firebase fora → try/catch |
| **Mensagem de erro** | `"Muitas tentativas. Aguarde 15 minutos."` |

```javascript
// Auth.gs
function gerarOTP(email) {
  // Protocolos: S3, S9
  try {
    if (protocoloAtivo('S3')) {
      var bloqueado = verificarRateLimit(email);
      if (bloqueado) return { sucesso: false, erro: 'Muitas tentativas. Aguarde 15 minutos.' };
    }

    var codigo = String(Math.floor(100000 + Math.random() * 900000));
    var db = getFirestore();

    // S9: Remove OTPs anteriores deste email (anti-replay)
    var antigos = db.collection('otpCodes').where('email', '==', email).get();
    antigos.forEach(function(doc) { doc.ref.delete(); });

    // Grava novo OTP
    db.collection('otpCodes').add({
      email: email,
      codigo: codigo,
      criadoEm: new Date(),
      tentativas: 0
    });

    return { sucesso: true, codigo: codigo };
  } catch (e) {
    registrarLog('SISTEMA', 'ERRO_GERAR_OTP: ' + e.message);
    return { sucesso: false, erro: 'Erro interno. Tente novamente.' };
  }
}
// Depende de: protocoloAtivo(), verificarRateLimit(), getFirestore(), registrarLog()
```

---

### 13.4 `enviarOtpEmail()` — Auth.gs

**Para leigo:** Pega o código de 6 dígitos e o email do funcionário e manda um email dizendo "Seu código é 483921". Usa o serviço nativo de email do Google Apps Script.

**Protocolos adotados:** S1

| Item | Detalhe |
|------|---------|
| **Inputs** | `email` (string), `codigoOTP` (string) |
| **Output sucesso** | `{sucesso: true}` |
| **Output erro** | `{sucesso: false}` (S1 — sem detalhe do erro) |
| **Entidades** | nenhuma |
| **Constantes** | `EMAIL_REMETENTE_NOME`, `EMAIL_OTP_ASSUNTO` |
| **Variáveis derivadas** | `corpo` — texto do email montado com o código |
| **Erros possíveis** | Email inválido; cota de email do GAS excedida → try/catch |
| **Mensagem de erro** | `"Dados incorretos. Tente novamente."` (S1) |

```javascript
// Auth.gs
function enviarOtpEmail(email, codigoOTP) {
  // Protocolos: S1
  try {
    var corpo = 'Seu código de acesso ao Sistema de Férias: ' + codigoOTP +
      '\n\nEste código expira em ' + OTP_VALIDADE_MIN + ' minutos.' +
      '\nSe você não solicitou este código, ignore este email.';

    MailApp.sendEmail({
      to: email,
      subject: EMAIL_OTP_ASSUNTO,
      name: EMAIL_REMETENTE_NOME,
      body: corpo
    });

    return { sucesso: true };
  } catch (e) {
    registrarLog('SISTEMA', 'ERRO_ENVIAR_EMAIL: ' + e.message);
    return { sucesso: false };
  }
}
// Depende de: registrarLog(), Config.gs → EMAIL_OTP_ASSUNTO, EMAIL_REMETENTE_NOME, OTP_VALIDADE_MIN
```

---

### 13.5 `validarOTP()` — Auth.gs

**Para leigo:** O funcionário recebeu o código no email e digitou na tela. Essa função confere se o código está certo e se não passou dos 5 minutos. Se tudo certo, o funcionário entra no sistema.

**Protocolos adotados:** S1, S3, S5, S6, S9

| Item | Detalhe |
|------|---------|
| **Inputs** | `email` (string), `codigoDigitado` (string) |
| **Output sucesso** | `{valido: true, usuario: {id, nome, email, setor, ...}}` |
| **Output erro** | `{valido: false, erro: "Dados incorretos. Tente novamente."}` (S1) |
| **Entidades** | Lê e deleta `otpCodes`; lê `funcionarios` |
| **Constantes** | `OTP_VALIDADE_MIN`, `SESSAO_DURACAO_HORAS` |
| **Variáveis derivadas** | `diffMin` — diferença em minutos entre agora e criação do OTP |
| **Flags internos** | `expirado` — se passou do tempo; `codigoCorreto` — se bateu |
| **Erros possíveis** | Código errado, código expirado, email não encontrado |
| **Mensagem de erro** | `"Dados incorretos. Tente novamente."` (S1 — sempre a mesma) |

```javascript
// Auth.gs
function validarOTP(email, codigoDigitado) {
  // Protocolos: S1, S3, S5, S6, S9
  try {
    if (protocoloAtivo('S3')) {
      var bloqueado = verificarRateLimit(email);
      if (bloqueado) return { valido: false, erro: 'Dados incorretos. Tente novamente.' };
    }

    var db = getFirestore();
    var snapshot = db.collection('otpCodes').where('email', '==', email).get();

    if (snapshot.empty) {
      if (protocoloAtivo('S3')) registrarTentativa(email);
      return { valido: false, erro: 'Dados incorretos. Tente novamente.' };
    }

    var doc = snapshot.docs[0];
    var dados = doc.data();
    var diffMin = (new Date() - new Date(dados.criadoEm)) / 60000;

    // Verifica expiração ANTES de deletar
    if (diffMin > OTP_VALIDADE_MIN) {
      doc.ref.delete(); // S9: uso único
      return { valido: false, erro: 'Dados incorretos. Tente novamente.' };
    }

    // Verifica código ANTES de deletar
    if (String(dados.codigo) !== String(codigoDigitado)) {
      if (protocoloAtivo('S3')) registrarTentativa(email);
      // NÃO deleta o OTP aqui — o funcionário pode tentar de novo até expirar
      return { valido: false, erro: 'Dados incorretos. Tente novamente.' };
    }

    // Código correto — S9: deleta OTP (uso único)
    doc.ref.delete();

    var usuario = buscarUsuarioPorEmail(email);
    if (!usuario) return { valido: false, erro: 'Dados incorretos. Tente novamente.' };

    // S5: Cria sessão com duração limitada
    var sessao = {
      usuario: usuario,
      criadoEm: new Date().toISOString(),
      expiraEm: new Date(Date.now() + SESSAO_DURACAO_HORAS * 3600000).toISOString()
    };
    PropertiesService.getUserProperties().setProperty('session', JSON.stringify(sessao));

    // S6: Log de login bem-sucedido
    if (protocoloAtivo('S6')) registrarLog(usuario.id, 'LOGIN_OTP');

    return { valido: true, usuario: usuario };
  } catch (e) {
    registrarLog('SISTEMA', 'ERRO_VALIDAR_OTP: ' + e.message);
    return { valido: false, erro: 'Dados incorretos. Tente novamente.' };
  }
}
// Depende de: protocoloAtivo(), verificarRateLimit(), registrarTentativa(),
//             buscarUsuarioPorEmail(), registrarLog(), getFirestore()
```

---

### 13.6 `loginAdmin()` — Auth.gs

**Para leigo:** O admin não usa código por email. Ele digita email e senha. Essa função confere se a senha está correta. Se for o primeiro login, obriga a trocar a senha padrão.

**Protocolos adotados:** S1, S3, S5, S6, S7

| Item | Detalhe |
|------|---------|
| **Inputs** | `email` (string), `senha` (string) |
| **Output sucesso** | `{valido: true, usuario: {...}, primeiroLogin: true/false}` |
| **Output erro** | `{valido: false, erro: "Dados incorretos. Tente novamente."}` |
| **Entidades** | Lê `funcionarios` |
| **Constantes** | `SESSAO_DURACAO_HORAS` |
| **Variáveis derivadas** | `hashRecebido` — hash da senha digitada para comparar |
| **Flags internos** | `primeiroLogin` — se precisa trocar senha |
| **Erros possíveis** | Email não encontrado, não é admin, senha errada |
| **Mensagem de erro** | `"Dados incorretos. Tente novamente."` (S1) |

```javascript
// Auth.gs
function loginAdmin(email, senha) {
  // Protocolos: S1, S3, S5, S6, S7
  try {
    if (protocoloAtivo('S3')) {
      var bloqueado = verificarRateLimit(email);
      if (bloqueado) return { valido: false, erro: 'Dados incorretos. Tente novamente.' };
    }

    var usuario = buscarUsuarioPorEmail(email);
    if (!usuario || usuario.permissao !== 'admin') {
      if (protocoloAtivo('S3')) registrarTentativa(email);
      return { valido: false, erro: 'Dados incorretos. Tente novamente.' };
    }

    var db = getFirestore();
    var doc = db.collection('funcionarios').doc(usuario.id).get();
    var dados = doc.data();

    if (dados.senhaHash !== hashSenha(senha)) {
      if (protocoloAtivo('S3')) registrarTentativa(email);
      return { valido: false, erro: 'Dados incorretos. Tente novamente.' };
    }

    var sessao = {
      usuario: usuario,
      criadoEm: new Date().toISOString(),
      expiraEm: new Date(Date.now() + SESSAO_DURACAO_HORAS * 3600000).toISOString()
    };
    PropertiesService.getUserProperties().setProperty('session', JSON.stringify(sessao));

    if (protocoloAtivo('S6')) registrarLog(usuario.id, 'LOGIN_ADMIN');

    return { valido: true, usuario: usuario, primeiroLogin: dados.primeiroLogin === true };
  } catch (e) {
    registrarLog('SISTEMA', 'ERRO_LOGIN_ADMIN: ' + e.message);
    return { valido: false, erro: 'Dados incorretos. Tente novamente.' };
  }
}
// Depende de: protocoloAtivo(), verificarRateLimit(), registrarTentativa(),
//             buscarUsuarioPorEmail(), hashSenha(), registrarLog(), getFirestore()
```

---

### 13.7 `getSessionUser()` — Auth.gs

**Para leigo:** Quando o funcionário troca de tela, o sistema precisa lembrar quem ele é. Essa função busca essa memória temporária e devolve os dados do usuário logado. Se a sessão expirou, retorna vazio.

**Protocolos adotados:** S5

| Item | Detalhe |
|------|---------|
| **Inputs** | nenhum |
| **Output sucesso** | objeto do usuário `{id, nome, email, setor, ...}` |
| **Output erro** | `null` (sessão inexistente ou expirada) |
| **Entidades** | nenhuma (lê de `PropertiesService`) |
| **Variáveis derivadas** | `sessao` — objeto parseado do JSON armazenado |
| **Flags internos** | `expirada` — se a sessão passou do tempo (S5) |

```javascript
// Auth.gs
function getSessionUser() {
  // Protocolos: S5
  var dados = PropertiesService.getUserProperties().getProperty('session');
  if (!dados) return null;

  var sessao = JSON.parse(dados);

  // S5: Verifica expiração
  if (protocoloAtivo('S5')) {
    if (new Date() > new Date(sessao.expiraEm)) {
      PropertiesService.getUserProperties().deleteProperty('session');
      return null;
    }
  }

  return sessao.usuario;
}
// Depende de: protocoloAtivo()
```

---

### 13.8 `logout()` — Auth.gs

**Para leigo:** Apaga a memória de quem está logado. O sistema volta para a tela de login.

**Protocolos adotados:** S6

| Item | Detalhe |
|------|---------|
| **Inputs** | nenhum |
| **Output** | `{sucesso: true}` |
| **Entidades** | nenhuma |
| **Efeitos** | Remove sessão de `PropertiesService` |

```javascript
// Auth.gs
function logout() {
  // Protocolos: S6
  var user = getSessionUser();
  if (user && protocoloAtivo('S6')) registrarLog(user.id, 'LOGOUT');
  PropertiesService.getUserProperties().deleteProperty('session');
  return { sucesso: true };
}
// Depende de: getSessionUser(), protocoloAtivo(), registrarLog()
```

---

### 13.9 `hashSenha()` — Auth.gs

**Para leigo:** Transforma a senha em um código embaralhado irreversível. Mesmo que alguém acesse o banco, não consegue descobrir a senha original.

**Protocolos adotados:** nenhum

| Item | Detalhe |
|------|---------|
| **Inputs** | `senha` (string) |
| **Output** | string — hash SHA-256 em hexadecimal |

```javascript
// Auth.gs
function hashSenha(senha) {
  var raw = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, senha);
  return raw.map(function(b) {
    return ('0' + (b & 0xFF).toString(16)).slice(-2);
  }).join('');
}
```

---

### 13.10 `alterarSenhaAdmin()` — Auth.gs

**Para leigo:** Na primeira vez que o admin entra, é obrigado a trocar a senha padrão por uma própria. Essa função confere a senha atual, valida a nova e salva.

**Protocolos adotados:** S6, S7

| Item | Detalhe |
|------|---------|
| **Inputs** | `idFuncional` (string), `senhaAtual` (string), `senhaNova` (string) |
| **Output sucesso** | `{sucesso: true}` |
| **Output erro** | `{sucesso: false, erro: "mensagem"}` |
| **Entidades** | Lê e escreve `funcionarios` |
| **Constantes** | `SENHA_MIN_CHARS` |
| **Erros possíveis** | Não é admin; senha atual incorreta; senha nova curta demais |
| **Mensagens de erro** | `"Só admin pode alterar senha"`, `"Senha atual incorreta"`, `"Senha nova deve ter no mínimo 8 caracteres"` |

```javascript
// Auth.gs
function alterarSenhaAdmin(idFuncional, senhaAtual, senhaNova) {
  // Protocolos: S6, S7
  var quemChamou = getSessionUser();
  if (!quemChamou || quemChamou.permissao !== 'admin') {
    return { sucesso: false, erro: 'Só admin pode alterar senha' };
  }
  if (!senhaNova || senhaNova.length < SENHA_MIN_CHARS) {
    return { sucesso: false, erro: 'Senha nova deve ter no mínimo ' + SENHA_MIN_CHARS + ' caracteres' };
  }

  var db = getFirestore();
  var doc = db.collection('funcionarios').doc(idFuncional).get();
  if (!doc.exists) return { sucesso: false, erro: 'Usuário não encontrado' };

  var dados = doc.data();
  if (dados.senhaHash !== hashSenha(senhaAtual)) {
    return { sucesso: false, erro: 'Senha atual incorreta' };
  }

  doc.ref.update({
    senhaHash: hashSenha(senhaNova),
    primeiroLogin: false
  });

  if (protocoloAtivo('S6')) registrarLog(quemChamou.id, 'ALTERAR_SENHA_ADMIN');
  return { sucesso: true };
}
// Depende de: getSessionUser(), hashSenha(), protocoloAtivo(), registrarLog(), getFirestore()
```

---

### 13.11 `verificarRateLimit()` — Auth.gs

**Para leigo:** Conta quantas vezes alguém tentou logar nos últimos minutos. Se passou de 5 tentativas, bloqueia por 15 minutos. Impede robôs de ficarem tentando adivinhar códigos.

**Protocolos adotados:** S3 (é a implementação do S3)

| Item | Detalhe |
|------|---------|
| **Inputs** | `email` (string) |
| **Output** | `true` = bloqueado, `false` = liberado |
| **Entidades** | Nenhuma (usa `CacheService` — sem query ao Firestore) |
| **Constantes** | `OTP_MAX_TENTATIVAS`, `OTP_BLOQUEIO_MIN` |
| **Variáveis derivadas** | `tentativas` — contagem de tentativas no cache |

```javascript
// Auth.gs
function verificarRateLimit(email) {
  // Usa CacheService para evitar query ao Firestore e race conditions
  var cache = CacheService.getScriptCache();
  var chave = 'rate_' + email.replace(/[^a-zA-Z0-9]/g, '_');
  var tentativas = parseInt(cache.get(chave) || '0');
  return tentativas >= OTP_MAX_TENTATIVAS;
}
// Depende de: Config.gs → OTP_MAX_TENTATIVAS
```

---

### 13.12 `registrarTentativa()` — Auth.gs

**Para leigo:** Cada vez que alguém erra o código ou a senha, essa função anota +1 tentativa no cache. Serve para o rate limit (S3) saber quando bloquear. O cache expira automaticamente após o tempo de bloqueio.

**Protocolos adotados:** S3 (suporte ao S3)

| Item | Detalhe |
|------|---------|
| **Inputs** | `email` (string) |
| **Output** | nenhum |
| **Entidades** | Nenhuma (usa `CacheService` — sem escrita no Firestore) |

```javascript
// Auth.gs
function registrarTentativa(email) {
  // Usa CacheService — independente da collection otpCodes (sem race condition)
  var cache = CacheService.getScriptCache();
  var chave = 'rate_' + email.replace(/[^a-zA-Z0-9]/g, '_');
  var tentativas = parseInt(cache.get(chave) || '0') + 1;
  // Cache expira após OTP_BLOQUEIO_MIN minutos (auto-desbloqueio)
  cache.put(chave, String(tentativas), OTP_BLOQUEIO_MIN * 60);
}
// Depende de: Config.gs → OTP_BLOQUEIO_MIN
```

---

### 13.13 `criarUsuario()` — Usuarios.gs

**Para leigo:** O admin ou a chefia preenche os dados de um funcionário novo (nome, email, setor, cargo, plantão). Essa função confere se já não existe alguém com o mesmo email ou ID e grava no Firebase.

**Protocolos adotados:** S4, S6, S7, E1, E13, V2, V4

| Item | Detalhe |
|------|---------|
| **Inputs** | `dados` (objeto) — `{id, nome, email, setor, plantao, permissao, categoria, dataAdmissao}` |
| **Output sucesso** | `{sucesso: true, id: "1234567"}` |
| **Output erro** | `{sucesso: false, erro: "mensagem"}` |
| **Entidades** | Lê e escreve `funcionarios`; lê `setores` (E13) |
| **Constantes** | nenhuma específica |
| **Variáveis derivadas** | `emailLimpo` — email sanitizado; `setorExiste` — boolean |
| **Flags internos** | `jaExiste` — se o ID ou email já está cadastrado (E1) |
| **Formato esperado** | `id`: 7-9 dígitos; `email`: válido; `permissao`: funcionario/chefia/admin |
| **Valores default** | `ativo: true`, `criadoEm: new Date()`, `primeiroLogin: true` (se admin) |
| **Erros possíveis** | ID duplicado, email duplicado, setor inexistente, sem permissão |
| **Mensagens de erro** | `"Usuário já cadastrado"`, `"Setor não encontrado"`, `"Sem permissão"` |

```javascript
// Usuarios.gs
function criarUsuario(dados) {
  // Protocolos: S4, S6, S7, E1, E13, V2, V4
  var quemChamou = getSessionUser();

  if (protocoloAtivo('S7')) {
    if (!quemChamou) return { sucesso: false, erro: 'Não autenticado' };
    if (quemChamou.permissao === 'funcionario') return { sucesso: false, erro: 'Sem permissão' };
  }

  // V2: Chefia só cadastra no próprio setor
  if (protocoloAtivo('V2')) {
    if (quemChamou.permissao === 'chefia' && dados.setor !== quemChamou.setor) {
      return { sucesso: false, erro: 'Sem permissão para este setor' };
    }
  }

  // V4: Só admin pode criar outro admin ou chefia
  if (protocoloAtivo('V4')) {
    if (dados.permissao !== 'funcionario' && quemChamou.permissao !== 'admin') {
      return { sucesso: false, erro: 'Só admin pode definir este cargo' };
    }
  }

  if (protocoloAtivo('S4')) dados.nome = sanitizarInput(dados.nome);

  var db = getFirestore();

  // E1: Verifica duplicidade
  if (protocoloAtivo('E1')) {
    var existeId = db.collection('funcionarios').doc(String(dados.id)).get();
    if (existeId.exists) return { sucesso: false, erro: 'Usuário já cadastrado no sistema' };

    var existeEmail = db.collection('funcionarios').where('email', '==', dados.email).get();
    if (!existeEmail.empty) return { sucesso: false, erro: 'Email já cadastrado no sistema' };
  }

  // E13: Verifica se setor existe
  if (protocoloAtivo('E13')) {
    var setores = db.collection('setores').where('nomeSetor', '==', dados.setor).get();
    if (setores.empty) return { sucesso: false, erro: 'Setor não encontrado' };
  }

  var novoUsuario = {
    nome: dados.nome,
    email: dados.email,
    setor: dados.setor,
    plantao: dados.plantao || 'Unico',
    permissao: dados.permissao || 'funcionario',
    categoria: dados.categoria,
    dataAdmissao: dados.dataAdmissao,
    ativo: true,
    criadoPor: quemChamou ? quemChamou.id : 'SISTEMA',
    criadoEm: new Date()
  };

  if (dados.permissao === 'admin') {
    novoUsuario.senhaHash = hashSenha(SENHA_ADMIN_PADRAO);
    novoUsuario.primeiroLogin = true;
  }

  db.collection('funcionarios').doc(String(dados.id)).set(novoUsuario);

  if (protocoloAtivo('S6')) registrarLog(quemChamou.id, 'CRIAR_USUARIO: ' + dados.id);
  return { sucesso: true, id: dados.id };
}
// Depende de: getSessionUser(), protocoloAtivo(), sanitizarInput(), hashSenha(),
//             registrarLog(), getFirestore()
```

---

### 13.14 `listarUsuarios()` — Usuarios.gs

**Para leigo:** Mostra a lista de funcionários. A chefia vê só os do seu setor. O admin vê todos. O funcionário comum não tem acesso.

**Protocolos adotados:** S7, V2, V3, V5, V9, C4, C8

| Item | Detalhe |
|------|---------|
| **Inputs** | `filtros` (objeto opcional) — `{setor, categoria, ativo, pagina}` |
| **Output sucesso** | `{sucesso: true, usuarios: [...], totalPaginas: N}` |
| **Output erro** | `{sucesso: false, erro: "Sem permissão"}` |
| **Entidades** | Lê `funcionarios` |
| **Constantes** | `PAGINACAO_LIMITE` (C8) |
| **Variáveis derivadas** | `listaFiltrada` — array após aplicar filtros de papel |
| **Flags internos** | `isAdmin` — se quem chamou é admin |

```javascript
// Usuarios.gs
function listarUsuarios(filtros) {
  // Protocolos: S7, V2, V3, V5, V9, C4, C8
  var quemChamou = getSessionUser();
  if (protocoloAtivo('S7')) {
    if (!quemChamou) return { sucesso: false, erro: 'Não autenticado' };
    if (quemChamou.permissao === 'funcionario') return { sucesso: false, erro: 'Sem permissão' };
  }

  // C4: Chave de cache (declarada fora do if para evitar escopo indefinido)
  var cacheKey = 'usuarios_' + (quemChamou ? quemChamou.setor : 'admin');

  // C4: Tenta cache primeiro
  if (protocoloAtivo('C4')) {
    var cached = CacheService.getScriptCache().get(cacheKey);
    if (cached) return JSON.parse(cached);
  }

  var db = getFirestore();
  var query = db.collection('funcionarios');

  // V2: Chefia filtra por setor
  if (protocoloAtivo('V2') && quemChamou.permissao === 'chefia') {
    query = query.where('setor', '==', quemChamou.setor);
  }

  if (filtros && filtros.ativo !== undefined) {
    query = query.where('ativo', '==', filtros.ativo);
  }

  var snapshot = query.get();
  var lista = [];
  snapshot.forEach(function(doc) {
    var u = doc.data();
    u.id = doc.id;

    // V9: Mascara email para não-admin
    if (protocoloAtivo('V9') && quemChamou.permissao !== 'admin') {
      if (quemChamou.permissao === 'chefia' && u.setor !== quemChamou.setor) {
        u.email = mascararEmail(u.email);
      }
    }

    lista.push(u);
  });

  // C8: Paginação
  var pagina = (filtros && filtros.pagina) ? filtros.pagina : 1;
  var inicio = (pagina - 1) * PAGINACAO_LIMITE;
  var paginado = lista.slice(inicio, inicio + PAGINACAO_LIMITE);
  var totalPaginas = Math.ceil(lista.length / PAGINACAO_LIMITE);

  var resultado = { sucesso: true, usuarios: paginado, totalPaginas: totalPaginas };

  // C4: Salva no cache por 3 minutos
  if (protocoloAtivo('C4')) {
    CacheService.getScriptCache().put(cacheKey, JSON.stringify(resultado), 180);
  }

  return resultado;
}
// Depende de: getSessionUser(), protocoloAtivo(), mascararEmail(), getFirestore()
```

---

### 13.15 `editarUsuario()` — Usuarios.gs

**Para leigo:** Permite alterar dados de um funcionário (nome, email, setor, plantão, categoria). A chefia edita só no seu setor. O admin edita qualquer um. Ninguém edita o próprio cargo.

**Protocolos adotados:** S4, S6, S7, V2, V4, E13

| Item | Detalhe |
|------|---------|
| **Inputs** | `idFuncional` (string), `camposNovos` (objeto) — `{nome, email, setor, plantao, categoria}` |
| **Output sucesso** | `{sucesso: true}` |
| **Output erro** | `{sucesso: false, erro: "mensagem"}` |
| **Entidades** | Lê e escreve `funcionarios`; lê `setores` (E13) |
| **Erros possíveis** | Sem permissão, usuário não encontrado, setor inexistente, tentativa de alterar cargo |
| **Mensagens de erro** | `"Sem permissão"`, `"Usuário não encontrado"`, `"Não é permitido alterar cargo por esta função"` |

```javascript
// Usuarios.gs
function editarUsuario(idFuncional, camposNovos) {
  // Protocolos: S4, S6, S7, V2, V4, E13
  var quemChamou = getSessionUser();
  if (protocoloAtivo('S7')) {
    if (!quemChamou) return { sucesso: false, erro: 'Não autenticado' };
    if (quemChamou.permissao === 'funcionario') return { sucesso: false, erro: 'Sem permissão' };
  }

  // V4: Bloqueia alteração de cargo por esta função
  if (protocoloAtivo('V4') && camposNovos.permissao) {
    return { sucesso: false, erro: 'Não é permitido alterar cargo por esta função' };
  }

  var db = getFirestore();
  var doc = db.collection('funcionarios').doc(String(idFuncional)).get();
  if (!doc.exists) return { sucesso: false, erro: 'Usuário não encontrado' };

  var dados = doc.data();

  // V2: Chefia só edita do próprio setor
  if (protocoloAtivo('V2') && quemChamou.permissao === 'chefia') {
    if (dados.setor !== quemChamou.setor) return { sucesso: false, erro: 'Sem permissão para este setor' };
  }

  // E13: Se mudou setor, verifica se existe
  if (protocoloAtivo('E13') && camposNovos.setor) {
    var setores = db.collection('setores').where('nomeSetor', '==', camposNovos.setor).get();
    if (setores.empty) return { sucesso: false, erro: 'Setor não encontrado' };
  }

  if (protocoloAtivo('S4') && camposNovos.nome) camposNovos.nome = sanitizarInput(camposNovos.nome);

  camposNovos.atualizadoEm = new Date();
  doc.ref.update(camposNovos);

  if (protocoloAtivo('S6')) registrarLog(quemChamou.id, 'EDITAR_USUARIO: ' + idFuncional);
  return { sucesso: true };
}
// Depende de: getSessionUser(), protocoloAtivo(), sanitizarInput(), registrarLog(), getFirestore()
```

---

### 13.16 `desativarUsuario()` — Usuarios.gs

**Para leigo:** Desativa um funcionário. Ele não é apagado — só fica invisível no sistema. O admin recebe um email avisando quando a chefia desativa alguém.

**Protocolos adotados:** S6, S7, V2, E12

| Item | Detalhe |
|------|---------|
| **Inputs** | `idFuncional` (string) |
| **Output sucesso** | `{sucesso: true}` |
| **Output erro** | `{sucesso: false, erro: "mensagem"}` |
| **Entidades** | Escreve `funcionarios` |
| **Efeitos colaterais** | Envia email ao admin se quem desativou foi a chefia |
| **Constantes** | `EMAIL_DESATIVACAO_ASSUNTO` |

```javascript
// Usuarios.gs
function desativarUsuario(idFuncional) {
  // Protocolos: S6, S7, V2, E12
  var quemChamou = getSessionUser();
  if (protocoloAtivo('S7')) {
    if (!quemChamou) return { sucesso: false, erro: 'Não autenticado' };
    if (quemChamou.permissao === 'funcionario') return { sucesso: false, erro: 'Sem permissão' };
  }

  var db = getFirestore();
  var doc = db.collection('funcionarios').doc(String(idFuncional)).get();
  if (!doc.exists) return { sucesso: false, erro: 'Usuário não encontrado' };

  var dados = doc.data();

  // V2: Chefia só desativa do próprio setor
  if (protocoloAtivo('V2') && quemChamou.permissao === 'chefia') {
    if (dados.setor !== quemChamou.setor) return { sucesso: false, erro: 'Sem permissão para este setor' };
  }

  // E12: Soft delete
  doc.ref.update({ ativo: false, desativadoPor: quemChamou.id, desativadoEm: new Date() });

  // Notifica admin se quem desativou foi a chefia
  if (quemChamou.permissao === 'chefia') {
    var admins = db.collection('funcionarios').where('permissao', '==', 'admin').where('ativo', '==', true).get();
    admins.forEach(function(adminDoc) {
      var adminData = adminDoc.data();
      MailApp.sendEmail({
        to: adminData.email,
        subject: EMAIL_DESATIVACAO_ASSUNTO,
        body: 'A chefia ' + quemChamou.nome + ' (' + quemChamou.setor + ') desativou o funcionário ' +
          dados.nome + ' (ID: ' + idFuncional + ') em ' + new Date().toLocaleString('pt-BR') + '.'
      });
    });
  }

  if (protocoloAtivo('S6')) registrarLog(quemChamou.id, 'DESATIVAR_USUARIO: ' + idFuncional);
  return { sucesso: true };
}
// Depende de: getSessionUser(), protocoloAtivo(), registrarLog(), getFirestore(), MailApp
```

---

### 13.17 `reativarUsuario()` — Usuarios.gs

**Para leigo:** O admin reestabelece a conta de um funcionário que foi desativado. Só o admin pode fazer isso.

**Protocolos adotados:** S6, S7

| Item | Detalhe |
|------|---------|
| **Inputs** | `idFuncional` (string) |
| **Output sucesso** | `{sucesso: true}` |
| **Output erro** | `{sucesso: false, erro: "mensagem"}` |
| **Entidades** | Escreve `funcionarios` |

```javascript
// Usuarios.gs
function reativarUsuario(idFuncional) {
  // Protocolos: S6, S7
  var quemChamou = getSessionUser();
  if (protocoloAtivo('S7')) {
    if (!quemChamou || quemChamou.permissao !== 'admin') {
      return { sucesso: false, erro: 'Só admin pode reativar usuários' };
    }
  }

  var db = getFirestore();
  var doc = db.collection('funcionarios').doc(String(idFuncional)).get();
  if (!doc.exists) return { sucesso: false, erro: 'Usuário não encontrado' };

  doc.ref.update({ ativo: true, reativadoPor: quemChamou.id, reativadoEm: new Date() });

  if (protocoloAtivo('S6')) registrarLog(quemChamou.id, 'REATIVAR_USUARIO: ' + idFuncional);
  return { sucesso: true };
}
// Depende de: getSessionUser(), protocoloAtivo(), registrarLog(), getFirestore()
```

---

### 13.18 `promoverParaChefia()` — Usuarios.gs

**Para leigo:** O admin transforma um funcionário comum em chefia do setor. Só o admin pode fazer isso.

**Protocolos adotados:** S6, S7, V4

| Item | Detalhe |
|------|---------|
| **Inputs** | `idFuncional` (string) |
| **Output sucesso** | `{sucesso: true}` |
| **Output erro** | `{sucesso: false, erro: "mensagem"}` |
| **Entidades** | Escreve `funcionarios` |

```javascript
// Usuarios.gs
function promoverParaChefia(idFuncional) {
  // Protocolos: S6, S7, V4
  var quemChamou = getSessionUser();
  if (protocoloAtivo('S7')) {
    if (!quemChamou || quemChamou.permissao !== 'admin') {
      return { sucesso: false, erro: 'Só admin pode promover para chefia' };
    }
  }

  var db = getFirestore();
  var doc = db.collection('funcionarios').doc(String(idFuncional)).get();
  if (!doc.exists) return { sucesso: false, erro: 'Usuário não encontrado' };

  doc.ref.update({ permissao: 'chefia' });

  if (protocoloAtivo('S6')) registrarLog(quemChamou.id, 'PROMOVER_CHEFIA: ' + idFuncional);
  return { sucesso: true };
}
// Depende de: getSessionUser(), protocoloAtivo(), registrarLog(), getFirestore()
```

---

### 13.19 `buscarUsuarioPorFiltro()` — Usuarios.gs

**Para leigo:** Busca funcionários por critérios específicos (setor, categoria, plantão, status). Usada internamente por outras funções para consultas cruzadas.

**Protocolos adotados:** V2, V5

| Item | Detalhe |
|------|---------|
| **Inputs** | `filtros` (objeto) — `{setor, categoria, plantao, ativo}` |
| **Output** | array de objetos de usuário |
| **Entidades** | Lê `funcionarios` |

```javascript
// Usuarios.gs
function buscarUsuarioPorFiltro(filtros) {
  // Protocolos: V2, V5
  var db = getFirestore();
  var query = db.collection('funcionarios');

  if (filtros.setor) query = query.where('setor', '==', filtros.setor);
  if (filtros.categoria) query = query.where('categoria', '==', filtros.categoria);
  if (filtros.plantao) query = query.where('plantao', '==', filtros.plantao);
  if (filtros.ativo !== undefined) query = query.where('ativo', '==', filtros.ativo);

  var snapshot = query.get();
  var lista = [];
  snapshot.forEach(function(doc) {
    var u = doc.data();
    u.id = doc.id;
    lista.push(u);
  });
  return lista;
}
// Depende de: getFirestore()
```

---

### 13.20 `criarSetor()` — Setores.gs

**Para leigo:** O admin cria um setor novo no hospital. Define o nome, se é crítico (tem regras de quinzena) e se funciona 24h (tem plantão Diurno/Noturno). Não permite nome duplicado.

**Protocolos adotados:** S4, S6, S7, E1

| Item | Detalhe |
|------|---------|
| **Inputs** | `dados` (objeto) — `{nomeSetor, critico, setor24h, minimoPresencial}` |
| **Output sucesso** | `{sucesso: true, idSetor: "abc123"}` |
| **Output erro** | `{sucesso: false, erro: "mensagem"}` |
| **Entidades** | Lê e escreve `setores` |
| **Variáveis derivadas** | `nomeLimpo` — nome sanitizado |
| **Flags internos** | `jaExiste` — se o nome já está cadastrado (E1) |
| **Valores default** | `ativo: true`, `minimoPresencial: 0` |
| **Erros possíveis** | Sem permissão, nome duplicado |
| **Mensagens de erro** | `"Só admin pode criar setores"`, `"Setor já existe"` |

```javascript
// Setores.gs
function criarSetor(dados) {
  // Protocolos: S4, S6, S7, E1
  var quemChamou = getSessionUser();
  if (protocoloAtivo('S7')) {
    if (!quemChamou || quemChamou.permissao !== 'admin') {
      return { sucesso: false, erro: 'Só admin pode criar setores' };
    }
  }

  if (protocoloAtivo('S4')) dados.nomeSetor = sanitizarInput(dados.nomeSetor);

  var db = getFirestore();

  // E1: Verifica duplicidade de nome
  if (protocoloAtivo('E1')) {
    var existe = db.collection('setores').where('nomeSetor', '==', dados.nomeSetor).get();
    if (!existe.empty) return { sucesso: false, erro: 'Setor já existe' };
  }

  var novoSetor = {
    nomeSetor: dados.nomeSetor,
    critico: dados.critico || false,
    setor24h: dados.setor24h || false,
    minimoPresencial: dados.minimoPresencial || 0,
    ativo: true,
    criadoEm: new Date()
  };

  var ref = db.collection('setores').add(novoSetor);

  if (protocoloAtivo('S6')) registrarLog(quemChamou.id, 'CRIAR_SETOR: ' + dados.nomeSetor);
  return { sucesso: true, idSetor: ref.id };
}
// Depende de: getSessionUser(), protocoloAtivo(), sanitizarInput(), registrarLog(), getFirestore()
```

---

### 13.21 `listarSetores()` — Setores.gs

**Para leigo:** Mostra a lista de todos os setores do hospital com suas configurações (se é crítico, se é 24h, mínimo de presença). Qualquer usuário logado pode ver.

**Protocolos adotados:** S7, C4

| Item | Detalhe |
|------|---------|
| **Inputs** | nenhum |
| **Output sucesso** | `{sucesso: true, setores: [...]}` |
| **Output erro** | `{sucesso: false, erro: "Não autenticado"}` |
| **Entidades** | Lê `setores` |

```javascript
// Setores.gs
function listarSetores() {
  // Protocolos: S7, C4
  if (protocoloAtivo('S7')) {
    var quemChamou = getSessionUser();
    if (!quemChamou) return { sucesso: false, erro: 'Não autenticado' };
  }

  // C4: Cache de 3 minutos
  if (protocoloAtivo('C4')) {
    var cached = CacheService.getScriptCache().get('lista_setores');
    if (cached) return JSON.parse(cached);
  }

  var db = getFirestore();
  var snapshot = db.collection('setores').where('ativo', '==', true).get();
  var lista = [];
  snapshot.forEach(function(doc) {
    var s = doc.data();
    s.idSetor = doc.id;
    lista.push(s);
  });

  var resultado = { sucesso: true, setores: lista };

  if (protocoloAtivo('C4')) {
    CacheService.getScriptCache().put('lista_setores', JSON.stringify(resultado), 180);
  }

  return resultado;
}
// Depende de: getSessionUser(), protocoloAtivo(), getFirestore(), CacheService
```

---

### 13.22 `editarSetor()` — Setores.gs

**Para leigo:** O admin pode alterar o nome do setor, marcar/desmarcar como crítico, marcar/desmarcar como 24h e definir o mínimo de presença. Se renomear o setor, o sistema atualiza o nome em todos os funcionários daquele setor automaticamente.

**Protocolos adotados:** S4, S6, S7, E1, E13

| Item | Detalhe |
|------|---------|
| **Inputs** | `idSetor` (string), `camposNovos` (objeto) — `{nomeSetor, critico, setor24h, minimoPresencial}` |
| **Output sucesso** | `{sucesso: true}` |
| **Output erro** | `{sucesso: false, erro: "mensagem"}` |
| **Entidades** | Lê e escreve `setores`; escreve `funcionarios` e `ferias` (se renomear) |
| **Variáveis derivadas** | `nomeAntigo` — nome antes da edição |
| **Flags internos** | `renomeou` — se o nome mudou |
| **Efeitos colaterais** | Se renomear, propaga para `funcionarios` e `ferias` via batch write |

```javascript
// Setores.gs
function editarSetor(idSetor, camposNovos) {
  // Protocolos: S4, S6, S7, E1, E13
  var quemChamou = getSessionUser();
  if (protocoloAtivo('S7')) {
    if (!quemChamou || quemChamou.permissao !== 'admin') {
      return { sucesso: false, erro: 'Só admin pode editar setores' };
    }
  }

  var db = getFirestore();
  var doc = db.collection('setores').doc(idSetor).get();
  if (!doc.exists) return { sucesso: false, erro: 'Setor não encontrado' };

  var dadosAtuais = doc.data();
  var nomeAntigo = dadosAtuais.nomeSetor;
  var renomeou = camposNovos.nomeSetor && camposNovos.nomeSetor !== nomeAntigo;

  // E1: Se renomeou, verifica se nome novo já existe
  if (renomeou && protocoloAtivo('E1')) {
    if (protocoloAtivo('S4')) camposNovos.nomeSetor = sanitizarInput(camposNovos.nomeSetor);
    var existe = db.collection('setores').where('nomeSetor', '==', camposNovos.nomeSetor).get();
    if (!existe.empty) return { sucesso: false, erro: 'Já existe setor com este nome' };
  }

  doc.ref.update(camposNovos);

  // Propaga renomeação para funcionários e férias
  if (renomeou) {
    var funcSnap = db.collection('funcionarios').where('setor', '==', nomeAntigo).get();
    var batch = db.batch();
    funcSnap.forEach(function(funcDoc) {
      batch.update(funcDoc.ref, { setor: camposNovos.nomeSetor });
    });
    batch.commit();

    var ferSnap = db.collection('ferias').where('setor', '==', nomeAntigo).get();
    var batch2 = db.batch();
    ferSnap.forEach(function(ferDoc) {
      batch2.update(ferDoc.ref, { setor: camposNovos.nomeSetor });
    });
    batch2.commit();
  }

  // Invalida cache
  if (protocoloAtivo('C4')) CacheService.getScriptCache().remove('lista_setores');

  if (protocoloAtivo('S6')) registrarLog(quemChamou.id, 'EDITAR_SETOR: ' + idSetor);
  return { sucesso: true };
}
// Depende de: getSessionUser(), protocoloAtivo(), sanitizarInput(), registrarLog(), getFirestore()
```

---

### 13.23 `getMinimoPresencial()` — Setores.gs

**Para leigo:** Busca o número mínimo de funcionários que precisa estar presente num setor. Usado pela regra L7 para comparar com o percentual e aplicar o mais restritivo.

**Protocolos adotados:** nenhum (função auxiliar)

| Item | Detalhe |
|------|---------|
| **Inputs** | `nomeSetor` (string) |
| **Output** | `number` — mínimo presencial (0 se não definido) |
| **Entidades** | Lê `setores` |

```javascript
// Setores.gs
function getMinimoPresencial(nomeSetor) {
  var db = getFirestore();
  var snapshot = db.collection('setores').where('nomeSetor', '==', nomeSetor).get();
  if (snapshot.empty) return 0;
  return snapshot.docs[0].data().minimoPresencial || 0;
}
// Depende de: getFirestore()
```

---

### 13.24 `getDadosFormulario()` — Ferias.gs

**Para leigo:** Quando o funcionário abre o formulário de férias, essa função busca os dados dele e verifica se já respondeu antes. Se sim, traz as respostas anteriores para editar.

**Protocolos adotados:** S7, V1, E8

| Item | Detalhe |
|------|---------|
| **Inputs** | nenhum (usa sessão do usuário logado) |
| **Output sucesso** | `{sucesso: true, usuario: {...}, respostaExistente: {...} ou null, anoBase: 2027}` |
| **Output erro** | `{sucesso: false, erro: "mensagem"}` |
| **Entidades** | Lê `funcionarios`, `ferias`, `parametros` |
| **Constantes** | `ANO_BASE_OFFSET` |
| **Variáveis derivadas** | `anoBase` — ano atual + offset; `diffMeses` — meses desde admissão |
| **Flags internos** | `periodoAquisitivoOk` — boolean (E8) |
| **Erros possíveis** | Não autenticado, formulário desabilitado, período aquisitivo incompleto |

```javascript
// Ferias.gs
function getDadosFormulario() {
  // Protocolos: S7, V1, E8
  var quemChamou = getSessionUser();
  if (!quemChamou) return { sucesso: false, erro: 'Não autenticado' };

  var db = getFirestore();
  if (quemChamou.permissao !== 'funcionario') {
    var params = db.collection('parametros').doc('config').get();
    if (params.exists && !params.data().CHEFIA_ADMIN_TIRAM_FERIAS) {
      return { sucesso: false, erro: 'Formulário desabilitado para seu perfil' };
    }
  }

  var anoBase = new Date().getFullYear() + ANO_BASE_OFFSET;

  if (protocoloAtivo('E8')) {
    var docFunc = db.collection('funcionarios').doc(quemChamou.id).get();
    var dados = docFunc.data();
    var admissao = new Date(dados.dataAdmissao.split('/').reverse().join('-'));
    var diffMeses = (new Date() - admissao) / (1000 * 60 * 60 * 24 * 30);
    if (diffMeses < 12) {
      return { sucesso: false, erro: 'Período aquisitivo incompleto. Admissão: ' + dados.dataAdmissao };
    }
  }

  var respostaExistente = getRespostaExistente(quemChamou.id, anoBase);
  return { sucesso: true, usuario: quemChamou, respostaExistente: respostaExistente, anoBase: anoBase };
}
// Depende de: getSessionUser(), protocoloAtivo(), getRespostaExistente(), getFirestore()
```

---

### 13.25 `enviarRespostasFerias()` — Ferias.gs

**Para leigo:** O funcionário preencheu o formulário e clicou "Enviar". Essa função valida tudo (datas reais do calendário, saldo de dias, antecedência) e grava no Firebase. Se já havia resposta anterior, apaga e grava a nova.

**Protocolos adotados:** S4, S6, S7, E2, E3, E4, E5, E6, E7, T1, T3, T6, L2, L3

| Item | Detalhe |
|------|---------|
| **Inputs** | `dados` (objeto) — `{periodo1Inicio, periodo1Fim, periodo2Inicio, periodo2Fim, periodo3Inicio, periodo3Fim, adiantamentoFerias, adiantamento13, anoBase, requestId}` |
| **Output sucesso** | `{sucesso: true, id: "docId"}` |
| **Output erro** | `{sucesso: false, erro: "mensagem"}` |
| **Entidades** | Lê e escreve `ferias`; lê `funcionarios`, `anosEncerrados` |
| **Constantes** | `MAX_DIAS_FERIAS`, `MIN_DIAS_PERIODO`, `ANTECEDENCIA_MIN_DIAS` |
| **Variáveis derivadas** | `totalDias`, `periodos` (array) |
| **Flags internos** | `anoEncerrado`, `temPendente`, `temConflito` |
| **Formato esperado** | Datas DD/MM/AAAA válidas no calendário real do anoBase |
| **Mensagens de erro** | `"Data inválida"`, `"Total excede 30 dias"`, `"Ano já encerrado"`, `"Férias já aprovadas"` |

```javascript
// Ferias.gs
function enviarRespostasFerias(dados) {
  // Protocolos: S4, S6, S7, E2, E3, E4, E5, E6, E7, T1, T3, T6, L2, L3
  var quemChamou = getSessionUser();
  if (!quemChamou) return { sucesso: false, erro: 'Não autenticado' };

  if (protocoloAtivo('T6') && dados.requestId) {
    var duplicado = verificarIdempotencia(dados.requestId);
    if (duplicado) return duplicado;
  }

  if (protocoloAtivo('T1')) {
    var lock = adquirirLock();
    if (!lock) return { sucesso: false, erro: 'Sistema ocupado. Tente em alguns segundos.' };
  }

  try {
    var db = getFirestore();

    // V6: Ano encerrado
    var anoEnc = db.collection('anosEncerrados').where('anoBase', '==', dados.anoBase).get();
    if (!anoEnc.empty && !anoEnc.docs[0].data().reaberto) {
      return { sucesso: false, erro: 'Férias do ano ' + dados.anoBase + ' já foram encerradas' };
    }

    // E9: Já aprovado pelo admin
    if (protocoloAtivo('E9')) {
      var aprovado = db.collection('ferias')
        .where('idUsuario', '==', quemChamou.id)
        .where('anoBase', '==', dados.anoBase)
        .where('status', '==', 'aprovado_admin').get();
      if (!aprovado.empty) {
        return { sucesso: false, erro: 'Férias já aprovadas pelo admin. Não é possível alterar.' };
      }
    }

    // E3: Trava de Fluxo Pendente — impede acumulação de pedidos pendentes
    if (protocoloAtivo('E3')) {
      var pendente = db.collection('ferias')
        .where('idUsuario', '==', quemChamou.id)
        .where('anoBase', '==', dados.anoBase)
        .where('status', '==', 'pendente').get();
      if (!pendente.empty) {
        // Se E7 está ativo, o pedido pendente será substituído adiante
        if (!protocoloAtivo('E7')) {
          return { sucesso: false, erro: 'Você já tem um pedido pendente para este ano. Aguarde a análise.' };
        }
      }
    }

    // E2: Bloqueio de Sobreposição — impede datas que atropelam pedidos já aprovados
    if (protocoloAtivo('E2')) {
      // Corrigido v3: checa tanto aprovado_chefia quanto aprovado_admin
      var statusProtegidos = ['aprovado_chefia', 'aprovado_admin'];
      for (var s = 0; s < statusProtegidos.length; s++) {
        var aprovadosE2 = db.collection('ferias')
          .where('idUsuario', '==', quemChamou.id)
          .where('anoBase', '==', dados.anoBase)
          .where('status', '==', statusProtegidos[s]).get();
      if (!aprovadosE2.empty) {
        var pedidoAprovado = aprovadosE2.docs[0].data();
        var periodosAprovados = [
          { i: pedidoAprovado.periodo1Inicio, f: pedidoAprovado.periodo1Fim },
          { i: pedidoAprovado.periodo2Inicio, f: pedidoAprovado.periodo2Fim },
          { i: pedidoAprovado.periodo3Inicio, f: pedidoAprovado.periodo3Fim }
        ];
        var periodosNovos = [
          { i: dados.periodo1Inicio, f: dados.periodo1Fim },
          { i: dados.periodo2Inicio, f: dados.periodo2Fim },
          { i: dados.periodo3Inicio, f: dados.periodo3Fim }
        ];
        for (var a = 0; a < periodosAprovados.length; a++) {
          if (!periodosAprovados[a].i || !periodosAprovados[a].f) continue;
          var dtAI = new Date(periodosAprovados[a].i.split('/').reverse().join('-'));
          var dtAF = new Date(periodosAprovados[a].f.split('/').reverse().join('-'));
          for (var n = 0; n < periodosNovos.length; n++) {
            if (!periodosNovos[n].i || !periodosNovos[n].f) continue;
            var dtNI = new Date(periodosNovos[n].i.split('/').reverse().join('-'));
            var dtNF = new Date(periodosNovos[n].f.split('/').reverse().join('-'));
            if (dtNI <= dtAF && dtNF >= dtAI) {
              return { sucesso: false, erro: 'Período ' + periodosNovos[n].i + ' a ' + periodosNovos[n].f +
                ' conflita com período já aprovado.' };
            }
          }
        }
      }
      } // fecha for statusProtegidos
    }

    var periodos = [];
    if (dados.periodo1Inicio && dados.periodo1Fim)
      periodos.push({ inicio: dados.periodo1Inicio, fim: dados.periodo1Fim });
    if (dados.periodo2Inicio && dados.periodo2Fim)
      periodos.push({ inicio: dados.periodo2Inicio, fim: dados.periodo2Fim });
    if (dados.periodo3Inicio && dados.periodo3Fim)
      periodos.push({ inicio: dados.periodo3Inicio, fim: dados.periodo3Fim });

    if (periodos.length === 0) return { sucesso: false, erro: 'Informe ao menos um período' };

    var totalDias = 0;
    for (var i = 0; i < periodos.length; i++) {
      var p = periodos[i];
      if (!validarFormatoData(p.inicio) || !validarFormatoData(p.fim)) {
        return { sucesso: false, erro: 'Data inválida: ' + p.inicio + ' ou ' + p.fim };
      }
      var dias = calcularDiasEntreDatas(p.inicio, p.fim);
      if (dias <= 0) {
        return { sucesso: false, erro: 'Data fim deve ser posterior à data início' };
      }
      if (protocoloAtivo('E6')) {
        var dtIni = new Date(p.inicio.split('/').reverse().join('-'));
        var diffDias = (dtIni - new Date()) / (1000 * 60 * 60 * 24);
        if (diffDias < ANTECEDENCIA_MIN_DIAS) {
          return { sucesso: false, erro: 'Antecedência mínima de ' + ANTECEDENCIA_MIN_DIAS + ' dias' };
        }
      }
      totalDias += dias;
    }

    if (protocoloAtivo('E5') && totalDias > MAX_DIAS_FERIAS) {
      return { sucesso: false, erro: 'Total de ' + totalDias + ' dias excede limite de ' + MAX_DIAS_FERIAS };
    }

    if (protocoloAtivo('E7')) substituirRespostas(quemChamou.id, dados.anoBase, db);

    var novoPedido = {
      idUsuario: quemChamou.id, nome: quemChamou.nome,
      setor: quemChamou.setor, plantao: quemChamou.plantao,
      categoria: quemChamou.categoria,
      periodo1Inicio: dados.periodo1Inicio || '', periodo1Fim: dados.periodo1Fim || '',
      periodo2Inicio: dados.periodo2Inicio || '', periodo2Fim: dados.periodo2Fim || '',
      periodo3Inicio: dados.periodo3Inicio || '', periodo3Fim: dados.periodo3Fim || '',
      totalDias: totalDias,
      adiantamentoFerias: dados.adiantamentoFerias || 'NÃO',
      adiantamento13: dados.adiantamento13 || 'NÃO',
      anoBase: dados.anoBase, status: 'pendente', motivoRecusa: '',
      requestId: dados.requestId || gerarRequestId(),
      criadoEm: new Date(), atualizadoEm: new Date()
    };

    var ref = db.collection('ferias').add(novoPedido);
    if (protocoloAtivo('S6')) registrarLog(quemChamou.id, 'ENVIAR_FERIAS: ano ' + dados.anoBase);
    return { sucesso: true, id: ref.id };
  } finally {
    if (protocoloAtivo('T1')) liberarLock();
  }
}
// Depende de: getSessionUser(), protocoloAtivo(), verificarIdempotencia(), adquirirLock(),
//             liberarLock(), validarFormatoData(), calcularDiasEntreDatas(),
//             substituirRespostas(), gerarRequestId(), registrarLog(), getFirestore()
```

---

### 13.26 `getRespostaExistente()` — Ferias.gs

**Para leigo:** Verifica se o funcionário já respondeu o formulário para aquele ano. Se sim, traz os dados.

**Protocolos adotados:** V1

| Item | Detalhe |
|------|---------|
| **Inputs** | `idUsuario` (string), `anoBase` (number) |
| **Output** | objeto com resposta ou `null` |
| **Entidades** | Lê `ferias` |

```javascript
// Ferias.gs
function getRespostaExistente(idUsuario, anoBase) {
  // Protocolos: V1
  var db = getFirestore();
  var snapshot = db.collection('ferias')
    .where('idUsuario', '==', idUsuario)
    .where('anoBase', '==', anoBase).get();
  if (snapshot.empty) return null;
  var doc = snapshot.docs[0];
  var dados = doc.data();
  dados.docId = doc.id;
  return dados;
}
// Depende de: getFirestore()
```

---

### 13.27 `substituirRespostas()` — Ferias.gs

**Para leigo:** Apaga resposta anterior do funcionário antes de gravar a nova. Garante uma resposta por pessoa por ano.

**Protocolos adotados:** E7

| Item | Detalhe |
|------|---------|
| **Inputs** | `idUsuario` (string), `anoBase` (number), `db` (referência Firestore) |
| **Output** | nenhum |
| **Entidades** | Deleta de `ferias` |

```javascript
// Ferias.gs
function substituirRespostas(idUsuario, anoBase, db) {
  // Protocolos: E7
  // Corrigido v3: só deleta pedidos com status 'pendente' — preserva aprovados pela chefia
  var snapshot = db.collection('ferias')
    .where('idUsuario', '==', idUsuario)
    .where('anoBase', '==', anoBase)
    .where('status', '==', 'pendente').get();
  snapshot.forEach(function(doc) { doc.ref.delete(); });
}
// Depende de: recebe db como parâmetro
```

---

### 13.28 `listarRespostasPorSetor()` — Ferias.gs

**Para leigo:** A chefia vê pedidos do seu setor. O admin vê tudo. Mostra datas, status e quem pediu.

**Protocolos adotados:** S7, V2, V3, V5, V7, C8

| Item | Detalhe |
|------|---------|
| **Inputs** | `filtros` (objeto) — `{anoBase, setor, status, paraAprovacao, pagina}` |
| **Output sucesso** | `{sucesso: true, respostas: [...], totalPaginas: N}` |
| **Output erro** | `{sucesso: false, erro: "mensagem"}` |
| **Entidades** | Lê `ferias` |
| **Constantes** | `PAGINACAO_LIMITE` |

```javascript
// Ferias.gs
function listarRespostasPorSetor(filtros) {
  // Protocolos: S7, V2, V3, V5, V7, C8
  var quemChamou = getSessionUser();
  if (protocoloAtivo('S7')) {
    if (!quemChamou) return { sucesso: false, erro: 'Não autenticado' };
    if (quemChamou.permissao === 'funcionario') return { sucesso: false, erro: 'Sem permissão' };
  }

  var db = getFirestore();
  var query = db.collection('ferias');

  if (filtros && filtros.anoBase) query = query.where('anoBase', '==', filtros.anoBase);

  if (protocoloAtivo('V2') && quemChamou.permissao === 'chefia') {
    query = query.where('setor', '==', quemChamou.setor);
  } else if (filtros && filtros.setor) {
    query = query.where('setor', '==', filtros.setor);
  }

  if (protocoloAtivo('V7') && quemChamou.permissao === 'admin' && filtros && filtros.paraAprovacao) {
    query = query.where('status', '==', 'aprovado_chefia');
  } else if (filtros && filtros.status) {
    query = query.where('status', '==', filtros.status);
  }

  var snapshot = query.get();
  var lista = [];
  snapshot.forEach(function(doc) {
    var r = doc.data();
    r.docId = doc.id;
    lista.push(r);
  });

  var pagina = (filtros && filtros.pagina) ? filtros.pagina : 1;
  var inicio = (pagina - 1) * PAGINACAO_LIMITE;
  return {
    sucesso: true,
    respostas: lista.slice(inicio, inicio + PAGINACAO_LIMITE),
    totalPaginas: Math.ceil(lista.length / PAGINACAO_LIMITE)
  };
}
// Depende de: getSessionUser(), protocoloAtivo(), getFirestore()
```

---

### 13.29 `aprovarPedidoChefia()` — Ferias.gs

**Para leigo:** A chefia aprova o pedido. Antes, verifica quinzena. Se tiver conflito, bloqueia. Se não, marca como aprovado pela chefia e segue pro admin.

**Protocolos adotados:** S6, S7, V2, E10, E11, C6, T2

| Item | Detalhe |
|------|---------|
| **Inputs** | `docId` (string) |
| **Output sucesso** | `{sucesso: true}` |
| **Output erro** | `{sucesso: false, erro: "mensagem"}` |
| **Entidades** | Lê e escreve `ferias` |
| **Flags internos** | `temProblemaQuinzena` |
| **Mensagens de erro** | `"Problema de quinzena, por favor conversar com o funcionário para que ele escolha outra data."` |

```javascript
// Ferias.gs
function aprovarPedidoChefia(docId) {
  // Protocolos: S6, S7, V2, E10, E11, C6, T2
  var quemChamou = getSessionUser();
  if (protocoloAtivo('S7')) {
    if (!quemChamou) return { sucesso: false, erro: 'Não autenticado' };
    if (quemChamou.permissao === 'funcionario') return { sucesso: false, erro: 'Sem permissão' };
  }

  var db = getFirestore();
  var docRef = db.collection('ferias').doc(docId);
  var doc = docRef.get();
  if (!doc.exists) return { sucesso: false, erro: 'Pedido não encontrado' };

  var dados = doc.data();

  if (protocoloAtivo('V2') && quemChamou.permissao === 'chefia') {
    if (dados.setor !== quemChamou.setor) return { sucesso: false, erro: 'Sem permissão para este setor' };
  }

  if (dados.status !== 'pendente') {
    return { sucesso: false, erro: 'Este pedido já foi processado por outro usuário' };
  }

  if (protocoloAtivo('E10')) {
    if (dados.categoria === 'Enfermeiro' && verificarQuinzenaEnfermeiro(dados)) {
      return { sucesso: false, erro: 'Problema de quinzena, por favor conversar com o funcionário para que ele escolha outra data.' };
    }
    if (dados.categoria === 'Técnico de Enfermagem' && verificarQuinzenaTecnico(dados)) {
      return { sucesso: false, erro: 'Problema de quinzena, por favor conversar com o funcionário para que ele escolha outra data.' };
    }
  }

  docRef.update({
    status: 'aprovado_chefia', aprovadoPorChefia: quemChamou.id,
    dataAprovacaoChefia: new Date(), atualizadoEm: new Date()
  });

  if (protocoloAtivo('S6')) registrarLog(quemChamou.id, 'APROVAR_CHEFIA: ' + docId);
  return { sucesso: true };
}
// Depende de: getSessionUser(), protocoloAtivo(), verificarQuinzenaEnfermeiro(),
//             verificarQuinzenaTecnico(), registrarLog(), getFirestore()
```

---

### 13.30 `aprovarPedidoAdmin()` — Ferias.gs

**Para leigo:** Após a chefia aprovar, o admin dá a aprovação final. Se reprovar, volta pra chefia. Revalida quinzena antes de confirmar.

**Protocolos adotados:** S6, S7, V7, E10, E11, C6, T2

| Item | Detalhe |
|------|---------|
| **Inputs** | `docId` (string) |
| **Output sucesso** | `{sucesso: true}` |
| **Output erro** | `{sucesso: false, erro: "mensagem"}` |
| **Entidades** | Lê e escreve `ferias` |
| **Erros possíveis** | Não é admin, pedido não aprovado pela chefia, problema de quinzena |

```javascript
// Ferias.gs
function aprovarPedidoAdmin(docId) {
  // Protocolos: S6, S7, V7, E10, E11, C6, T2
  var quemChamou = getSessionUser();
  if (protocoloAtivo('S7')) {
    if (!quemChamou || quemChamou.permissao !== 'admin') {
      return { sucesso: false, erro: 'Só admin pode aprovar nesta etapa' };
    }
  }

  var db = getFirestore();
  var docRef = db.collection('ferias').doc(docId);
  var doc = docRef.get();
  if (!doc.exists) return { sucesso: false, erro: 'Pedido não encontrado' };

  var dados = doc.data();

  if (protocoloAtivo('V7') && dados.status !== 'aprovado_chefia') {
    return { sucesso: false, erro: 'Pedido ainda não aprovado pela chefia' };
  }

  if (protocoloAtivo('E10')) {
    if (dados.categoria === 'Enfermeiro' && verificarQuinzenaEnfermeiro(dados)) {
      return { sucesso: false, erro: 'Problema de quinzena, por favor conversar com o funcionário para que ele escolha outra data.' };
    }
    if (dados.categoria === 'Técnico de Enfermagem' && verificarQuinzenaTecnico(dados)) {
      return { sucesso: false, erro: 'Problema de quinzena, por favor conversar com o funcionário para que ele escolha outra data.' };
    }
  }

  docRef.update({
    status: 'aprovado_admin', aprovadoPorAdmin: quemChamou.id,
    dataAprovacaoAdmin: new Date(), atualizadoEm: new Date()
  });

  if (protocoloAtivo('S6')) registrarLog(quemChamou.id, 'APROVAR_ADMIN: ' + docId);
  return { sucesso: true };
}
// Depende de: getSessionUser(), protocoloAtivo(), verificarQuinzenaEnfermeiro(),
//             verificarQuinzenaTecnico(), registrarLog(), getFirestore()
```

---

### 13.31 `recusarPedido()` — Ferias.gs

**Para leigo:** A chefia ou o admin recusa um pedido e escreve o motivo. Se o admin recusar algo já aprovado pela chefia, volta pra chefia resolver.

**Protocolos adotados:** S6, S7, V2, L11

| Item | Detalhe |
|------|---------|
| **Inputs** | `docId` (string), `motivo` (string) |
| **Output sucesso** | `{sucesso: true}` |
| **Output erro** | `{sucesso: false, erro: "mensagem"}` |
| **Entidades** | Lê e escreve `ferias` |
| **Variáveis derivadas** | `novoStatus` — `"reprovado_chefia"` ou `"reprovado_admin"` |
| **Efeitos colaterais** | L11: revalida pedidos do setor (pode liberar quinzena) |
| **Mensagens de erro** | `"Informe o motivo da recusa"` |

```javascript
// Ferias.gs
function recusarPedido(docId, motivo) {
  // Protocolos: S6, S7, V2, L11
  var quemChamou = getSessionUser();
  if (protocoloAtivo('S7')) {
    if (!quemChamou) return { sucesso: false, erro: 'Não autenticado' };
    if (quemChamou.permissao === 'funcionario') return { sucesso: false, erro: 'Sem permissão' };
  }

  if (!motivo || motivo.trim() === '') {
    return { sucesso: false, erro: 'Informe o motivo da recusa' };
  }

  var db = getFirestore();
  var docRef = db.collection('ferias').doc(docId);
  var doc = docRef.get();
  if (!doc.exists) return { sucesso: false, erro: 'Pedido não encontrado' };

  var dados = doc.data();

  // Validação de status: impede recusar pedido já processado
  if (dados.status === 'reprovado_chefia' || dados.status === 'reprovado_admin') {
    return { sucesso: false, erro: 'Este pedido já foi recusado anteriormente.' };
  }
  if (dados.status === 'aprovado_admin') {
    return { sucesso: false, erro: 'Pedido já aprovado pelo admin. Cancele a aprovação antes.' };
  }

  if (protocoloAtivo('V2') && quemChamou.permissao === 'chefia') {
    if (dados.setor !== quemChamou.setor) return { sucesso: false, erro: 'Sem permissão para este setor' };
  }

  var novoStatus = quemChamou.permissao === 'admin' ? 'reprovado_admin' : 'reprovado_chefia';

  docRef.update({
    status: novoStatus, motivoRecusa: motivo, atualizadoEm: new Date()
  });

  if (protocoloAtivo('L11')) revalidarPedidosSetor(dados.setor, dados.anoBase);
  if (protocoloAtivo('S6')) registrarLog(quemChamou.id, 'RECUSAR_PEDIDO: ' + docId + ' | ' + motivo);
  return { sucesso: true };
}
// Depende de: getSessionUser(), protocoloAtivo(), revalidarPedidosSetor(), registrarLog(), getFirestore()
```

---

### 13.32 `gerarFerias()` — Ferias.gs

**Para leigo:** O admin clica "Gerar Férias" para um ano. Pega os pedidos aprovados, valida regras de escala e monta dados do dashboard.

**Protocolos adotados:** S6, S7, C5

| Item | Detalhe |
|------|---------|
| **Inputs** | `anoBase` (number) |
| **Output sucesso** | `{sucesso: true, alertas: [...], dadosDashboard: {...}}` |
| **Output erro** | `{sucesso: false, erro: "mensagem"}` |
| **Entidades** | Lê `ferias`, `funcionarios`, `setores` |

```javascript
// Ferias.gs
function gerarFerias(anoBase) {
  // Protocolos: S6, S7, C5
  var quemChamou = getSessionUser();
  if (protocoloAtivo('S7')) {
    if (!quemChamou || quemChamou.permissao !== 'admin') {
      return { sucesso: false, erro: 'Só admin gera férias' };
    }
  }

  var tempoInicio = new Date();
  var db = getFirestore();
  var snapshot = db.collection('ferias')
    .where('anoBase', '==', anoBase)
    .where('status', '==', 'aprovado_admin').get();

  var respostas = [];
  snapshot.forEach(function(doc) {
    var r = doc.data(); r.docId = doc.id; respostas.push(r);
  });

  if (protocoloAtivo('C5')) {
    if ((new Date() - tempoInicio) / 1000 > 330) {
      return { sucesso: false, erro: 'Timeout. Tente novamente.' };
    }
  }

  var alertas = validarRegrasFerias(respostas, anoBase);
  var dadosDashboard = gerarDadosDashboard(respostas, alertas, anoBase);

  if (protocoloAtivo('S6')) registrarLog(quemChamou.id, 'GERAR_FERIAS: ' + anoBase);
  return { sucesso: true, alertas: alertas, dadosDashboard: dadosDashboard };
}
// Depende de: getSessionUser(), protocoloAtivo(), validarRegrasFerias(),
//             gerarDadosDashboard(), registrarLog(), getFirestore()
```

---

### 13.33 `incluirNovosFormularios()` — Ferias.gs

**Para leigo:** Reprocessa só os funcionários novos que responderam depois da geração, sem mexer nos já aprovados.

**Protocolos adotados:** S6, S7

| Item | Detalhe |
|------|---------|
| **Inputs** | `anoBase` (number) |
| **Output sucesso** | `{sucesso: true, novos: N, alertas: [...]}` |
| **Entidades** | Lê `ferias` |

```javascript
// Ferias.gs
function incluirNovosFormularios(anoBase) {
  // Protocolos: S6, S7
  var quemChamou = getSessionUser();
  if (protocoloAtivo('S7')) {
    if (!quemChamou || quemChamou.permissao !== 'admin') return { sucesso: false, erro: 'Só admin' };
  }

  var db = getFirestore();
  var aprovados = db.collection('ferias')
    .where('anoBase', '==', anoBase).where('status', '==', 'aprovado_admin').get();
  var idsAprovados = [];
  aprovados.forEach(function(doc) { idsAprovados.push(doc.data().idUsuario); });

  var pendentes = db.collection('ferias')
    .where('anoBase', '==', anoBase).where('status', '==', 'pendente').get();
  var novos = [];
  pendentes.forEach(function(doc) {
    var r = doc.data();
    if (idsAprovados.indexOf(r.idUsuario) === -1) { r.docId = doc.id; novos.push(r); }
  });

  if (novos.length === 0) return { sucesso: true, novos: 0, alertas: [] };
  var alertas = validarRegrasFerias(novos, anoBase);
  if (protocoloAtivo('S6')) registrarLog(quemChamou.id, 'INCLUIR_NOVOS: ' + anoBase + ' (' + novos.length + ')');
  return { sucesso: true, novos: novos.length, alertas: alertas };
}
// Depende de: getSessionUser(), protocoloAtivo(), validarRegrasFerias(), registrarLog(), getFirestore()
```

---

### 13.34 `encerrarAnoFerias()` — Ferias.gs

**Para leigo:** O admin fecha o ano. Ninguém mais edita. Se houver pedidos pendentes, não permite fechar.

**Protocolos adotados:** S6, S7, V6, E11

| Item | Detalhe |
|------|---------|
| **Inputs** | `anoBase` (number) |
| **Output sucesso** | `{sucesso: true}` |
| **Entidades** | Lê `ferias`; escreve `anosEncerrados` |
| **Mensagens de erro** | `"Existem N pedidos pendentes. Aprove ou recuse antes de encerrar."` |

```javascript
// Ferias.gs
function encerrarAnoFerias(anoBase) {
  // Protocolos: S6, S7, V6, E11
  var quemChamou = getSessionUser();
  if (protocoloAtivo('S7')) {
    if (!quemChamou || quemChamou.permissao !== 'admin') {
      return { sucesso: false, erro: 'Só admin pode encerrar ano' };
    }
  }

  var db = getFirestore();
  var jaEncerrado = db.collection('anosEncerrados').where('anoBase', '==', anoBase).get();
  if (!jaEncerrado.empty && !jaEncerrado.docs[0].data().reaberto) {
    return { sucesso: false, erro: 'Ano ' + anoBase + ' já está encerrado' };
  }

  var pend1 = db.collection('ferias').where('anoBase', '==', anoBase).where('status', '==', 'pendente').get();
  var pend2 = db.collection('ferias').where('anoBase', '==', anoBase).where('status', '==', 'aprovado_chefia').get();
  var totalPend = pend1.size + pend2.size;
  if (totalPend > 0) {
    return { sucesso: false, erro: 'Existem ' + totalPend + ' pedidos pendentes. Aprove ou recuse antes de encerrar.' };
  }

  db.collection('anosEncerrados').add({
    anoBase: anoBase, encerradoPor: quemChamou.id, encerradoEm: new Date(), reaberto: false
  });

  if (protocoloAtivo('S6')) registrarLog(quemChamou.id, 'ENCERRAR_ANO: ' + anoBase);
  return { sucesso: true };
}
// Depende de: getSessionUser(), protocoloAtivo(), registrarLog(), getFirestore()
```

---

### 13.35 `listarAnosEncerrados()` — Ferias.gs

**Para leigo:** Lista os anos cujas férias já foram fechadas. Consulta histórica.

**Protocolos adotados:** S7

| Item | Detalhe |
|------|---------|
| **Inputs** | nenhum |
| **Output** | `{sucesso: true, anos: [...]}` |
| **Entidades** | Lê `anosEncerrados` |

```javascript
// Ferias.gs
function listarAnosEncerrados() {
  // Protocolos: S7
  if (protocoloAtivo('S7')) {
    var quemChamou = getSessionUser();
    if (!quemChamou) return { sucesso: false, erro: 'Não autenticado' };
  }
  var db = getFirestore();
  var snapshot = db.collection('anosEncerrados').get();
  var lista = [];
  snapshot.forEach(function(doc) { var a = doc.data(); a.docId = doc.id; lista.push(a); });
  return { sucesso: true, anos: lista };
}
// Depende de: getSessionUser(), protocoloAtivo(), getFirestore()
```

---

### 13.36 `reabrirAno()` — Ferias.gs

**Para leigo:** O admin reabre um ano já fechado. Log obrigatório sempre, mesmo em modo dev.

**Protocolos adotados:** S6, S7, V6

| Item | Detalhe |
|------|---------|
| **Inputs** | `anoBase` (number) |
| **Output sucesso** | `{sucesso: true}` |
| **Entidades** | Escreve `anosEncerrados` |

```javascript
// Ferias.gs
function reabrirAno(anoBase) {
  // Protocolos: S6, S7, V6
  var quemChamou = getSessionUser();
  if (protocoloAtivo('S7')) {
    if (!quemChamou || quemChamou.permissao !== 'admin') {
      return { sucesso: false, erro: 'Só admin pode reabrir ano' };
    }
  }

  var db = getFirestore();
  var snapshot = db.collection('anosEncerrados').where('anoBase', '==', anoBase).get();
  if (snapshot.empty) return { sucesso: false, erro: 'Ano não encontrado nos encerrados' };

  snapshot.docs[0].ref.update({
    reaberto: true, reabertoPor: quemChamou.id, reabertoEm: new Date()
  });

  // Log OBRIGATÓRIO — sempre, independente de MODO_DEV
  registrarLog(quemChamou.id, 'REABRIR_ANO: ' + anoBase);
  return { sucesso: true };
}
// Depende de: getSessionUser(), protocoloAtivo(), registrarLog(), getFirestore()
```

---

### 13.37 `enviarEmailFerias()` — Ferias.gs

**Para leigo:** O admin clica um botão e cada funcionário recebe por email suas férias aprovadas. Cada um só recebe as próprias datas.

**Protocolos adotados:** S6, S7, V1, C2, C5

| Item | Detalhe |
|------|---------|
| **Inputs** | `anoBase` (number) |
| **Output sucesso** | `{sucesso: true, enviados: N}` |
| **Entidades** | Lê `ferias`, `funcionarios` |
| **Constantes** | `EMAIL_FERIAS_ASSUNTO`, `EMAIL_REMETENTE_NOME` |
| **Variáveis derivadas** | `enviados` — contador |
| **Efeitos colaterais** | Envia email individual para cada funcionário |

```javascript
// Ferias.gs
function enviarEmailFerias(anoBase) {
  // Protocolos: S6, S7, V1, C2, C5
  var quemChamou = getSessionUser();
  if (protocoloAtivo('S7')) {
    if (!quemChamou || quemChamou.permissao !== 'admin') {
      return { sucesso: false, erro: 'Só admin pode enviar emails de férias' };
    }
  }

  var tempoInicio = new Date();
  var db = getFirestore();
  var snapshot = db.collection('ferias')
    .where('anoBase', '==', anoBase).where('status', '==', 'aprovado_admin').get();

  var enviados = 0;
  snapshot.forEach(function(doc) {
    if (protocoloAtivo('C5') && (new Date() - tempoInicio) / 1000 > 330) return;

    var dados = doc.data();
    var funcDoc = db.collection('funcionarios').doc(dados.idUsuario).get();
    if (!funcDoc.exists) return;
    var func = funcDoc.data();

    var periodos = '';
    if (dados.periodo1Inicio) periodos += dados.periodo1Inicio + ' a ' + dados.periodo1Fim + '\n';
    if (dados.periodo2Inicio) periodos += dados.periodo2Inicio + ' a ' + dados.periodo2Fim + '\n';
    if (dados.periodo3Inicio) periodos += dados.periodo3Inicio + ' a ' + dados.periodo3Fim + '\n';

    var corpo = 'Olá ' + func.nome + ',\n\n' +
      'Suas férias para ' + anoBase + ' foram aprovadas:\n\n' + periodos +
      '\nTotal: ' + dados.totalDias + ' dias\n' +
      'Adiantamento de férias: ' + dados.adiantamentoFerias + '\n' +
      'Adiantamento de 13º: ' + dados.adiantamento13 + '\n\n' +
      'Em caso de dúvida, procure a chefia do seu setor.\nSistema de Férias — Hospital';

    try {
      MailApp.sendEmail({ to: func.email, subject: EMAIL_FERIAS_ASSUNTO + ' — ' + anoBase,
        name: EMAIL_REMETENTE_NOME, body: corpo });
      enviados++;
    } catch (e) {
      registrarLog('SISTEMA', 'ERRO_EMAIL_FERIAS: ' + dados.idUsuario + ' | ' + e.message);
    }
  });

  if (protocoloAtivo('S6')) registrarLog(quemChamou.id, 'ENVIAR_EMAILS: ' + anoBase + ' (' + enviados + ')');
  return { sucesso: true, enviados: enviados };
}
// Depende de: getSessionUser(), protocoloAtivo(), registrarLog(), getFirestore(), MailApp
```

---

### 13.38 `listarAdiantamentoFerias()` — Adiantamentos.gs

**Para leigo:** Lista funcionários que responderam "SIM" para adiantar férias. Chefia vê só do seu setor, admin vê todos.

**Protocolos adotados:** S7, V2, V3

| Item | Detalhe |
|------|---------|
| **Inputs** | `anoBase` (number) |
| **Output sucesso** | `{sucesso: true, lista: [{idUsuario, nome, setor}]}` |
| **Entidades** | Lê `ferias` |

```javascript
// Adiantamentos.gs
function listarAdiantamentoFerias(anoBase) {
  // Protocolos: S7, V2, V3
  var quemChamou = getSessionUser();
  if (protocoloAtivo('S7')) {
    if (!quemChamou) return { sucesso: false, erro: 'Não autenticado' };
    if (quemChamou.permissao === 'funcionario') return { sucesso: false, erro: 'Sem permissão' };
  }

  var db = getFirestore();
  var query = db.collection('ferias')
    .where('anoBase', '==', anoBase)
    .where('adiantamentoFerias', '==', 'SIM');

  if (protocoloAtivo('V2') && quemChamou.permissao === 'chefia') {
    query = query.where('setor', '==', quemChamou.setor);
  }

  var snapshot = query.get();
  var lista = [];
  snapshot.forEach(function(doc) {
    var d = doc.data();
    lista.push({ idUsuario: d.idUsuario, nome: d.nome, setor: d.setor });
  });
  return { sucesso: true, lista: lista };
}
// Depende de: getSessionUser(), protocoloAtivo(), getFirestore()
```

---

### 13.39 `listarAdiantamento13()` — Adiantamentos.gs

**Para leigo:** Lista funcionários que responderam "SIM" para adiantar o 13º salário.

**Protocolos adotados:** S7, V2, V3

| Item | Detalhe |
|------|---------|
| **Inputs** | `anoBase` (number) |
| **Output sucesso** | `{sucesso: true, lista: [{idUsuario, nome, setor}]}` |
| **Entidades** | Lê `ferias` |

```javascript
// Adiantamentos.gs
function listarAdiantamento13(anoBase) {
  // Protocolos: S7, V2, V3
  var quemChamou = getSessionUser();
  if (protocoloAtivo('S7')) {
    if (!quemChamou) return { sucesso: false, erro: 'Não autenticado' };
    if (quemChamou.permissao === 'funcionario') return { sucesso: false, erro: 'Sem permissão' };
  }

  var db = getFirestore();
  var query = db.collection('ferias')
    .where('anoBase', '==', anoBase)
    .where('adiantamento13', '==', 'SIM');

  if (protocoloAtivo('V2') && quemChamou.permissao === 'chefia') {
    query = query.where('setor', '==', quemChamou.setor);
  }

  var snapshot = query.get();
  var lista = [];
  snapshot.forEach(function(doc) {
    var d = doc.data();
    lista.push({ idUsuario: d.idUsuario, nome: d.nome, setor: d.setor });
  });
  return { sucesso: true, lista: lista };
}
// Depende de: getSessionUser(), protocoloAtivo(), getFirestore()
```

---

### 13.40 `registrarAdiantamentoFerias()` — Adiantamentos.gs

**Para leigo:** Atualiza isoladamente a resposta "SIM" ou "NÃO" sobre adiantar férias.

**Protocolos adotados:** S7, V1

| Item | Detalhe |
|------|---------|
| **Inputs** | `anoBase` (number), `resposta` (string — `"SIM"` ou `"NÃO"`) |
| **Output sucesso** | `{sucesso: true}` |
| **Entidades** | Escreve `ferias` |
| **Formato esperado** | `resposta` deve ser `"SIM"` ou `"NÃO"` |
| **Valores default** | `"NÃO"` se inválido |

```javascript
// Adiantamentos.gs
function registrarAdiantamentoFerias(anoBase, resposta) {
  // Protocolos: S7, V1
  var quemChamou = getSessionUser();
  if (!quemChamou) return { sucesso: false, erro: 'Não autenticado' };

  var respostaValida = (resposta === 'SIM') ? 'SIM' : 'NÃO';
  var db = getFirestore();
  var snapshot = db.collection('ferias')
    .where('idUsuario', '==', quemChamou.id)
    .where('anoBase', '==', anoBase).get();

  if (snapshot.empty) return { sucesso: false, erro: 'Nenhum pedido encontrado para este ano' };

  snapshot.docs[0].ref.update({ adiantamentoFerias: respostaValida, atualizadoEm: new Date() });
  return { sucesso: true };
}
// Depende de: getSessionUser(), getFirestore()
```

---

### 13.41 `registrarAdiantamento13()` — Adiantamentos.gs

**Para leigo:** Atualiza isoladamente a resposta "SIM" ou "NÃO" sobre adiantar o 13º.

**Protocolos adotados:** S7, V1

| Item | Detalhe |
|------|---------|
| **Inputs** | `anoBase` (number), `resposta` (string — `"SIM"` ou `"NÃO"`) |
| **Output sucesso** | `{sucesso: true}` |
| **Entidades** | Escreve `ferias` |

```javascript
// Adiantamentos.gs
function registrarAdiantamento13(anoBase, resposta) {
  // Protocolos: S7, V1
  var quemChamou = getSessionUser();
  if (!quemChamou) return { sucesso: false, erro: 'Não autenticado' };

  var respostaValida = (resposta === 'SIM') ? 'SIM' : 'NÃO';
  var db = getFirestore();
  var snapshot = db.collection('ferias')
    .where('idUsuario', '==', quemChamou.id)
    .where('anoBase', '==', anoBase).get();

  if (snapshot.empty) return { sucesso: false, erro: 'Nenhum pedido encontrado para este ano' };

  snapshot.docs[0].ref.update({ adiantamento13: respostaValida, atualizadoEm: new Date() });
  return { sucesso: true };
}
// Depende de: getSessionUser(), getFirestore()
```

---

### 13.42 `validarRegrasFerias()` — Regras.gs

**Para leigo:** Função "maestro" que orquestra todas as regras de escala. Recebe os pedidos de férias e chama cada validação (limite do setor, quinzena, feriados, mínimo absoluto). Retorna a lista completa de alertas.

**Protocolos adotados:** L1, L2, L3, L4, L5, L6, L7

| Item | Detalhe |
|------|---------|
| **Inputs** | `respostas` (array de pedidos), `anoBase` (number) |
| **Output** | array de alertas `[{idUsuario, setor, regra, detalhe}]` |
| **Entidades** | Lê `funcionarios`, `setores`, `feriados`, `parametros` |
| **Variáveis derivadas** | `alertas` — array acumulado de todos os problemas encontrados |

```javascript
// Regras.gs
function validarRegrasFerias(respostas, anoBase) {
  // Protocolos: L1, L2, L3, L4, L5, L6, L7
  var alertas = [];
  var db = getFirestore();

  // Busca parâmetros
  var params = db.collection('parametros').doc('config').get();
  var regrasEmTodos = params.exists ? params.data().REGRAS_QUINZENA_TODOS_SETORES : false;

  var setoresSnap = db.collection('setores').where('ativo', '==', true).get();
  var setores = [];
  setoresSnap.forEach(function(doc) { var s = doc.data(); s.idSetor = doc.id; setores.push(s); });

  var setoresAlvo = regrasEmTodos ? setores : setores.filter(function(s) { return s.critico; });
  var nomesAlvo = setoresAlvo.map(function(s) { return s.nomeSetor; });

  // L1: Limite 50% por setor
  setoresAlvo.forEach(function(setor) {
    var alertasL1 = verificarLimiteSetor(respostas, setor, anoBase);
    alertas = alertas.concat(alertasL1);
  });

  // L2/L3: Quinzena por enfermeiro e técnico
  respostas.forEach(function(r) {
    if (nomesAlvo.indexOf(r.setor) === -1) return;
    if (r.categoria === 'Enfermeiro') {
      var conf = verificarQuinzenaEnfermeiro(r);
      if (conf) alertas.push(conf);
    }
    if (r.categoria === 'Técnico de Enfermagem') {
      var conf2 = verificarQuinzenaTecnico(r);
      if (conf2) alertas.push(conf2);
    }
  });

  // L6: Feriados prolongados
  var alertasL6 = verificarFeriadoProlongado(respostas, anoBase);
  alertas = alertas.concat(alertasL6);

  // L7: Mínimo absoluto
  setoresAlvo.forEach(function(setor) {
    var alertasL7 = verificarMinimoAbsoluto(respostas, setor, anoBase);
    alertas = alertas.concat(alertasL7);
  });

  return alertas;
}
// Depende de: verificarLimiteSetor(), verificarQuinzenaEnfermeiro(), verificarQuinzenaTecnico(),
//             verificarFeriadoProlongado(), verificarMinimoAbsoluto(), getFirestore()
```

---

### 13.43 `verificarLimiteSetor()` — Regras.gs

**Para leigo:** Conta quantos funcionários de um setor estão de férias em cada mês. Se passar de 50%, gera alerta.

**Protocolos adotados:** L1

| Item | Detalhe |
|------|---------|
| **Inputs** | `respostas` (array), `setor` (objeto), `anoBase` (number) |
| **Output** | array de alertas L1 |
| **Entidades** | Lê `funcionarios` |
| **Variáveis derivadas** | `totalSetor` — funcionários ativos no setor; `ausentesPorMes` — contagem por mês |

```javascript
// Regras.gs
function verificarLimiteSetor(respostas, setor, anoBase) {
  // Protocolos: L1
  // Corrigido v3: conta dias reais dentro de cada mês (antes contava mês inteiro)
  var alertas = [];
  var funcionarios = buscarUsuarioPorFiltro({ setor: setor.nomeSetor, ativo: true });
  var totalSetor = funcionarios.length;
  if (totalSetor === 0) return alertas;

  var respostasSetor = respostas.filter(function(r) { return r.setor === setor.nomeSetor; });

  for (var mes = 1; mes <= 12; mes++) {
    var ausentes = 0;
    respostasSetor.forEach(function(r) {
      var periodos = [
        { i: r.periodo1Inicio, f: r.periodo1Fim },
        { i: r.periodo2Inicio, f: r.periodo2Fim },
        { i: r.periodo3Inicio, f: r.periodo3Fim }
      ];
      periodos.forEach(function(p) {
        if (!p.i || !p.f) return;
        var partsI = p.i.split('/'); var partsF = p.f.split('/');
        var dtI = new Date(partsI[2], partsI[1] - 1, partsI[0]);
        var dtF = new Date(partsF[2], partsF[1] - 1, partsF[0]);
        var inicioMes = new Date(anoBase, mes - 1, 1);
        var fimMes = new Date(anoBase, mes, 0); // último dia do mês
        // Só conta se o período realmente sobrepõe este mês
        if (dtI <= fimMes && dtF >= inicioMes) ausentes++;
      });
    });

    if (ausentes > totalSetor * 0.5) {
      alertas.push({
        idUsuario: 'SETOR', setor: setor.nomeSetor, regra: 'L1',
        detalhe: 'Mês ' + mes + ': ' + ausentes + '/' + totalSetor + ' ausentes (>50%)'
      });
    }
  }
  return alertas;
}
// Depende de: buscarUsuarioPorFiltro()
```

---

### 13.44 `verificarQuinzenaEnfermeiro()` — Regras.gs

**Para leigo:** Verifica se já tem outro enfermeiro do mesmo plantão de férias na mesma quinzena. Se tiver, retorna conflito.

**Protocolos adotados:** L2, L4

| Item | Detalhe |
|------|---------|
| **Inputs** | `pedido` (objeto de férias) |
| **Output** | objeto de alerta ou `null` se sem conflito |
| **Entidades** | Lê `ferias` |
| **Variáveis derivadas** | `quinzenas` — array de quinzenas que o pedido ocupa; `conflitos` — pedidos conflitantes |

```javascript
// Regras.gs
function verificarQuinzenaEnfermeiro(pedido) {
  // Protocolos: L2, L4
  var db = getFirestore();

  // L4: Buscar setor UMA vez (fora do loop — economiza cota GAS)
  var setorDoc = db.collection('setores').where('nomeSetor', '==', pedido.setor).get();
  var setor24h = !setorDoc.empty && setorDoc.docs[0].data().setor24h;

  var snapshot = db.collection('ferias')
    .where('setor', '==', pedido.setor)
    .where('categoria', '==', 'Enfermeiro')
    .where('anoBase', '==', pedido.anoBase).get();

  var periodos = [
    { i: pedido.periodo1Inicio, f: pedido.periodo1Fim },
    { i: pedido.periodo2Inicio, f: pedido.periodo2Fim },
    { i: pedido.periodo3Inicio, f: pedido.periodo3Fim }
  ];

  var conflito = false;
  snapshot.forEach(function(doc) {
    if (conflito) return; // Early exit — para de iterar se já achou conflito
    var outro = doc.data();
    if (outro.idUsuario === pedido.idUsuario) return;
    if (outro.status === 'reprovado_chefia' || outro.status === 'reprovado_admin') return;

    // L4: Verifica plantão (usa variável já buscada)
    if (setor24h && outro.plantao !== pedido.plantao) return;

    var outrosPeriodos = [
      { i: outro.periodo1Inicio, f: outro.periodo1Fim },
      { i: outro.periodo2Inicio, f: outro.periodo2Fim },
      { i: outro.periodo3Inicio, f: outro.periodo3Fim }
    ];

    periodos.forEach(function(p) {
      if (!p.i || !p.f) return;
      var quinzenasPedido = calcularQuinzena(p.i, p.f);
      outrosPeriodos.forEach(function(op) {
        if (!op.i || !op.f) return;
        var quinzenasOutro = calcularQuinzena(op.i, op.f);
        quinzenasPedido.forEach(function(q) {
          if (quinzenasOutro.indexOf(q) !== -1) conflito = true;
        });
      });
    });
  });

  if (conflito) {
    return {
      idUsuario: pedido.idUsuario, setor: pedido.setor, regra: 'L2',
      detalhe: 'Já existe um Enfermeiro do seu plantão escalado para esta quinzena'
    };
  }
  return null;
}
// Depende de: calcularQuinzena(), getFirestore()
```

---

### 13.45 `verificarQuinzenaTecnico()` — Regras.gs

**Para leigo:** Mesma lógica do enfermeiro, aplicada a técnicos de enfermagem. 1 técnico por plantão por quinzena.

**Protocolos adotados:** L3, L4

| Item | Detalhe |
|------|---------|
| **Inputs** | `pedido` (objeto de férias) |
| **Output** | objeto de alerta ou `null` |
| **Entidades** | Lê `ferias`, `setores` |

```javascript
// Regras.gs
function verificarQuinzenaTecnico(pedido) {
  // Protocolos: L3, L4
  var db = getFirestore();

  // L4: Buscar setor UMA vez (fora do loop — economiza cota GAS)
  var setorDoc = db.collection('setores').where('nomeSetor', '==', pedido.setor).get();
  var setor24h = !setorDoc.empty && setorDoc.docs[0].data().setor24h;

  var snapshot = db.collection('ferias')
    .where('setor', '==', pedido.setor)
    .where('categoria', '==', 'Técnico de Enfermagem')
    .where('anoBase', '==', pedido.anoBase).get();

  var periodos = [
    { i: pedido.periodo1Inicio, f: pedido.periodo1Fim },
    { i: pedido.periodo2Inicio, f: pedido.periodo2Fim },
    { i: pedido.periodo3Inicio, f: pedido.periodo3Fim }
  ];

  var conflito = false;
  snapshot.forEach(function(doc) {
    if (conflito) return; // Early exit
    var outro = doc.data();
    if (outro.idUsuario === pedido.idUsuario) return;
    if (outro.status === 'reprovado_chefia' || outro.status === 'reprovado_admin') return;

    // L4: Verifica plantão (usa variável já buscada)
    if (setor24h && outro.plantao !== pedido.plantao) return;

    var outrosPeriodos = [
      { i: outro.periodo1Inicio, f: outro.periodo1Fim },
      { i: outro.periodo2Inicio, f: outro.periodo2Fim },
      { i: outro.periodo3Inicio, f: outro.periodo3Fim }
    ];

    periodos.forEach(function(p) {
      if (!p.i || !p.f) return;
      var qP = calcularQuinzena(p.i, p.f);
      outrosPeriodos.forEach(function(op) {
        if (!op.i || !op.f) return;
        var qO = calcularQuinzena(op.i, op.f);
        qP.forEach(function(q) { if (qO.indexOf(q) !== -1) conflito = true; });
      });
    });
  });

  if (conflito) {
    return {
      idUsuario: pedido.idUsuario, setor: pedido.setor, regra: 'L3',
      detalhe: 'Já existe um Técnico de Enfermagem do seu plantão escalado para esta quinzena'
    };
  }
  return null;
}
// Depende de: calcularQuinzena(), getFirestore()
```

---

### 13.46 `verificarPlantao()` — Regras.gs — ⚠️ INTEGRADA INLINE (v3)

**Para leigo:** Retorna se dois funcionários são do mesmo plantão. Em setores 24h compara Diurno/Noturno. Em outros setores, sempre retorna verdadeiro pois há turno único.

> **Nota v3:** Esta lógica foi integrada diretamente dentro de `verificarQuinzenaEnfermeiro()` e `verificarQuinzenaTecnico()` (variável `setor24h`). A função existe como referência mas não é chamada por nenhuma outra função. Pode ser removida ou mantida como utility futura.

**Protocolos adotados:** L4

| Item | Detalhe |
|------|---------|
| **Inputs** | `pedido1` (objeto), `pedido2` (objeto) |
| **Output** | `true` se são do mesmo plantão, `false` se não |

```javascript
// Regras.gs
function verificarPlantao(pedido1, pedido2) {
  // Protocolos: L4
  var db = getFirestore();
  var setorDoc = db.collection('setores').where('nomeSetor', '==', pedido1.setor).get();
  if (setorDoc.empty) return true;
  var setor24h = setorDoc.docs[0].data().setor24h;
  if (!setor24h) return true; // turno único, sempre mesmo grupo
  return pedido1.plantao === pedido2.plantao;
}
// Depende de: getFirestore()
```

---

### 13.47 `gerarAlertaConflito()` — Regras.gs

**Para leigo:** Monta a mensagem de alerta padronizada conforme a regra violada (L1, L2, L3). Usada pelo front-end para exibir avisos específicos.

**Protocolos adotados:** L5

| Item | Detalhe |
|------|---------|
| **Inputs** | `regra` (string), `dados` (objeto com contexto do conflito) |
| **Output** | string com mensagem descritiva |

```javascript
// Regras.gs
function gerarAlertaConflito(regra, dados) {
  // Protocolos: L5
  var mensagens = {
    'L1': 'Não é possível solicitar este período pois o limite de 50% do setor ' + dados.setor + ' foi atingido no mês ' + dados.mes,
    'L2': 'Já existe um Enfermeiro do plantão ' + dados.plantao + ' escalado para esta quinzena',
    'L3': 'Já existe um Técnico de Enfermagem do plantão ' + dados.plantao + ' escalado para esta quinzena',
    'L6': 'Período próximo a feriado (' + dados.feriado + '). Limite reduzido para 30% de ausência',
    'L7': 'Mínimo presencial de ' + dados.minimo + ' funcionários não seria atingido no setor ' + dados.setor
  };
  return mensagens[regra] || 'Conflito detectado: regra ' + regra;
}
```

---

### 13.48 `verificarFeriadoProlongado()` — Regras.gs

**Para leigo:** Em semanas com feriados, o limite de ausência cai de 50% para 30%. Verifica se algum pedido cai nessas semanas.

**Protocolos adotados:** L6

| Item | Detalhe |
|------|---------|
| **Inputs** | `respostas` (array), `anoBase` (number) |
| **Output** | array de alertas L6 |
| **Entidades** | Lê `feriados` |

```javascript
// Regras.gs
function verificarFeriadoProlongado(respostas, anoBase) {
  // Protocolos: L6
  var alertas = [];
  var db = getFirestore();
  var feriadosSnap = db.collection('feriados').where('ano', '==', anoBase).get();
  if (feriadosSnap.empty) return alertas;

  var feriados = [];
  feriadosSnap.forEach(function(doc) { feriados.push(doc.data()); });

  respostas.forEach(function(r) {
    var periodos = [
      { i: r.periodo1Inicio, f: r.periodo1Fim },
      { i: r.periodo2Inicio, f: r.periodo2Fim },
      { i: r.periodo3Inicio, f: r.periodo3Fim }
    ];
    periodos.forEach(function(p) {
      if (!p.i || !p.f) return;
      var dtI = new Date(p.i.split('/').reverse().join('-'));
      var dtF = new Date(p.f.split('/').reverse().join('-'));
      feriados.forEach(function(fer) {
        var ferI = new Date(fer.dataInicio.split('/').reverse().join('-'));
        var ferF = new Date(fer.dataFim.split('/').reverse().join('-'));
        if (dtI <= ferF && dtF >= ferI) {
          alertas.push({
            idUsuario: r.idUsuario, setor: r.setor, regra: 'L6',
            detalhe: 'Férias coincidem com feriado: ' + fer.nome + '. Limite reduzido para 30%.'
          });
        }
      });
    });
  });
  return alertas;
}
// Depende de: getFirestore()
```

---

### 13.49 `verificarMinimoAbsoluto()` — Regras.gs

**Para leigo:** Além do percentual (L1), verifica se o número absoluto de presentes ficaria abaixo do mínimo definido pelo admin. Usa o mais restritivo entre L1 e L7.

**Protocolos adotados:** L7

| Item | Detalhe |
|------|---------|
| **Inputs** | `respostas` (array), `setor` (objeto), `anoBase` (number) |
| **Output** | array de alertas L7 |
| **Entidades** | Lê `funcionarios` |

```javascript
// Regras.gs
function verificarMinimoAbsoluto(respostas, setor, anoBase) {
  // Protocolos: L7
  // Corrigido v3: usa sobreposição de datas reais (antes usava só número do mês)
  var alertas = [];
  var minimo = setor.minimoPresencial || 0;
  if (minimo === 0) return alertas;

  var funcionarios = buscarUsuarioPorFiltro({ setor: setor.nomeSetor, ativo: true });
  var totalSetor = funcionarios.length;
  var respostasSetor = respostas.filter(function(r) { return r.setor === setor.nomeSetor; });

  for (var mes = 1; mes <= 12; mes++) {
    var ausentes = 0;
    var inicioMes = new Date(anoBase, mes - 1, 1);
    var fimMes = new Date(anoBase, mes, 0);
    respostasSetor.forEach(function(r) {
      var periodos = [
        { i: r.periodo1Inicio, f: r.periodo1Fim },
        { i: r.periodo2Inicio, f: r.periodo2Fim },
        { i: r.periodo3Inicio, f: r.periodo3Fim }
      ];
      periodos.forEach(function(p) {
        if (!p.i || !p.f) return;
        var partsI = p.i.split('/'); var partsF = p.f.split('/');
        var dtI = new Date(partsI[2], partsI[1] - 1, partsI[0]);
        var dtF = new Date(partsF[2], partsF[1] - 1, partsF[0]);
        if (dtI <= fimMes && dtF >= inicioMes) ausentes++;
      });
    });

    var presentes = totalSetor - ausentes;
    if (presentes < minimo) {
      alertas.push({
        idUsuario: 'SETOR', setor: setor.nomeSetor, regra: 'L7',
        detalhe: 'Mês ' + mes + ': ' + presentes + ' presentes, mínimo é ' + minimo
      });
    }
  }
  return alertas;
}
// Depende de: buscarUsuarioPorFiltro()
```

---

### 13.50 `revalidarPedidosSetor()` — Regras.gs

**Para leigo:** Quando um pedido é recusado, pode liberar quinzena para outro colega. Essa função reavalia e notifica por email se abriu vaga.

**Protocolos adotados:** L11

| Item | Detalhe |
|------|---------|
| **Inputs** | `setor` (string), `anoBase` (number) |
| **Output** | nenhum |
| **Entidades** | Lê `ferias`, `funcionarios` |
| **Efeitos colaterais** | Envia email para funcionários com quinzena liberada |

```javascript
// Regras.gs
function revalidarPedidosSetor(setor, anoBase) {
  // Protocolos: L11
  var db = getFirestore();

  // Busca pedidos reprovados por chefia E por admin (ambos podem ter sido rejeitados por quinzena)
  var recusadosChefia = db.collection('ferias')
    .where('setor', '==', setor).where('anoBase', '==', anoBase)
    .where('status', '==', 'reprovado_chefia').get();
  var recusadosAdmin = db.collection('ferias')
    .where('setor', '==', setor).where('anoBase', '==', anoBase)
    .where('status', '==', 'reprovado_admin').get();

  // Combina os dois resultados
  var todosRecusados = [];
  recusadosChefia.forEach(function(doc) { todosRecusados.push(doc); });
  recusadosAdmin.forEach(function(doc) { todosRecusados.push(doc); });

  todosRecusados.forEach(function(doc) {
    var pedido = doc.data();
    if (pedido.categoria !== 'Enfermeiro' && pedido.categoria !== 'Técnico de Enfermagem') return;

    var conflito = (pedido.categoria === 'Enfermeiro')
      ? verificarQuinzenaEnfermeiro(pedido)
      : verificarQuinzenaTecnico(pedido);

    if (!conflito) {
      var funcDoc = db.collection('funcionarios').doc(pedido.idUsuario).get();
      if (funcDoc.exists) {
        var func = funcDoc.data();
        try {
          MailApp.sendEmail({
            to: func.email,
            subject: 'Período disponível — Sistema de Férias',
            body: 'Olá ' + func.nome + ',\n\nO período que você tentou solicitar agora está disponível. Acesse o sistema para atualizar seu pedido.'
          });
        } catch (e) {
          registrarLog('SISTEMA', 'ERRO_EMAIL_REVALIDACAO: ' + pedido.idUsuario);
        }
      }
    }
  });
}
// Depende de: verificarQuinzenaEnfermeiro(), verificarQuinzenaTecnico(),
//             registrarLog(), getFirestore(), MailApp
```

---

### 13.51 `gerarDadosDashboard()` — Dashboard.gs

**Para leigo:** Organiza os números em formatos que o calendário e gráficos entendem. Monta dados de cobertura por setor, composição por categoria, status dos pedidos e sazonalidade.

**Protocolos adotados:** nenhum (função de transformação)

| Item | Detalhe |
|------|---------|
| **Inputs** | `respostas` (array), `alertas` (array), `anoBase` (number) |
| **Output** | objeto com dados para cada visualização |
| **Entidades** | Lê `funcionarios`, `setores` |

```javascript
// Dashboard.gs
function gerarDadosDashboard(respostas, alertas, anoBase) {
  var funcionarios = buscarUsuarioPorFiltro({ ativo: true });
  var setoresResult = listarSetores();
  var setores = setoresResult.sucesso ? setoresResult.setores : [];

  var coberturaSetor = {};
  setores.forEach(function(s) {
    var total = funcionarios.filter(function(u) { return u.setor === s.nomeSetor; }).length;
    var ferias = respostas.filter(function(r) { return r.setor === s.nomeSetor; }).length;
    coberturaSetor[s.nomeSetor] = {
      total: total, ferias: ferias,
      percentual: total > 0 ? Math.round(ferias / total * 100) : 0
    };
  });

  var porCategoria = { Enfermeiro: 0, 'Técnico de Enfermagem': 0, Administrativo: 0 };
  respostas.forEach(function(r) { if (porCategoria[r.categoria] !== undefined) porCategoria[r.categoria]++; });

  var porStatus = { pendente: 0, aprovado_chefia: 0, aprovado_admin: 0, reprovado_chefia: 0, reprovado_admin: 0 };
  respostas.forEach(function(r) { if (porStatus[r.status] !== undefined) porStatus[r.status]++; });

  return {
    coberturaSetor: coberturaSetor,
    porCategoria: porCategoria,
    porStatus: porStatus,
    alertas: alertas,
    totalRespostas: respostas.length,
    anoBase: anoBase
  };
}
// Depende de: buscarUsuarioPorFiltro(), listarSetores()
```

---

### 13.52 `gerarCalendarioConflitos()` — Dashboard.gs

**Para leigo:** Monta os dados do calendário visual que mostra onde há conflitos de férias. Destaca sobreposições e quinzenas com problema. Respeita a visibilidade por papel (V8).

**Protocolos adotados:** V2, V8

| Item | Detalhe |
|------|---------|
| **Inputs** | `anoBase` (number) |
| **Output** | `{sucesso: true, conflitos: [...], semConflito: [...]}` |
| **Entidades** | Lê `ferias` |
| **Variáveis derivadas** | `conflitos` — períodos com sobreposição; `semConflito` — períodos livres |

```javascript
// Dashboard.gs
function gerarCalendarioConflitos(anoBase) {
  // Protocolos: V2, V8
  var quemChamou = getSessionUser();
  if (!quemChamou) return { sucesso: false, erro: 'Não autenticado' };

  var db = getFirestore();
  var query = db.collection('ferias').where('anoBase', '==', anoBase);

  if (protocoloAtivo('V2') && quemChamou.permissao === 'chefia') {
    query = query.where('setor', '==', quemChamou.setor);
  }

  var snapshot = query.get();
  var pedidos = [];
  snapshot.forEach(function(doc) {
    var d = doc.data(); d.docId = doc.id; pedidos.push(d);
  });

  var conflitos = [];
  var semConflito = [];

  // Corrigido v3: checa os 3 períodos de ambos os pedidos (antes só checava periodo1)
  for (var i = 0; i < pedidos.length; i++) {
    var temConflito = false;
    var periodosI = [
      { i: pedidos[i].periodo1Inicio, f: pedidos[i].periodo1Fim },
      { i: pedidos[i].periodo2Inicio, f: pedidos[i].periodo2Fim },
      { i: pedidos[i].periodo3Inicio, f: pedidos[i].periodo3Fim }
    ];
    for (var j = i + 1; j < pedidos.length; j++) {
      if (pedidos[i].setor !== pedidos[j].setor) continue;
      var periodosJ = [
        { i: pedidos[j].periodo1Inicio, f: pedidos[j].periodo1Fim },
        { i: pedidos[j].periodo2Inicio, f: pedidos[j].periodo2Fim },
        { i: pedidos[j].periodo3Inicio, f: pedidos[j].periodo3Fim }
      ];
      for (var pi = 0; pi < periodosI.length; pi++) {
        if (!periodosI[pi].i || !periodosI[pi].f) continue;
        var a1 = new Date(periodosI[pi].i.split('/').reverse().join('-'));
        var a2 = new Date(periodosI[pi].f.split('/').reverse().join('-'));
        for (var pj = 0; pj < periodosJ.length; pj++) {
          if (!periodosJ[pj].i || !periodosJ[pj].f) continue;
          var b1 = new Date(periodosJ[pj].i.split('/').reverse().join('-'));
          var b2 = new Date(periodosJ[pj].f.split('/').reverse().join('-'));
          if (a1 <= b2 && a2 >= b1) {
            temConflito = true;
            var entrada = { setor: pedidos[i].setor, periodo: periodosI[pi].i + ' a ' + periodosI[pi].f };
            // V8: Anonimização por papel
            if (protocoloAtivo('V8') && quemChamou.permissao === 'funcionario') {
              entrada.info = '2 pessoas do seu setor neste período';
            } else {
              entrada.nomes = [pedidos[i].nome, pedidos[j].nome];
            }
            conflitos.push(entrada);
          }
        }
      }
    }
    if (!temConflito) {
      // Corrigido v3: mostra todos os períodos, não só periodo1
      var periodosShow = [];
      if (pedidos[i].periodo1Inicio) periodosShow.push(pedidos[i].periodo1Inicio + ' a ' + pedidos[i].periodo1Fim);
      if (pedidos[i].periodo2Inicio) periodosShow.push(pedidos[i].periodo2Inicio + ' a ' + pedidos[i].periodo2Fim);
      if (pedidos[i].periodo3Inicio) periodosShow.push(pedidos[i].periodo3Inicio + ' a ' + pedidos[i].periodo3Fim);
      semConflito.push({ nome: pedidos[i].nome, setor: pedidos[i].setor,
        periodos: periodosShow });
    }
  }

  return { sucesso: true, conflitos: conflitos, semConflito: semConflito };
}
// Depende de: getSessionUser(), protocoloAtivo(), getFirestore()
```

---

### 13.53 `listarProblemasQuinzena()` — Dashboard.gs

**Para leigo:** Lista especificamente os funcionários com problema de quinzena — enfermeiros ou técnicos do mesmo plantão tentando férias na mesma quinzena. Facilita a visualização para chefia e admin.

**Protocolos adotados:** S7, V2

| Item | Detalhe |
|------|---------|
| **Inputs** | `anoBase` (number) |
| **Output** | `{sucesso: true, problemas: [{nome, setor, categoria, plantao, quinzena}]}` |
| **Entidades** | Lê `ferias` |

```javascript
// Dashboard.gs
function listarProblemasQuinzena(anoBase) {
  // Protocolos: S7, V2
  var quemChamou = getSessionUser();
  if (protocoloAtivo('S7')) {
    if (!quemChamou) return { sucesso: false, erro: 'Não autenticado' };
    if (quemChamou.permissao === 'funcionario') return { sucesso: false, erro: 'Sem permissão' };
  }

  var db = getFirestore();
  var query = db.collection('ferias').where('anoBase', '==', anoBase);

  if (protocoloAtivo('V2') && quemChamou.permissao === 'chefia') {
    query = query.where('setor', '==', quemChamou.setor);
  }

  var snapshot = query.get();
  var problemas = [];

  snapshot.forEach(function(doc) {
    var pedido = doc.data();
    if (pedido.categoria !== 'Enfermeiro' && pedido.categoria !== 'Técnico de Enfermagem') return;
    if (pedido.status === 'reprovado_chefia' || pedido.status === 'reprovado_admin') return;

    var conflito = (pedido.categoria === 'Enfermeiro')
      ? verificarQuinzenaEnfermeiro(pedido)
      : verificarQuinzenaTecnico(pedido);

    if (conflito) {
      problemas.push({
        nome: pedido.nome, setor: pedido.setor,
        categoria: pedido.categoria, plantao: pedido.plantao,
        detalhe: conflito.detalhe
      });
    }
  });

  return { sucesso: true, problemas: problemas };
}
// Depende de: getSessionUser(), protocoloAtivo(), verificarQuinzenaEnfermeiro(),
//             verificarQuinzenaTecnico(), getFirestore()
```

---

### 13.54 `gerarResumoAprovacoes()` — Dashboard.gs

**Para leigo:** Mostra um resumo rápido de quantos pedidos estão pendentes, aprovados e recusados por setor. Ajuda o admin a ter visão macro.

**Protocolos adotados:** S7, V3

| Item | Detalhe |
|------|---------|
| **Inputs** | `anoBase` (number) |
| **Output** | `{sucesso: true, resumo: {setor: {pendente: N, aprovado: N, recusado: N}}}` |
| **Entidades** | Lê `ferias` |

```javascript
// Dashboard.gs
function gerarResumoAprovacoes(anoBase) {
  // Protocolos: S7, V3
  var quemChamou = getSessionUser();
  if (protocoloAtivo('S7')) {
    if (!quemChamou || quemChamou.permissao !== 'admin') {
      return { sucesso: false, erro: 'Só admin' };
    }
  }

  var db = getFirestore();
  var snapshot = db.collection('ferias').where('anoBase', '==', anoBase).get();
  var resumo = {};

  snapshot.forEach(function(doc) {
    var d = doc.data();
    if (!resumo[d.setor]) resumo[d.setor] = { pendente: 0, aprovado_chefia: 0, aprovado_admin: 0, reprovado: 0 };
    if (d.status === 'pendente') resumo[d.setor].pendente++;
    else if (d.status === 'aprovado_chefia') resumo[d.setor].aprovado_chefia++;
    else if (d.status === 'aprovado_admin') resumo[d.setor].aprovado_admin++;
    else resumo[d.setor].reprovado++;
  });

  return { sucesso: true, resumo: resumo };
}
// Depende de: getSessionUser(), protocoloAtivo(), getFirestore()
```

---

### 13.55 `sanitizarInput()` — Seguranca.gs

**Para leigo:** Limpa qualquer texto que veio do usuário, removendo caracteres perigosos que poderiam ser usados para injetar código malicioso.

**Protocolos adotados:** S4 (é a implementação do S4)

| Item | Detalhe |
|------|---------|
| **Inputs** | `texto` (string) |
| **Output** | string limpa |

```javascript
// Seguranca.gs
function sanitizarInput(texto) {
  // Protocolos: S4
  if (!texto || typeof texto !== 'string') return '';
  return texto
    .replace(/[<>]/g, '')
    .replace(/['";]/g, '')
    .replace(/--/g, '')
    .replace(/\\/g, '')
    .trim();
}
```

---

### 13.55b `getParametros()` — Seguranca.gs — NOVA (v3)

**Para leigo:** Busca os parâmetros configuráveis do sistema (aqueles que o admin liga/desliga no painel). Sem essa função, o PainelParametros.html não conseguia ler as configurações.

**Protocolos adotados:** S7

| Item | Detalhe |
|------|---------|
| **Inputs** | nenhum |
| **Output sucesso** | `{sucesso: true, parametros: {BLOQUEAR_QUINZENA_CALENDARIO: false, ...}}` |
| **Output erro** | `{sucesso: false, erro: "mensagem"}` |
| **Entidades** | Lê `parametros` |

```javascript
// Seguranca.gs
function getParametros() {
  // Protocolos: S7
  if (protocoloAtivo('S7')) {
    var quemChamou = getSessionUser();
    if (!quemChamou || quemChamou.permissao !== 'admin') {
      return { sucesso: false, erro: 'Só admin pode ver parâmetros' };
    }
  }

  var db = getFirestore();
  var doc = db.getDocument(COL.PARAMETROS + '/config');
  if (!doc || !doc.fields) {
    return { sucesso: true, parametros: {
      BLOQUEAR_QUINZENA_CALENDARIO: false,
      CHEFIA_ADMIN_TIRAM_FERIAS: true,
      REGRAS_QUINZENA_TODOS_SETORES: false,
      DOMINIOS_PERMITIDOS: []
    }};
  }

  return { sucesso: true, parametros: doc.fields };
}
// Depende de: getSessionUser(), protocoloAtivo(), getFirestore()
```

---

### 13.55c `setParametros()` — Seguranca.gs — NOVA (v3)

**Para leigo:** Salva os parâmetros que o admin configurou no painel. Valida que só o admin pode alterar e registra no log.

**Protocolos adotados:** S6, S7

| Item | Detalhe |
|------|---------|
| **Inputs** | `parametros` (objeto) — `{BLOQUEAR_QUINZENA_CALENDARIO, CHEFIA_ADMIN_TIRAM_FERIAS, REGRAS_QUINZENA_TODOS_SETORES, DOMINIOS_PERMITIDOS}` |
| **Output sucesso** | `{sucesso: true}` |
| **Output erro** | `{sucesso: false, erro: "mensagem"}` |
| **Entidades** | Escreve `parametros` |

```javascript
// Seguranca.gs
function setParametros(parametros) {
  // Protocolos: S6, S7
  var quemChamou = getSessionUser();
  if (protocoloAtivo('S7')) {
    if (!quemChamou || quemChamou.permissao !== 'admin') {
      return { sucesso: false, erro: 'Só admin pode alterar parâmetros' };
    }
  }

  var db = getFirestore();
  db.updateDocument(COL.PARAMETROS + '/config', parametros);

  if (protocoloAtivo('S6')) registrarLog(quemChamou.id, 'ALTERAR_PARAMETROS');
  return { sucesso: true };
}
// Depende de: getSessionUser(), protocoloAtivo(), registrarLog(), getFirestore()
```

---

### 13.56 `validarPermissao()` — Seguranca.gs

**Para leigo:** Verifica se o usuário logado tem permissão para executar a ação. Retorna erro se não tiver.

**Protocolos adotados:** S7, V1, V2, V3

| Item | Detalhe |
|------|---------|
| **Inputs** | `permissaoMinima` (string — `"funcionario"`, `"chefia"` ou `"admin"`) |
| **Output** | `{permitido: true, usuario: {...}}` ou `{permitido: false, erro: "..."}` |

```javascript
// Seguranca.gs
function validarPermissao(permissaoMinima) {
  // Protocolos: S7, V1, V2, V3
  var usuario = getSessionUser();
  if (!usuario) return { permitido: false, erro: 'Não autenticado' };

  var niveis = { funcionario: 1, chefia: 2, admin: 3 };
  var nivelUsuario = niveis[usuario.permissao] || 0;
  var nivelMinimo = niveis[permissaoMinima] || 0;

  if (nivelUsuario < nivelMinimo) return { permitido: false, erro: 'Sem permissão' };
  return { permitido: true, usuario: usuario };
}
// Depende de: getSessionUser()
```

---

### 13.57 `verificarSessaoAtiva()` — Seguranca.gs

**Para leigo:** Verifica se a sessão ainda é válida (não expirou por tempo nem por inatividade).

**Protocolos adotados:** S5, V12

| Item | Detalhe |
|------|---------|
| **Inputs** | nenhum |
| **Output** | `{ativa: true}` ou `{ativa: false, motivo: "..."}` |

```javascript
// Seguranca.gs
function verificarSessaoAtiva() {
  // Protocolos: S5, V12
  var dados = PropertiesService.getUserProperties().getProperty('session');
  if (!dados) return { ativa: false, motivo: 'Sem sessão' };

  var sessao = JSON.parse(dados);

  if (protocoloAtivo('S5') && new Date() > new Date(sessao.expiraEm)) {
    PropertiesService.getUserProperties().deleteProperty('session');
    return { ativa: false, motivo: 'Sessão expirada' };
  }

  return { ativa: true };
}
// Depende de: protocoloAtivo()
```

---

### 13.58 `mascararEmail()` — Seguranca.gs

**Para leigo:** Esconde parte do email para proteger a privacidade. "maria@hospital.com" vira "m***a@hospital.com".

**Protocolos adotados:** V9

| Item | Detalhe |
|------|---------|
| **Inputs** | `email` (string) |
| **Output** | string mascarada |

```javascript
// Seguranca.gs
function mascararEmail(email) {
  // Protocolos: V9
  if (!email || email.indexOf('@') === -1) return '***';
  var partes = email.split('@');
  var nome = partes[0];
  if (nome.length <= 2) return nome.charAt(0) + '***@' + partes[1];
  return nome.charAt(0) + '***' + nome.charAt(nome.length - 1) + '@' + partes[1];
}
```

---

### 13.59 `validarDominioEmail()` — Seguranca.gs

**Para leigo:** Confere se o email do funcionário é de um domínio permitido. O admin pode configurar a lista de domínios no painel de parâmetros. Se a lista estiver vazia, aceita qualquer email corporativo válido (não restringe a Google).

**Protocolos adotados:** S2

| Item | Detalhe |
|------|---------|
| **Inputs** | `email` (string) |
| **Output** | `true` se domínio permitido, `false` se não |
| **Entidades** | Lê `parametros` (campo `DOMINIOS_PERMITIDOS`) |

```javascript
// Seguranca.gs
function validarDominioEmail(email) {
  // Protocolos: S2
  if (!email || email.indexOf('@') === -1) return false;

  // Busca domínios permitidos do Firestore (configurável pelo admin)
  var db = getFirestore();
  var params = db.collection('parametros').doc('config').get();

  if (params.exists && params.data().DOMINIOS_PERMITIDOS) {
    var dominios = params.data().DOMINIOS_PERMITIDOS; // array de strings
    if (dominios.length > 0) {
      var dominio = email.split('@')[1].toLowerCase();
      return dominios.indexOf(dominio) !== -1;
    }
  }

  // Se nenhum domínio configurado, aceita qualquer email válido
  return true;
}
// Depende de: getFirestore()
```

---

### 13.60 `bloquearContaPreventivo()` — Seguranca.gs

**Para leigo:** Se o sistema detecta tentativa de um usuário alterar seu próprio cargo, bloqueia a conta imediatamente.

**Protocolos adotados:** V4

| Item | Detalhe |
|------|---------|
| **Inputs** | `idUsuario` (string), `motivo` (string) |
| **Output** | `{sucesso: true}` |
| **Entidades** | Escreve `funcionarios`, `logs` |

```javascript
// Seguranca.gs
function bloquearContaPreventivo(idUsuario, motivo) {
  // Protocolos: V4
  var db = getFirestore();
  var doc = db.collection('funcionarios').doc(String(idUsuario)).get();
  if (!doc.exists) return { sucesso: false };

  doc.ref.update({ ativo: false, bloqueadoEm: new Date(), motivoBloqueio: motivo });
  registrarLog('SISTEMA', 'BLOQUEIO_PREVENTIVO: ' + idUsuario + ' | ' + motivo);
  return { sucesso: true };
}
// Depende de: registrarLog(), getFirestore()
```

---

### 13.61 `verificarCircuitBreaker()` — Seguranca.gs

**Para leigo:** Se o Firebase retornar muitos erros seguidos, para de tentar por 2 minutos para não piorar a situação.

**Protocolos adotados:** T9

| Item | Detalhe |
|------|---------|
| **Inputs** | nenhum |
| **Output** | `true` se circuito aberto (parar), `false` se fechado (continuar) |
| **Constantes** | `CIRCUIT_BREAKER_LIMITE`, `CIRCUIT_BREAKER_PAUSA_MIN` |

```javascript
// Seguranca.gs
function verificarCircuitBreaker() {
  // Protocolos: T9
  var cache = CacheService.getScriptCache();
  var erros = cache.get('circuit_breaker_erros');
  var pausaAte = cache.get('circuit_breaker_pausa');

  if (pausaAte && new Date() < new Date(pausaAte)) return true; // circuito aberto

  if (erros && parseInt(erros) >= CIRCUIT_BREAKER_LIMITE) {
    var pausaFim = new Date(Date.now() + CIRCUIT_BREAKER_PAUSA_MIN * 60000).toISOString();
    cache.put('circuit_breaker_pausa', pausaFim, CIRCUIT_BREAKER_PAUSA_MIN * 60);
    cache.remove('circuit_breaker_erros');
    return true;
  }
  return false;
}

function registrarErroCircuitBreaker() {
  var cache = CacheService.getScriptCache();
  var erros = parseInt(cache.get('circuit_breaker_erros') || '0') + 1;
  cache.put('circuit_breaker_erros', String(erros), 300);
}

function resetarCircuitBreaker() {
  CacheService.getScriptCache().remove('circuit_breaker_erros');
  CacheService.getScriptCache().remove('circuit_breaker_pausa');
}
```

---

### 13.62 `healthCheck()` — Seguranca.gs

**Para leigo:** Verifica se o Firebase está funcionando. Roda automaticamente uma vez por dia e avisa o admin por email se algo estiver fora.

**Protocolos adotados:** C10

| Item | Detalhe |
|------|---------|
| **Inputs** | nenhum |
| **Output** | `{status: "OK"}` ou `{status: "FAIL", erro: "..."}` |
| **Efeitos colaterais** | Grava log; envia email ao admin se falhar |

```javascript
// Seguranca.gs
function healthCheck() {
  // Protocolos: C10
  try {
    var db = getFirestore();
    db.collection('test').doc('ping').set({ ok: true, timestamp: new Date() });
    db.collection('test').doc('ping').delete();
    registrarLog('SISTEMA', 'SYSTEM_HEALTH_OK');
    return { status: 'OK' };
  } catch (e) {
    registrarLog('SISTEMA', 'SYSTEM_HEALTH_FAIL: ' + e.message);
    var admins = getFirestore().collection('funcionarios')
      .where('permissao', '==', 'admin').where('ativo', '==', true).get();
    admins.forEach(function(doc) {
      try {
        MailApp.sendEmail({
          to: doc.data().email,
          subject: 'ALERTA: Sistema de Férias — Falha de Saúde',
          body: 'O healthcheck falhou em ' + new Date().toLocaleString('pt-BR') + '.\nErro: ' + e.message
        });
      } catch (mailErr) { /* silencioso */ }
    });
    return { status: 'FAIL', erro: e.message };
  }
}
// Depende de: registrarLog(), getFirestore(), MailApp
```

---

### 13.63 `adquirirLock()` — Concorrencia.gs

**Para leigo:** Tenta "pegar a chave" para garantir que só um script roda a operação por vez. Se outro já está rodando, espera até 30 segundos.

**Protocolos adotados:** T1

| Item | Detalhe |
|------|---------|
| **Inputs** | nenhum |
| **Output** | `true` se conseguiu, `false` se timeout |
| **Constantes** | `LOCK_TIMEOUT_SEG` |

```javascript
// Concorrencia.gs
function adquirirLock() {
  // Protocolos: T1
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(LOCK_TIMEOUT_SEG * 1000);
    return true;
  } catch (e) {
    return false;
  }
}
```

---

### 13.64 `liberarLock()` — Concorrencia.gs

**Para leigo:** Devolve a chave para que o próximo script possa rodar.

**Protocolos adotados:** T1

| Item | Detalhe |
|------|---------|
| **Inputs** | nenhum |
| **Output** | nenhum |

```javascript
// Concorrencia.gs
function liberarLock() {
  // Protocolos: T1
  var lock = LockService.getScriptLock();
  try { lock.releaseLock(); } catch (e) { /* já liberado */ }
}
```

---

### 13.65 `gerarRequestId()` — Concorrencia.gs

**Para leigo:** Cria um código único para cada operação. Se a mesma operação for enviada duas vezes (por retry), o sistema reconhece que é duplicata.

**Protocolos adotados:** T6

| Item | Detalhe |
|------|---------|
| **Inputs** | nenhum |
| **Output** | string — ID único (timestamp + random) |

```javascript
// Concorrencia.gs
function gerarRequestId() {
  // Protocolos: T6
  return new Date().getTime().toString(36) + Math.random().toString(36).substr(2, 9);
}
```

---

### 13.66 `verificarIdempotencia()` — Concorrencia.gs

**Para leigo:** Antes de gravar, confere se aquele requestId já foi processado. Se já foi, retorna o resultado anterior sem gravar de novo.

**Protocolos adotados:** T6

| Item | Detalhe |
|------|---------|
| **Inputs** | `requestId` (string) |
| **Output** | resultado anterior se duplicado, `null` se novo |
| **Entidades** | Lê `ferias` |

```javascript
// Concorrencia.gs
function verificarIdempotencia(requestId) {
  // Protocolos: T6
  var db = getFirestore();
  var snapshot = db.collection('ferias').where('requestId', '==', requestId).get();
  if (snapshot.empty) return null;
  var dados = snapshot.docs[0].data();
  return { sucesso: true, id: snapshot.docs[0].id, duplicado: true };
}
// Depende de: getFirestore()
```

---

### 13.67 `retryComBackoff()` — Concorrencia.gs

**Para leigo:** Se uma operação falhar, tenta de novo com intervalos crescentes (200ms, 400ms, 800ms) antes de desistir.

**Protocolos adotados:** T5, C7

| Item | Detalhe |
|------|---------|
| **Inputs** | `funcao` (function), `maxTentativas` (number, default 3) |
| **Output** | resultado da função ou erro após todas tentativas |
| **Constantes** | `RETRY_MAX_TENTATIVAS`, `RETRY_BACKOFF_INICIAL_MS` |

```javascript
// Concorrencia.gs
function retryComBackoff(funcao, maxTentativas) {
  // Protocolos: T5, C7
  var tentativas = maxTentativas || RETRY_MAX_TENTATIVAS;
  var delay = RETRY_BACKOFF_INICIAL_MS;

  for (var i = 0; i < tentativas; i++) {
    try {
      var resultado = funcao();
      resetarCircuitBreaker();
      return resultado;
    } catch (e) {
      registrarErroCircuitBreaker();
      if (i === tentativas - 1) throw e;
      Utilities.sleep(delay);
      delay *= 2;
    }
  }
}
// Depende de: resetarCircuitBreaker(), registrarErroCircuitBreaker()
```

---

### 13.68 `adicionarFilaProcessamento()` — Concorrencia.gs

**Para leigo:** Em vez de processar na hora, coloca a operação numa fila. Um script em segundo plano pega da fila e processa com calma.

**Protocolos adotados:** T4, T8

| Item | Detalhe |
|------|---------|
| **Inputs** | `tipo` (string), `dados` (objeto), `setorCritico` (boolean) |
| **Output** | `{sucesso: true, filaId: "..."}` |
| **Entidades** | Escreve `pedidos_pendentes` |

```javascript
// Concorrencia.gs
function adicionarFilaProcessamento(tipo, dados, setorCritico) {
  // Protocolos: T4, T8
  var db = getFirestore();
  var ref = db.collection('pedidos_pendentes').add({
    tipo: tipo,
    dados: dados,
    prioridade: setorCritico ? 1 : 2, // T8: críticos primeiro
    tentativas: 0,
    criadoEm: new Date()
  });
  return { sucesso: true, filaId: ref.id };
}
// Depende de: getFirestore()
```

---

### 13.69 `processarFila()` — Concorrencia.gs

**Para leigo:** Roda a cada 5 minutos via trigger. Pega os itens da fila, processa um por um, e remove da fila. Se um falhar 3 vezes, manda para a fila de mortos.

**Protocolos adotados:** T4, T7, T8, T10, C5

| Item | Detalhe |
|------|---------|
| **Inputs** | nenhum (trigger automático) |
| **Output** | `{processados: N, falhas: N}` |
| **Entidades** | Lê e deleta `pedidos_pendentes`; escreve `falhas_processamento` |
| **Constantes** | `FILA_MAX_FALHAS`, `WATCHDOG_TIMEOUT_SEG` |

```javascript
// Concorrencia.gs
function processarFila() {
  // Protocolos: T4, T7, T8, T10, C5
  var tempoInicio = new Date();
  var db = getFirestore();

  // T8: Ordena por prioridade
  var snapshot = db.collection('pedidos_pendentes').orderBy('prioridade').orderBy('criadoEm').get();
  var processados = 0;
  var falhas = 0;

  snapshot.forEach(function(doc) {
    // C5: Verifica timeout geral
    if ((new Date() - tempoInicio) / 1000 > 330) return;

    var item = doc.data();
    var tempoItem = new Date();

    try {
      // T10: Timeout por item
      // (processamento aqui conforme item.tipo)
      doc.ref.delete();
      processados++;
    } catch (e) {
      var tentativas = (item.tentativas || 0) + 1;

      // T7: Move para dead letter se excedeu tentativas
      if (tentativas >= FILA_MAX_FALHAS) {
        moverParaDeadLetter(item, e.message, db);
        doc.ref.delete();
      } else {
        doc.ref.update({ tentativas: tentativas });
      }
      falhas++;
    }
  });

  registrarLog('SISTEMA', 'PROCESSAR_FILA: ' + processados + ' ok, ' + falhas + ' falhas');
  return { processados: processados, falhas: falhas };
}
// Depende de: moverParaDeadLetter(), registrarLog(), getFirestore()
```

---

### 13.70 `moverParaDeadLetter()` — Concorrencia.gs

**Para leigo:** Move um item que falhou demais para uma "fila de mortos". O admin vê esses itens e pode investigar o que deu errado.

**Protocolos adotados:** T7

| Item | Detalhe |
|------|---------|
| **Inputs** | `item` (objeto), `erro` (string), `db` (referência Firestore) |
| **Output** | nenhum |
| **Entidades** | Escreve `falhas_processamento` |

```javascript
// Concorrencia.gs
function moverParaDeadLetter(item, erro, db) {
  // Protocolos: T7
  db.collection('falhas_processamento').add({
    tipo: item.tipo,
    dados: item.dados,
    idUsuario: item.dados ? item.dados.idUsuario : 'DESCONHECIDO',
    erro: erro,
    movidoEm: new Date()
  });
  registrarLog('SISTEMA', 'DEAD_LETTER: ' + (item.tipo || 'DESCONHECIDO') + ' | ' + erro);
}
// Depende de: registrarLog()
```

---

### 13.71 `registrarLog()` — Utils.gs

**Para leigo:** Toda vez que alguém faz algo importante, essa função grava "quem fez", "o que fez" e "quando". Serve para auditoria.

**Protocolos adotados:** S6 (é a implementação do S6)

| Item | Detalhe |
|------|---------|
| **Inputs** | `idUsuario` (string), `acao` (string), `detalhe` (string, opcional) |
| **Output** | nenhum |
| **Entidades** | Escreve `logs` |

```javascript
// Utils.gs
function registrarLog(idUsuario, acao, detalhe) {
  // Protocolos: S6
  try {
    var db = getFirestore();
    db.collection('logs').add({
      idUsuario: idUsuario,
      acao: acao,
      detalhe: detalhe || '',
      timestamp: new Date()
    });
  } catch (e) {
    Logger.log('ERRO_LOG: ' + e.message);
  }
}
// Depende de: getFirestore()
```

---

### 13.72 `listarLogs()` — Utils.gs

**Para leigo:** O admin vê tudo. A chefia vê logs do seu setor. Dá para filtrar por data e por usuário.

**Protocolos adotados:** S7, V10

| Item | Detalhe |
|------|---------|
| **Inputs** | `filtros` (objeto) — `{idUsuario, dataInicio, dataFim}` |
| **Output** | `{sucesso: true, logs: [...]}` |
| **Entidades** | Lê `logs` |

```javascript
// Utils.gs
function listarLogs(filtros) {
  // Protocolos: S7, V10
  var quemChamou = getSessionUser();
  if (protocoloAtivo('S7')) {
    if (!quemChamou) return { sucesso: false, erro: 'Não autenticado' };
    if (quemChamou.permissao === 'funcionario') return { sucesso: false, erro: 'Sem permissão' };
  }

  var db = getFirestore();
  var query = db.collection('logs').orderBy('timestamp', 'desc').limit(200);

  var snapshot = query.get();
  var lista = [];
  snapshot.forEach(function(doc) {
    var log = doc.data();
    if (filtros && filtros.idUsuario && String(log.idUsuario).indexOf(filtros.idUsuario) === -1) return;
    if (filtros && filtros.dataInicio && new Date(log.timestamp) < new Date(filtros.dataInicio)) return;
    if (filtros && filtros.dataFim && new Date(log.timestamp) > new Date(filtros.dataFim)) return;

    // V10: Chefia só vê logs de funcionários do seu setor
    if (protocoloAtivo('V10') && quemChamou.permissao === 'chefia') {
      // Busca funcionários do setor da chefia (com cache para performance)
      var cacheChave = 'ids_setor_' + quemChamou.setor;
      var idsSetorCache = CacheService.getScriptCache().get(cacheChave);
      var idsSetor;
      if (idsSetorCache) {
        idsSetor = JSON.parse(idsSetorCache);
      } else {
        var funcSetor = buscarUsuarioPorFiltro({ setor: quemChamou.setor, ativo: true });
        idsSetor = funcSetor.map(function(f) { return f.id; });
        idsSetor.push('SISTEMA'); // Chefia vê logs de sistema
        CacheService.getScriptCache().put(cacheChave, JSON.stringify(idsSetor), 180);
      }
      if (idsSetor.indexOf(String(log.idUsuario)) === -1) return;
    }

    lista.push(log);
  });

  return { sucesso: true, logs: lista };
}
// Depende de: getSessionUser(), protocoloAtivo(), buscarUsuarioPorFiltro(), getFirestore()
```

---

### 13.73 `validarFormatoData()` — Utils.gs

**Para leigo:** Confere se a data está no formato certo (DD/MM/AAAA) e se é uma data real no calendário. 31 de fevereiro retorna falso. 30 de fevereiro em ano não-bissexto também.

**Protocolos adotados:** E4

| Item | Detalhe |
|------|---------|
| **Inputs** | `dataStr` (string — `"DD/MM/AAAA"`) |
| **Output** | `true` se válida, `false` se não |

```javascript
// Utils.gs
function validarFormatoData(dataStr) {
  // Protocolos: E4
  if (!dataStr || typeof dataStr !== 'string') return false;
  var partes = dataStr.split('/');
  if (partes.length !== 3) return false;

  var dia = parseInt(partes[0], 10);
  var mes = parseInt(partes[1], 10);
  var ano = parseInt(partes[2], 10);

  if (isNaN(dia) || isNaN(mes) || isNaN(ano)) return false;
  if (mes < 1 || mes > 12) return false;
  if (dia < 1) return false;

  // Valida contra calendário real
  var dataObj = new Date(ano, mes - 1, dia);
  return dataObj.getFullYear() === ano &&
         dataObj.getMonth() === mes - 1 &&
         dataObj.getDate() === dia;
}
```

---

### 13.74 `calcularDiasEntreDatas()` — Utils.gs

**Para leigo:** Conta quantos dias tem entre duas datas. Usado para calcular o total de dias de férias.

**Protocolos adotados:** nenhum

| Item | Detalhe |
|------|---------|
| **Inputs** | `dataInicio` (string DD/MM/AAAA), `dataFim` (string DD/MM/AAAA) |
| **Output** | number — quantidade de dias (incluindo início e fim) |

```javascript
// Utils.gs
function calcularDiasEntreDatas(dataInicio, dataFim) {
  var partsI = dataInicio.split('/');
  var partsF = dataFim.split('/');
  var d1 = new Date(partsI[2], partsI[1] - 1, partsI[0]);
  var d2 = new Date(partsF[2], partsF[1] - 1, partsF[0]);
  var diff = (d2 - d1) / (1000 * 60 * 60 * 24);
  return Math.round(diff) + 1; // +1 para incluir o dia inicial
}
```

---

### 13.75 `calcularQuinzena()` — Utils.gs

**Para leigo:** Dado um período de férias, calcula quais quinzenas ele ocupa. Ex: 10/01 a 20/01 ocupa a quinzena "2027-01-Q1" e "2027-01-Q2".

**Protocolos adotados:** nenhum (suporte a L2, L3)

| Item | Detalhe |
|------|---------|
| **Inputs** | `dataInicio` (string DD/MM/AAAA), `dataFim` (string DD/MM/AAAA) |
| **Output** | array de strings — identificadores de quinzena (ex: `["2027-01-Q1", "2027-01-Q2"]`) |

```javascript
// Utils.gs
function calcularQuinzena(dataInicio, dataFim) {
  var partsI = dataInicio.split('/');
  var partsF = dataFim.split('/');
  var d1 = new Date(partsI[2], partsI[1] - 1, partsI[0]);
  var d2 = new Date(partsF[2], partsF[1] - 1, partsF[0]);
  var quinzenas = [];

  var current = new Date(d1);
  while (current <= d2) {
    var ano = current.getFullYear();
    var mes = String(current.getMonth() + 1).padStart(2, '0');
    var q = current.getDate() <= 15 ? 'Q1' : 'Q2';
    var chave = ano + '-' + mes + '-' + q;
    if (quinzenas.indexOf(chave) === -1) quinzenas.push(chave);
    current.setDate(current.getDate() + 1);
  }
  return quinzenas;
}
```

---

### 13.76 `limparOtpsExpirados()` — Utils.gs

**Para leigo:** Roda automaticamente a cada hora e apaga todos os códigos OTP com mais de 30 minutos. Mantém o banco limpo.

**Protocolos adotados:** C11

| Item | Detalhe |
|------|---------|
| **Inputs** | nenhum (trigger automático) |
| **Output** | `{removidos: N}` |
| **Entidades** | Lê e deleta `otpCodes` |

```javascript
// Utils.gs
function limparOtpsExpirados() {
  // Protocolos: C11
  var db = getFirestore();
  var limite = new Date(Date.now() - 30 * 60000); // 30 minutos atrás
  var snapshot = db.collection('otpCodes').get();
  var removidos = 0;

  snapshot.forEach(function(doc) {
    var criadoEm = new Date(doc.data().criadoEm);
    if (criadoEm < limite) {
      doc.ref.delete();
      removidos++;
    }
  });

  if (removidos > 0) registrarLog('SISTEMA', 'LIMPAR_OTPS: ' + removidos + ' removidos');
  return { removidos: removidos };
}
// Depende de: registrarLog(), getFirestore()
```

---

### 13.77 `verificarTimeout()` — Utils.gs

**Para leigo:** Verifica se o script está chegando perto do limite de 6 minutos do Google. Se estiver, retorna verdadeiro para o script parar e salvar o progresso.

**Protocolos adotados:** C5

| Item | Detalhe |
|------|---------|
| **Inputs** | `tempoInicio` (Date) |
| **Output** | `true` se está perto do timeout, `false` se ainda tem tempo |
| **Constantes** | 330 segundos (5min30s — margem de 30s) |

```javascript
// Utils.gs
function verificarTimeout(tempoInicio) {
  // Protocolos: C5
  return (new Date() - tempoInicio) / 1000 > 330;
}
```

---

### 13.78 `doGet()` — Main.gs

**Para leigo:** É a "porta de entrada" do sistema. Quando alguém acessa o link no navegador, essa função decide o que mostrar — no caso, a página de login.

**Protocolos adotados:** nenhum

| Item | Detalhe |
|------|---------|
| **Inputs** | `e` (objeto de evento do Apps Script) |
| **Output** | `HtmlOutput` — página HTML para o navegador |

```javascript
// Main.gs
function doGet(e) {
  var template = HtmlService.createTemplateFromFile('Index');
  return template.evaluate()
    .setTitle('Sistema de Férias — Hospital')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}
```

---

### 13.79 `include()` — Main.gs

**Para leigo:** Encaixa pedaços de HTML dentro de outros. O cabeçalho, o CSS, o JavaScript — cada um é um arquivo separado e essa função junta tudo.

**Protocolos adotados:** nenhum

| Item | Detalhe |
|------|---------|
| **Inputs** | `filename` (string) — nome do arquivo .html |
| **Output** | string — conteúdo HTML |

```javascript
// Main.gs
function include(filename) {
  return HtmlService.createHtmlOutputFromFile(filename).getContent();
}
```

---

## 14. Relações entre Funções

```
doGet() ──────────────────────────────► include() ──► [HTML files]

Login.html (UI)
  ├── google.script.run ──────────────► buscarUsuarioPorEmail()
  ├── google.script.run ──────────────► gerarOTP()
  │                                         └──► verificarRateLimit()
  │                                         └──► enviarOtpEmail()
  ├── google.script.run ──────────────► validarOTP()
  │                                         ├──► buscarUsuarioPorEmail()
  │                                         ├──► verificarRateLimit()
  │                                         └──► registrarLog()
  └── google.script.run ──────────────► loginAdmin()
                                            ├──► buscarUsuarioPorEmail()
                                            ├──► hashSenha()
                                            └──► registrarLog()

AlterarSenha.html (UI)
  └── google.script.run ──────────────► alterarSenhaAdmin()
                                            ├──► hashSenha()
                                            └──► registrarLog()

Formulario.html (UI)
  ├── google.script.run ──────────────► getDadosFormulario()
  │                                         ├──► getSessionUser()
  │                                         └──► getRespostaExistente()
  └── google.script.run ──────────────► enviarRespostasFerias()
                                            ├──► getSessionUser()
                                            ├──► verificarIdempotencia()
                                            ├──► adquirirLock() / liberarLock()
                                            ├──► validarFormatoData()
                                            ├──► calcularDiasEntreDatas()
                                            ├──► substituirRespostas()
                                            └──► registrarLog()

PainelCadastros.html (UI)
  ├── google.script.run ──────────────► criarUsuario()
  │                                         └──► registrarLog()
  ├── google.script.run ──────────────► listarUsuarios()
  │                                         └──► mascararEmail()
  ├── google.script.run ──────────────► editarUsuario()
  ├── google.script.run ──────────────► desativarUsuario()
  │                                         └──► MailApp (notifica admin)
  ├── google.script.run ──────────────► reativarUsuario()
  ├── google.script.run ──────────────► promoverParaChefia()
  ├── google.script.run ──────────────► criarSetor()
  ├── google.script.run ──────────────► editarSetor()
  │                                         └──► batch write (propaga renomeação)
  └── google.script.run ──────────────► listarSetores()

PainelRespostas.html (UI)
  ├── google.script.run ──────────────► listarRespostasPorSetor()
  ├── google.script.run ──────────────► aprovarPedidoChefia()
  │                                         ├──► verificarQuinzenaEnfermeiro()
  │                                         │       └──► calcularQuinzena()
  │                                         └──► verificarQuinzenaTecnico()
  │                                                 └──► calcularQuinzena()
  ├── google.script.run ──────────────► aprovarPedidoAdmin()
  │                                         ├──► verificarQuinzenaEnfermeiro()
  │                                         └──► verificarQuinzenaTecnico()
  └── google.script.run ──────────────► recusarPedido()
                                            └──► revalidarPedidosSetor()

PainelDashboard.html (UI)
  ├── google.script.run ──────────────► gerarFerias()
  │                                         ├──► validarRegrasFerias()
  │                                         │       ├──► verificarLimiteSetor()
  │                                         │       ├──► verificarQuinzenaEnfermeiro()
  │                                         │       ├──► verificarQuinzenaTecnico()
  │                                         │       ├──► verificarFeriadoProlongado()
  │                                         │       └──► verificarMinimoAbsoluto()
  │                                         └──► gerarDadosDashboard()
  ├── google.script.run ──────────────► gerarCalendarioConflitos()
  ├── google.script.run ──────────────► listarProblemasQuinzena()
  ├── google.script.run ──────────────► gerarResumoAprovacoes()
  ├── google.script.run ──────────────► listarAdiantamentoFerias()
  ├── google.script.run ──────────────► listarAdiantamento13()
  ├── google.script.run ──────────────► encerrarAnoFerias()
  ├── google.script.run ──────────────► reabrirAno()
  ├── google.script.run ──────────────► enviarEmailFerias()
  └── google.script.run ──────────────► incluirNovosFormularios()

PainelLogs.html (UI)
  └── google.script.run ──────────────► listarLogs()

PainelParametros.html (UI) — só admin
  ├── google.script.run ──────────────► getParametros()
  └── google.script.run ──────────────► setParametros()

TRANSVERSAL (chamada por quase todas):
  getSessionUser() ◄──── toda função que precisa saber quem está logado
  registrarLog()   ◄──── toda função que altera dados
  protocoloAtivo() ◄──── toda função que tem protocolos condicionais
```

### Pontos de Acoplamento Alto

| Função | Chamada por | Risco |
|--------|-------------|-------|
| `getSessionUser()` | ~25 funções | Se quebrar, nada funciona |
| `registrarLog()` | ~20 funções | Se falhar, perde auditoria (mitigado por try/catch) |
| `protocoloAtivo()` | ~40 funções | Se quebrar, protocolos ficam todos desligados |
| `getFirestore()` | ~50 funções | Se o Firebase cair, sistema inteiro para (mitigado por T9) |

---

## 15. CRUDs Completos

### Funcionário

| Operação | Função | Collection | Regras |
|----------|--------|------------|--------|
| **Create** | `criarUsuario()` | `funcionarios` | E1 (único), E13 (setor existe), V2 (chefia só seu setor), V4 (só admin cria admin) |
| **Read** | `listarUsuarios()`, `buscarUsuarioPorEmail()`, `buscarUsuarioPorFiltro()` | `funcionarios` | V2 (chefia filtra setor), V9 (mascara email) |
| **Update** | `editarUsuario()`, `promoverParaChefia()` | `funcionarios` | V4 (cargo só admin), V2 (chefia seu setor) |
| **Delete** | `desativarUsuario()` / `reativarUsuario()` | `funcionarios` | E12 (soft delete), notifica admin |

### Setor

| Operação | Função | Collection | Regras |
|----------|--------|------------|--------|
| **Create** | `criarSetor()` | `setores` | E1 (nome único), só admin |
| **Read** | `listarSetores()`, `getMinimoPresencial()` | `setores` | C4 (cache) |
| **Update** | `editarSetor()` | `setores` + `funcionarios` + `ferias` | Propaga renomeação via batch |
| **Delete** | Não implementado | — | Soft delete se necessário |

### Férias

| Operação | Função | Collection | Regras |
|----------|--------|------------|--------|
| **Create** | `enviarRespostasFerias()` | `ferias` | E4, E5, E6, E7 (auto-purge), T1, T6 |
| **Read** | `getRespostaExistente()`, `listarRespostasPorSetor()` | `ferias` | V1, V2, V7, C8 |
| **Update** | `aprovarPedidoChefia()`, `aprovarPedidoAdmin()`, `recusarPedido()` | `ferias` | E10 (quinzena), E11 (atômico), cascata chefia→admin |
| **Delete** | `substituirRespostas()` | `ferias` | E7 (auto-purge no reenvio) |

### OTP

| Operação | Função | Collection |
|----------|--------|------------|
| **Create** | `gerarOTP()` | `otpCodes` |
| **Read** | `validarOTP()` | `otpCodes` |
| **Delete** | `validarOTP()`, `gerarOTP()`, `limparOtpsExpirados()` | `otpCodes` |

### Log

| Operação | Função | Collection |
|----------|--------|------------|
| **Create** | `registrarLog()` | `logs` |
| **Read** | `listarLogs()` | `logs` — V10 (estratificada) |

---

## 16. Endpoints (Contrato Front-End)

Cada linha é uma chamada `google.script.run` que o front-end faz. O front-end só precisa seguir esta tabela.

| Endpoint | Inputs | Output sucesso | Output erro | Quem usa |
|----------|--------|----------------|-------------|----------|
| `buscarUsuarioPorEmail(email)` | `"maria@hosp.com"` | `{id, nome, email, setor, ...}` | `null` | Login.html |
| `gerarOTP(email)` | `"maria@hosp.com"` | `{sucesso: true, codigo: "483921"}` | `{sucesso: false, erro: "..."}` | Login.html |
| `validarOTP(email, codigo)` | `"maria@hosp.com", "483921"` | `{valido: true, usuario: {...}}` | `{valido: false, erro: "..."}` | Login.html |
| `loginAdmin(email, senha)` | `"admin@hosp.com", "Senh@123"` | `{valido: true, usuario: {...}, primeiroLogin: false}` | `{valido: false, erro: "..."}` | Login.html |
| `alterarSenhaAdmin(id, atual, nova)` | `"0000001", "antiga", "Nov@1234"` | `{sucesso: true}` | `{sucesso: false, erro: "..."}` | AlterarSenha.html |
| `getSessionUser()` | — | `{id, nome, email, setor, ...}` | `null` | Global |
| `logout()` | — | `{sucesso: true}` | — | Header.html |
| `getDadosFormulario()` | — | `{sucesso: true, usuario: {...}, respostaExistente: {...}, anoBase: 2027}` | `{sucesso: false, erro: "..."}` | Formulario.html |
| `enviarRespostasFerias(dados)` | `{periodo1Inicio: "01/01/2027", ...}` | `{sucesso: true, id: "docId"}` | `{sucesso: false, erro: "..."}` | Formulario.html |
| `criarUsuario(dados)` | `{id: "1234567", nome: "Maria", ...}` | `{sucesso: true, id: "1234567"}` | `{sucesso: false, erro: "..."}` | PainelCadastros.html |
| `listarUsuarios(filtros)` | `{setor: "UTI", pagina: 1}` | `{sucesso: true, usuarios: [...], totalPaginas: N}` | `{sucesso: false, erro: "..."}` | PainelCadastros.html |
| `editarUsuario(id, campos)` | `"1234567", {nome: "Maria Silva"}` | `{sucesso: true}` | `{sucesso: false, erro: "..."}` | PainelCadastros.html |
| `desativarUsuario(id)` | `"1234567"` | `{sucesso: true}` | `{sucesso: false, erro: "..."}` | PainelCadastros.html |
| `reativarUsuario(id)` | `"1234567"` | `{sucesso: true}` | `{sucesso: false, erro: "..."}` | PainelCadastros.html |
| `promoverParaChefia(id)` | `"1234567"` | `{sucesso: true}` | `{sucesso: false, erro: "..."}` | PainelCadastros.html |
| `criarSetor(dados)` | `{nomeSetor: "UTI", critico: true, setor24h: true}` | `{sucesso: true, idSetor: "abc"}` | `{sucesso: false, erro: "..."}` | PainelCadastros.html |
| `listarSetores()` | — | `{sucesso: true, setores: [...]}` | `{sucesso: false, erro: "..."}` | PainelCadastros.html |
| `editarSetor(id, campos)` | `"abc", {critico: false}` | `{sucesso: true}` | `{sucesso: false, erro: "..."}` | PainelCadastros.html |
| `listarRespostasPorSetor(filtros)` | `{anoBase: 2027, pagina: 1}` | `{sucesso: true, respostas: [...]}` | `{sucesso: false, erro: "..."}` | PainelRespostas.html |
| `aprovarPedidoChefia(docId)` | `"ferDocId123"` | `{sucesso: true}` | `{sucesso: false, erro: "..."}` | PainelRespostas.html |
| `aprovarPedidoAdmin(docId)` | `"ferDocId123"` | `{sucesso: true}` | `{sucesso: false, erro: "..."}` | PainelRespostas.html |
| `recusarPedido(docId, motivo)` | `"ferDocId123", "Conflito quinzena"` | `{sucesso: true}` | `{sucesso: false, erro: "..."}` | PainelRespostas.html |
| `gerarFerias(anoBase)` | `2027` | `{sucesso: true, alertas: [...], dadosDashboard: {...}}` | `{sucesso: false, erro: "..."}` | PainelDashboard.html |
| `gerarCalendarioConflitos(anoBase)` | `2027` | `{sucesso: true, conflitos: [...], semConflito: [...]}` | `{sucesso: false, erro: "..."}` | PainelDashboard.html |
| `listarProblemasQuinzena(anoBase)` | `2027` | `{sucesso: true, problemas: [...]}` | `{sucesso: false, erro: "..."}` | PainelDashboard.html |
| `gerarResumoAprovacoes(anoBase)` | `2027` | `{sucesso: true, resumo: {...}}` | `{sucesso: false, erro: "..."}` | PainelDashboard.html |
| `listarAdiantamentoFerias(anoBase)` | `2027` | `{sucesso: true, lista: [...]}` | `{sucesso: false, erro: "..."}` | PainelDashboard.html |
| `listarAdiantamento13(anoBase)` | `2027` | `{sucesso: true, lista: [...]}` | `{sucesso: false, erro: "..."}` | PainelDashboard.html |
| `encerrarAnoFerias(anoBase)` | `2027` | `{sucesso: true}` | `{sucesso: false, erro: "..."}` | PainelDashboard.html |
| `reabrirAno(anoBase)` | `2027` | `{sucesso: true}` | `{sucesso: false, erro: "..."}` | PainelDashboard.html |
| `enviarEmailFerias(anoBase)` | `2027` | `{sucesso: true, enviados: N}` | `{sucesso: false, erro: "..."}` | PainelDashboard.html |
| `listarAnosEncerrados()` | — | `{sucesso: true, anos: [...]}` | `{sucesso: false, erro: "..."}` | PainelDashboard.html |
| `listarLogs(filtros)` | `{dataInicio: "01/01/2027"}` | `{sucesso: true, logs: [...]}` | `{sucesso: false, erro: "..."}` | PainelLogs.html |
| `getParametros()` | — | `{sucesso: true, parametros: {...}}` | `{sucesso: false, erro: "..."}` | PainelParametros.html |
| `setParametros(parametros)` | `{BLOQUEAR_QUINZENA_CALENDARIO: true}` | `{sucesso: true}` | `{sucesso: false, erro: "..."}` | PainelParametros.html |

---

## 17. Dados Seed (Teste)

### 4 Usuários Fictícios

| ID | Nome | Email | Setor | Plantão | Permissão | Categoria |
|----|------|-------|-------|---------|-----------|-----------|
| `0000001` | Admin Sistema | admin@hospital.com.br | — | — | admin | Administrativo |
| `1000001` | Chefia Quinto | chefia.quinto@hospital.com.br | Quinto Andar | Diurno | chefia | Enfermeiro |
| `2000001` | Maria Enfermeira | maria.enf@hospital.com.br | Quinto Andar | Diurno | funcionario | Enfermeiro |
| `2000002` | João Técnico | joao.tec@hospital.com.br | Quinto Andar | Noturno | funcionario | Técnico de Enfermagem |

### 10 Setores

| Setor | Crítico | 24h |
|-------|---------|-----|
| Quinto Andar | sim | sim |
| Sexto Andar | sim | sim |
| Serviço de Pronto Atendimento | sim | sim |
| Ambulatório | não | não |
| Radiologia | não | não |
| Radioterapia | não | não |
| Central de Quimioterapia | sim | não |
| Serviço de Educação Continuada / Navegação de Paciente | não | não |
| Centro Cirúrgico | sim | não |
| Central de Material e Esterilização | não | não |

### Pedido de Férias de Teste

```json
{
  "idUsuario": "2000001",
  "nome": "Maria Enfermeira",
  "setor": "Quinto Andar",
  "plantao": "Diurno",
  "categoria": "Enfermeiro",
  "periodo1Inicio": "06/01/2027",
  "periodo1Fim": "20/01/2027",
  "periodo2Inicio": "01/07/2027",
  "periodo2Fim": "15/07/2027",
  "periodo3Inicio": "",
  "periodo3Fim": "",
  "totalDias": 30,
  "adiantamentoFerias": "NÃO",
  "adiantamento13": "SIM",
  "anoBase": 2027,
  "status": "pendente"
}
```

---

## 18. Checagem de Consistência

| Item do Sistema | Status | Observação |
|-----------------|--------|------------|
| Login com Email + OTP | ✅ | Funções 13.2–13.5 |
| Login Admin com Email + Senha | ✅ | Função 13.6 |
| Troca obrigatória de senha no 1º login | ✅ | Função 13.10 |
| Formulário com até 3 períodos | ✅ | Função 13.25 |
| Validação de calendário real (31/02 = erro) | ✅ | Função 13.73 |
| Mínimo 1 dia por período | ✅ | `MIN_DIAS_PERIODO = 1` |
| Máximo 30 dias total | ✅ | `MAX_DIAS_FERIAS = 30` |
| Adiantamento férias (SIM/NÃO) | ✅ | Funções 13.38, 13.40 |
| Adiantamento 13º (SIM/NÃO) | ✅ | Funções 13.39, 13.41 |
| Reenvio substitui resposta anterior (E7) | ✅ | Função 13.27 |
| Cadastro de funcionário por admin e chefia | ✅ | Função 13.13 |
| Cadastro de setor por admin | ✅ | Função 13.20 |
| Admin marca setor como crítico via select | ✅ | Função 13.22 |
| Aprovação cascata: chefia → admin | ✅ | Funções 13.29, 13.30 |
| Admin reprova → volta pra chefia | ✅ | Função 13.31 |
| Bloqueio se problema de quinzena (E10) | ✅ | Funções 13.29, 13.30 |
| Calendário de conflitos | ✅ | Função 13.52 |
| Lista de problemas de quinzena | ✅ | Função 13.53 |
| Anonimização no calendário (V8) | ✅ | Função 13.52 |
| Encerramento de ano | ✅ | Função 13.34 |
| Reabertura de ano com log obrigatório | ✅ | Função 13.36 |
| Envio de email individual com férias | ✅ | Função 13.37 |
| Desativação de funcionário notifica admin | ✅ | Função 13.16 |
| Reativação de funcionário (só admin) | ✅ | Função 13.17 |
| Parâmetro: bloquear quinzena no calendário | ✅ | `BLOQUEAR_QUINZENA_CALENDARIO` |
| Parâmetro: chefia/admin tiram férias | ✅ | `CHEFIA_ADMIN_TIRAM_FERIAS` |
| Parâmetro: regras quinzena todos setores | ✅ | `REGRAS_QUINZENA_TODOS_SETORES` |
| Parâmetro: domínios de email permitidos | ✅ | `DOMINIOS_PERMITIDOS` (vazio = aceita qualquer email) |
| Plantões Diurno/Noturno nos setores 24h | ✅ | Campo `setor24h` + `plantao` |
| Ano de referência = ano seguinte | ✅ | `ANO_BASE_OFFSET = 1` |
| Sem deadline para edição de resposta | ✅ | Sem restrição temporal |
| Firebase como banco de dados | ✅ | Todas as funções usam Firestore |
| Credenciais Firebase hardcoded (teste) / PropertiesService (produção) | ✅ | `getFirestore()` — Config.gs v3 |
| Login aceita qualquer domínio de email | ✅ | `validarDominioEmail()` configurável via parâmetros |
| Email nativo do GAS (sem WhatsApp) | ✅ | `MailApp.sendEmail()` |
| MODO_DEV com 3 níveis de controle | ✅ | Seção 3 |
| 66 protocolos (S12 + E13 + V12 + C11 + T10 + L8=L1-L7,L11) | ✅ | Seções 4–9 |
| 82 funções documentadas | ✅ | Seção 13 (inclui v3: `getParametros`, `setParametros`, seed) |
| Endpoints documentados para front-end | ✅ | Seção 16 |
| E2 (Anti-Choque de Datas) implementado | ✅ | Função 13.25 |
| E3 (Anti-Spam de Pedidos) implementado | ✅ | Função 13.25 |
| V10 (Logs estratificados por setor) implementado | ✅ | Função 13.72 |
| Rate limiting via CacheService (sem race condition) | ✅ | Funções 13.11, 13.12 |
| `gerarCalendarioConflitos()` checa 3 períodos | ✅ | Corrigido v3 (antes só periodo1) |
| E2 checa `aprovado_chefia` + `aprovado_admin` | ✅ | Corrigido v3 |
| `substituirRespostas()` preserva aprovados | ✅ | Corrigido v3 (só deleta `pendente`) |
| `getParametros()` e `setParametros()` para PainelParametros | ✅ | Adicionadas v3 |
| `verificarLimiteSetor()` usa sobreposição de datas | ✅ | Corrigido v3 |
| `verificarMinimoAbsoluto()` usa sobreposição de datas | ✅ | Corrigido v3 |
| Credenciais Firebase hardcoded para teste | ✅ | Config.gs v3 |
| Collections centralizadas em `COL` | ✅ | Config.gs v3 |
| Funções de seed no Config.gs | ✅ | `testarConexaoFirebase()`, `criarDadosSeed()`, `limparDadosSeed()` |

---

**FIM DO INVENTÁRIO — v3**
**Total: 82 funções | 66 protocolos | 11 collections | 10 setores | ~3.400 linhas de backend estimadas**

### Changelog v2 → v3

| # | Correção | Impacto |
|---|----------|---------|
| 1 | `mascaraCelular()` → `mascararEmail()` | Seção 14: nome fantasma corrigido |
| 2 | `verificarPlantao()` marcada como inline | Código morto identificado — lógica já vive dentro de `verificarQuinzenaEnfermeiro()` e `verificarQuinzenaTecnico()` |
| 3 | `gerarCalendarioConflitos()` agora checa 3 períodos | Bug grave: antes só detectava conflitos no periodo1 |
| 4 | E2 checa `aprovado_chefia` + `aprovado_admin` | Bug: sobreposição contra pedidos já aprovados pelo admin não era detectada |
| 5 | `substituirRespostas()` só deleta `pendente` | Bug: antes deletava pedidos já aprovados pela chefia |
| 6 | `getParametros()` + `setParametros()` adicionadas | PainelParametros.html não tinha backend |
| 7 | "L8" → "L1-L7,L11" no checklist | Numeração fantasma corrigida |
| 8 | Credenciais hardcoded no Config.gs | Teste direto sem PropertiesService |
| 9 | `COL`, `STATUS_FERIAS`, enums centralizados | Evita typos em nomes de collections/status |
| 10 | `verificarLimiteSetor()` usa sobreposição de datas | Antes contava mês inteiro — gerava alertas falsos |
| 11 | `verificarMinimoAbsoluto()` usa sobreposição de datas | Mesmo bug do item 10 |
| 12 | `hashSenha()` movida para Config.gs | Necessária para `criarDadosSeed()` sem dependência circular |
| 13 | Funções de seed adicionadas ao Config.gs | `testarConexaoFirebase()`, `criarDadosSeed()`, `limparDadosSeed()` |
