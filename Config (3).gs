/**
 * ==========================================
 * CONFIG.GS - Configuração Central do Sistema
 * Sistema de Gestão de Férias Hospitalar v3
 * ==========================================
 */

// ─────────────────────────────────────────
// 1. CREDENCIAIS FIREBASE (hardcoded para teste)
// ─────────────────────────────────────────
var FIREBASE_PROJECT_ID = 'sistema-ferias-hospital';
var FIREBASE_CLIENT_EMAIL = 'firebase-adminsdk-fbsvc@sistema-ferias-hospital.iam.gserviceaccount.com';
var FIREBASE_PRIVATE_KEY = '-----BEGIN PRIVATE KEY-----\nMIIEvQIBADANBgkqhkiG9w0BAQEFAASCBKcwggSjAgEAAoIBAQC...\n-----END PRIVATE KEY-----\n';
var FIREBASE_DATABASE_URL = 'https://sistema-ferias-hospital.firebaseio.com';

// ─────────────────────────────────────────
// 2. MODO DESENVOLVIMENTO E PROTOCOLOS
// ─────────────────────────────────────────
const MODO_DEV = true; // true = todos os protocolos desligados

const PROTOCOLOS_CATEGORIA = {
  S: true,   // Segurança (S1-S12)
  E: true,   // Integridade (E1-E13)
  V: true,   // Visibilidade (V1-V12)
  T: true,   // Filas e Concorrência (T1-T10)
  C: true,   // Anti-Travamento/Quotas (C1-C11)
  L: true    // Contingência/Escala (L1-L11)
};

const PROTOCOLOS = {
  // Segurança
  S1: true, S2: true, S3: true, S4: true, S5: true, S6: true,
  S7: true, S8: true, S9: true, S10: true, S11: true, S12: true,
  // Integridade
  E1: true, E2: true, E3: true, E4: true, E5: true, E6: true,
  E7: true, E8: true, E9: true, E10: true, E11: true, E12: true, E13: true,
  // Visibilidade
  V1: true, V2: true, V3: true, V4: true, V5: true, V6: true,
  V7: true, V8: true, V9: true, V10: true, V11: true, V12: true,
  // Filas e Concorrência
  T1: true, T2: true, T3: true, T4: true, T5: true,
  T6: true, T7: true, T8: true, T9: true, T10: true,
  // Anti-Travamento
  C1: true, C2: true, C3: true, C4: true, C5: true,
  C6: true, C7: true, C8: true, C9: true, C10: true, C11: true,
  // Contingência/Escala
  L1: true, L2: true, L3: true, L4: true, L5: true, L6: true, L7: true, L11: true
};

function protocoloAtivo(codigo) {
  if (MODO_DEV) return false;
  var categoria = codigo.charAt(0);
  if (!PROTOCOLOS_CATEGORIA[categoria]) return false;
  return PROTOCOLOS[codigo] === true;
}

// ─────────────────────────────────────────
// 3. ENUMS E CONSTANTES
// ─────────────────────────────────────────

// Collections do Firestore
const COL = {
  FUNCIONARIOS: 'funcionarios',
  FERIAS: 'ferias',
  SETORES: 'setores',
  OTP_CODES: 'otpCodes',
  LOGS: 'logs',
  ANOS_ENCERRADOS: 'anosEncerrados',
  PARAMETROS: 'parametros',
  LOCKS: 'locks',
  AUDITORIA: 'auditoria',
  PLANTOES: 'plantoes'
};

// Status de férias
const STATUS_FERIAS = {
  PENDENTE: 'pendente',
  APROVADO_CHEFIA: 'aprovado_chefia',
  APROVADO_ADMIN: 'aprovado_admin',
  RECUSADO: 'recusado',
  CANCELADO: 'cancelado',
  CONCLUIDO: 'concluido'
};

// Categorias de funcionários
const CATEGORIAS = [
  'enfermeiro',
  'tecnico_enfermagem',
  'administrativo',
  'chefia',
  'admin'
];

// Permissões do sistema
const PERMISSOES = {
  FUNCIONARIO: 'funcionario',
  CHEFIA: 'chefia',
  ADMIN: 'admin'
};

// Tipos de plantão para quinzena
const PLANTOES = {
  DIURNO: 'diurno',
  NOTURNO: 'noturno',
  REVESAMENTO: 'revesamento',
  FOLGA: 'folga'
};

// Configurações de sessão
const CONFIG = {
  SESSAO_DURACAO_HORAS: 8,
  OTP_DURACAO_MINUTOS: 10,
  MAX_TENTATIVAS_OTP: 3,
  BLOQUEIO_MINUTOS: 15,
  MAX_DIAS_FERIAS: 30,
  MIN_DIAS_ANTECEDENCIA: 15
};

// Domínios permitidos
const DOMINIOS_PERMITIDOS = [
  'hospital.com.br',
  'hospital.local'
];

// Templates de email
const EMAIL_TEMPLATES = {
  OTP: {
    assunto: 'Código de Acesso - Sistema de Férias',
    corpo: 'Seu código de acesso é: {codigo}\n\nVálido por 10 minutos.\nNão compartilhe este código.'
  },
  FERIAS_APROVADA: {
    assunto: 'Férias Aprovadas',
    corpo: 'Olá {nome},\n\nSuas férias foram aprovadas:\nPeríodo 1: {periodo1}\nPeríodo 2: {periodo2}\nPeríodo 3: {periodo3}\n\nAproveite seu descanso!'
  },
  FERIAS_RECUSADA: {
    assunto: 'Solicitação de Férias Recusada',
    corpo: 'Olá {nome},\n\nSua solicitação de férias foi recusada.\nMotivo: {motivo}\n\nEntre em contato com sua chefia.'
  },
  PEDIDO_NOVO: {
    assunto: 'Novo Pedido de Férias',
    corpo: 'Novo pedido de férias de {funcionario} ({setor}).\nAcesse o painel para aprovar.'
  }
};

// ─────────────────────────────────────────
// 4. UTILITÁRIOS DE CONFIGURAÇÃO
// ─────────────────────────────────────────

function getFirebaseHeaders() {
  return {
    'Authorization': 'Bearer ' + getFirebaseToken(),
    'Content-Type': 'application/json'
  };
}

function getFirebaseToken() {
  var jwtHeader = Utilities.base64EncodeWebSafe(JSON.stringify({
    alg: 'RS256',
    typ: 'JWT'
  }), Utilities.Charset.UTF_8);
  
  var now = Math.floor(Date.now() / 1000);
  var jwtClaim = Utilities.base64EncodeWebSafe(JSON.stringify({
    iss: FIREBASE_CLIENT_EMAIL,
    sub: FIREBASE_CLIENT_EMAIL,
    aud: 'https://identitytoolkit.googleapis.com/google.identity.identitytoolkit.v1.IdentityToolkit',
    iat: now,
    exp: now + 3600,
    scope: 'https://www.googleapis.com/auth/firebase.database https://www.googleapis.com/auth/userinfo.email'
  }), Utilities.Charset.UTF_8);
  
  var signature = Utilities.computeRsaSha256Signature(
    jwtHeader + '.' + jwtClaim,
    FIREBASE_PRIVATE_KEY.replace(/\\n/g, '\n')
  );
  
  return jwtHeader + '.' + jwtClaim + '.' + Utilities.base64EncodeWebSafe(signature);
}

