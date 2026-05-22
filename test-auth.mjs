/**
 * Script de teste para AuthService utilizando gas-fakes
 */
import "@mcpher/gas-fakes/main.js";
import fs from 'fs';

// --- MOCKS GLOBAIS ---
global.COL = { 
  FUNCIONARIOS: 'funcionarios', 
  OTP_CODES: 'otpCodes', 
  LOGS: 'logs' 
};
global.CONFIG = { 
  OTP_DURACAO_MINUTOS: 10, 
  MAX_TENTATIVAS_OTP: 3,
  SESSAO_DURACAO_HORAS: 8
};
global.DOMINIOS_PERMITIDOS = ['hospital.com.br'];
global.EMAIL_TEMPLATES = { 
  OTP: { assunto: 'Código', corpo: 'Seu código é {codigo}' } 
};

// --- MOCKS DE FUNÇÕES ---
const defineGlobal = (name, value) => {
  try {
    global[name] = value;
  } catch (e) {
    Object.defineProperty(global, name, { value, writable: true, configurable: true });
  }
};

defineGlobal('protocoloAtivo', () => true);
defineGlobal('sanitizarInput', (i) => i);
defineGlobal('mascararEmail', (e) => e);
defineGlobal('registrarLog', () => ({}));
defineGlobal('validarRateLimit', () => ({}));
defineGlobal('enviarOtpEmail', () => true);
defineGlobal('MailApp', { sendEmail: () => { console.log('Mock MailApp.sendEmail called'); } });
defineGlobal('incrementarTentativasFalhas', () => ({}));
defineGlobal('hashSenha', (s) => s); // Mock simples

// Mock do Firestore
let mockDb = {
  funcionarios: [
    { id: '1', email: 'teste@hospital.com.br', nome: 'Teste', ativo: true, perfil: 'admin', setorId: 'S1' }
  ],
  otpCodes: []
};

defineGlobal('firestoreQuery', (col, filters) => {
  if (col === global.COL.FUNCIONARIOS) {
    const emailFilter = filters.find(f => f.field === 'email');
    return mockDb.funcionarios.filter(u => u.email === emailFilter.value);
  }
  if (col === global.COL.OTP_CODES) {
    return mockDb.otpCodes.filter(c => c.usado === false);
  }
  return [];
});

defineGlobal('firestoreCreate', (col, data) => {
  if (col === global.COL.OTP_CODES) {
    data.id = 'otp_' + Math.random();
    mockDb.otpCodes.push(data);
  }
});

defineGlobal('firestoreUpdate', (col, id, data) => {
  if (col === global.COL.OTP_CODES) {
    const idx = mockDb.otpCodes.findIndex(c => c.id === id);
    if (idx !== -1) mockDb.otpCodes[idx] = { ...mockDb.otpCodes[idx], ...data };
  }
});

defineGlobal('firestoreDelete', (col, id) => {
  if (col === global.COL.OTP_CODES) {
    mockDb.otpCodes = mockDb.otpCodes.filter(c => c.id !== id);
  }
});

// Mock do ScriptApp e PropertiesService
const behaviorMock = { trash: () => {} };
if (global.ScriptApp) {
  if (!global.ScriptApp.__behavior) {
    global.ScriptApp.__behavior = behaviorMock;
  }
} else {
  defineGlobal('ScriptApp', { 
    getScriptId: () => 'test-id', 
    __behavior: behaviorMock,
    getOAuthToken: () => 'fake-token'
  });
}

const propsMock = {
  data: {},
  setProperty: function(k, v) { this.data[k] = v; },
  getProperty: function(k) { return this.data[k]; },
  deleteProperty: function(k) { delete this.data[k]; }
};

if (global.PropertiesService) {
  // Mockar se necessário, mas gas-fakes já deve prover
} else {
  defineGlobal('PropertiesService', {
    getScriptProperties: () => propsMock
  });
}

if (global.CacheService) {
  // gas-fakes já provê
} else {
  defineGlobal('CacheService', {
    getScriptCache: () => ({
      get: () => null,
      put: () => {}
    })
  });
}

if (global.UrlFetchApp) {
  // gas-fakes já provê
} else {
  defineGlobal('UrlFetchApp', {
    fetch: () => ({
      getContentText: () => '{}',
      getResponseCode: () => 200
    })
  });
}

// --- CARREGAR O SERVIÇO ---
const code = fs.readFileSync('AuthService (2).gs', 'utf8');
const transformedCode = code.replace(/^function\s+([a-zA-Z0-9_]+)\s*\(/gm, 'global.$1 = function(');
eval(transformedCode);

// --- TESTES ---
console.log('--- Iniciando Testes de AuthService ---');

try {
  // Teste 1: Buscar usuário
  const user = buscarUsuarioPorEmail('teste@hospital.com.br');
  console.log('Test 1 (buscarUsuarioPorEmail):', user ? 'PASS' : 'FAIL');

  // Teste 2: Gerar OTP
  const resOtp = gerarOTP('teste@hospital.com.br');
  console.log('Test 2 (gerarOTP):', resOtp.sucesso ? 'PASS' : 'FAIL');
  const otpGerado = mockDb.otpCodes[0].codigo;

  // Teste 3: Validar OTP (Sucesso)
  const resVal = validarOTP('teste@hospital.com.br', otpGerado);
  console.log('Test 3 (validarOTP Sucesso):', resVal.sucesso ? 'PASS' : 'FAIL');
  console.log('Token gerado:', resVal.token);

  // Teste 4: Validar OTP (Erro - Código Errado)
  try {
    validarOTP('teste@hospital.com.br', '000000');
    console.log('Test 4 (validarOTP Erro): FAIL (Deveria ter lançado erro)');
  } catch (e) {
    console.log('Test 4 (validarOTP Erro): PASS (Erro: ' + e.message + ')');
  }

} catch (e) {
  console.error('ERRO GLOBAL NOS TESTES:', e.message);
}

console.log('--- Testes Finalizados ---');
