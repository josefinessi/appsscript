/**
 * Script de teste para AprovacaoService utilizando gas-fakes
 */
import "@mcpher/gas-fakes/main.js";
import fs from 'fs';

// --- MOCKS GLOBAIS ---
global.STATUS_FERIAS = { 
  PENDENTE: 'pendente', 
  APROVADO_CHEFIA: 'aprovado_chefia', 
  APROVADO_ADMIN: 'aprovado_admin', 
  RECUSADO: 'recusado' 
};
global.COL = { FERIAS: 'ferias', FUNCIONARIOS: 'funcionarios', LOGS: 'logs', LOCKS: 'locks' };
global.EMAIL_TEMPLATES = { 
  FERIAS_APROVADA: { assunto: 'A', corpo: 'B' }, 
  FERIAS_RECUSADA: { assunto: 'C', corpo: 'D' } 
};

// --- MOCKS DE FUNÇÕES ---
const behaviorMock = {
  sandBoxMode: false,
  sandboxMode: false,
  strictSandbox: false,
  trash: () => {},
  setIdWhitelist: () => {},
  newIdWhitelistItem: () => ({ setWrite: () => {} })
};

// gas-fakes já define Logger e outros no global, vamos apenas usá-los se possível
// ou usar Object.defineProperty se forem read-only
const defineGlobal = (name, value) => {
  try {
    global[name] = value;
  } catch (e) {
    Object.defineProperty(global, name, { value, writable: true, configurable: true });
  }
};

defineGlobal('protocoloAtivo', () => true);
defineGlobal('sanitizarInput', (i) => i);
defineGlobal('getSessionUser', () => ({ usuarioId: 'user123', setorId: 'setor123', perfil: 'chefia' }));
defineGlobal('firestoreGet', () => ({ 
  id: 'pedido123', 
  setorId: 'setor123', 
  status: 'pendente', 
  funcionarioId: 'func123',
  periodos: [{ dataInicio: new Date(), dataFim: new Date() }] // Adicionado para evitar erro no map
}));
defineGlobal('firestoreUpdate', () => ({}));
defineGlobal('registrarLog', () => ({}));
defineGlobal('adquirirLock', () => ({}));
defineGlobal('liberarLock', () => ({}));
defineGlobal('notificarAdminNovoPedido', () => ({}));
defineGlobal('notificarFuncionarioRecusa', () => ({}));
defineGlobal('notificarFuncionarioAprovacao', () => ({}));
defineGlobal('validarPermissao', () => ({}));
defineGlobal('firestoreQuery', () => []);
defineGlobal('formatarData', (d) => d);

// ScriptApp já é definido pelo gas-fakes, vamos apenas adicionar o __behavior se necessário
if (global.ScriptApp) {
  if (!global.ScriptApp.__behavior) {
    global.ScriptApp.__behavior = behaviorMock;
  }
} else {
  defineGlobal('ScriptApp', { getScriptId: () => 'test-id', __behavior: behaviorMock });
}

// --- CARREGAR O SERVIÇO ---
const code = fs.readFileSync('AprovacaoService (2).gs', 'utf8');
// Transformar 'function name()' em 'global.name = function()'
const transformedCode = code.replace(/^function\s+([a-zA-Z0-9_]+)\s*\(/gm, 'global.$1 = function(');
eval(transformedCode);

// --- TESTES ---
console.log('--- Iniciando Testes de AprovacaoService ---');

try {
  const res1 = aprovarPedidoChefia('pedido123', 'observacao teste', 'token123');
  console.log('Test 1 (aprovarPedidoChefia): ' + (res1.sucesso ? 'PASS' : 'FAIL'));
} catch (e) {
  console.log('Test 1 (aprovarPedidoChefia) ERROR: ' + e.message);
}

try {
  const res2 = recusarPedidoChefia('pedido123', 'motivo curto', 'token123');
  console.log('Test 2 (recusarPedidoChefia - erro esperado): ' + JSON.stringify(res2));
} catch (e) {
  console.log('Test 2 (recusarPedidoChefia - erro esperado): PASS (Erro: ' + e.message + ')');
}

console.log('--- Testes Finalizados ---');
