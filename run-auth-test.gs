/**
 * Teste AuthService
 */

// Mocks
function protocoloAtivo() { return true; }
function sanitizarInput(i) { return i; }
function registrarLog() { return; }
function mascararEmail(e) { return e; }
function validarRateLimit() { return; }
function validarDominioEmail() { return; }
function enviarOtpEmail() { return true; }
function hashSenha(s) { return s; }

// Mock do banco de dados (variável global)
var mockDb = {
  funcionarios: [
    { id: '1', email: 'teste@hospital.com.br', nome: 'Teste', ativo: true, perfil: 'admin', setorId: 'S1' }
  ],
  otpCodes: []
};

// Mock do Firestore
function firestoreQuery(col, filters) {
  if (col === COL.FUNCIONARIOS) {
    var emailFilter = filters.find(function(f) { return f.field === 'email'; });
    return mockDb.funcionarios.filter(function(u) { return u.email === emailFilter.value; });
  }
  if (col === COL.OTP_CODES) {
    return mockDb.otpCodes.filter(function(c) { return c.usado === false; });
  }
  return [];
}

function firestoreCreate(col, data) {
  if (col === COL.OTP_CODES) {
    data.id = 'otp_' + Math.random();
    mockDb.otpCodes.push(data);
  }
}

function firestoreUpdate(col, id, data) {
  if (col === COL.OTP_CODES) {
    var idx = -1;
    for(var i=0; i<mockDb.otpCodes.length; i++) {
      if(mockDb.otpCodes[i].id === id) { idx = i; break; }
    }
    if (idx !== -1) {
      for(var key in data) { mockDb.otpCodes[idx][key] = data[key]; }
    }
  }
}

function firestoreDelete(col, id) {
  if (col === COL.OTP_CODES) {
    mockDb.otpCodes = mockDb.otpCodes.filter(function(c) { return c.id !== id; });
  }
}

// Constantes necessárias
var COL = { FUNCIONARIOS: 'funcionarios', OTP_CODES: 'otpCodes' };
var CONFIG = { OTP_DURACAO_MINUTOS: 10, MAX_TENTATIVAS_OTP: 3, SESSAO_DURACAO_HORAS: 8 };
var DOMINIOS_PERMITIDOS = ['hospital.com.br'];
var EMAIL_TEMPLATES = { OTP: { assunto: 'A', corpo: 'B' } };

// --- INCLUIR O CÓDIGO DO AUTHSERVICE ---
// (Copiado manualmente ou via script, aqui vou incluir as funções principais)

function testRunner() {
  console.log('--- Iniciando Testes ---');
  
  try {
    var user = buscarUsuarioPorEmail('teste@hospital.com.br');
    console.log('Test 1 (buscarUsuarioPorEmail): ' + (user ? 'PASS' : 'FAIL'));

    var resOtp = gerarOTP('teste@hospital.com.br');
    console.log('Test 2 (gerarOTP): ' + (resOtp.sucesso ? 'PASS' : 'FAIL'));
    var otpGerado = mockDb.otpCodes[0].codigo;

    var resVal = validarOTP('teste@hospital.com.br', otpGerado);
    console.log('Test 3 (validarOTP Sucesso): ' + (resVal.sucesso ? 'PASS' : 'FAIL'));
    
  } catch (e) {
    console.log('ERRO: ' + e.message);
  }
  
  console.log('--- Testes Finalizados ---');
}

// Adicionar aqui as funções do AuthService (2).gs para o gas-fakes processar
// buscarUsuarioPorEmail, gerarOTP, validarOTP, etc.
/**
 * ==========================================
 * AUTHSERVICE.GS - Autenticação e Sessão
 * Sistema de Gestão de Férias Hospitalar v3
 * ==========================================
 */

// ─────────────────────────────────────────
// LOGIN COM OTP
// ─────────────────────────────────────────

function buscarUsuarioPorEmail(email) {
  if (protocoloAtivo('S4')) email = sanitizarInput(email);
  if (protocoloAtivo('S2')) validarDominioEmail(email);
  
  var usuarios = firestoreQuery(COL.FUNCIONARIOS, [
    { field: 'email', op: 'EQUAL', value: email.toLowerCase().trim() },
    { field: 'ativo', op: 'EQUAL', value: true }
  ]);
  
  if (protocoloAtivo('S1') && usuarios.length === 0) {
    registrarLog('TENTATIVA_LOGIN_EMAIL_INEXISTENTE', { email: mascararEmail(email) });
    throw new Error('Dados incorretos. Tente novamente.');
  }
  
  if (usuarios.length === 0) {
    return null;
  }
  
  return usuarios[0];
}

function gerarOTP(email) {
  if (protocoloAtivo('S4')) email = sanitizarInput(email);
  if (protocoloAtivo('S3')) validarRateLimit(email);
  
  var usuario = buscarUsuarioPorEmail(email);
  if (!usuario) {
    if (protocoloAtivo('S1')) {
      throw new Error('Dados incorretos. Tente novamente.');
    }
    return null;
  }
  
  // Gerar código OTP de 6 dígitos
  var codigo = Math.floor(100000 + Math.random() * 900000).toString();
  
  // Salvar no Firestore com expiração
  var expiracao = new Date();
  expiracao.setMinutes(expiracao.getMinutes() + CONFIG.OTP_DURACAO_MINUTOS);
  
  firestoreCreate(COL.OTP_CODES, {
    email: email.toLowerCase().trim(),
    codigo: codigo,
    expiracao: expiracao,
    tentativas: 0,
    usado: false,
    criadoEm: new Date()
  });
  
  // Enviar email
  enviarOtpEmail(email, codigo, usuario.nome);
  
  registrarLog('OTP_GERADO', { 
    usuarioId: usuario.id, 
    email: mascararEmail(email) 
  });
  
  return { sucesso: true, mensagem: 'Código enviado para seu email' };
}

function validarOTP(email, codigo) {
  if (protocoloAtivo('S4')) {
    email = sanitizarInput(email);
    codigo = sanitizarInput(codigo);
  }
  
  var usuario = buscarUsuarioPorEmail(email);
  if (!usuario) {
    if (protocoloAtivo('S1')) {
      throw new Error('Dados incorretos. Tente novamente.');
    }
    return null;
  }
  
  // Buscar código ativo
  var codigos = firestoreQuery(COL.OTP_CODES, [
    { field: 'email', op: 'EQUAL', value: email.toLowerCase().trim() },
    { field: 'usado', op: 'EQUAL', value: false }
  ], { field: 'criadoEm', direction: 'DESCENDING' }, 1);
  
  if (codigos.length === 0) {
    registrarLog('OTP_INVALIDO', { 
      usuarioId: usuario.id, 
      motivo: 'codigo_nao_encontrado' 
    });
    throw new Error('Código inválido ou expirado');
  }
  
  var codigoRegistro = codigos[0];
  
  // Verificar expiração
  if (new Date() > new Date(codigoRegistro.expiracao)) {
    if (protocoloAtivo('S9')) {
      firestoreDelete(COL.OTP_CODES, codigoRegistro.id);
    }
    registrarLog('OTP_EXPIRADO', { usuarioId: usuario.id });
    throw new Error('Código expirado. Solicite um novo.');
  }
  
  // Verificar tentativas
  if (codigoRegistro.tentativas >= CONFIG.MAX_TENTATIVAS_OTP) {
    firestoreDelete(COL.OTP_CODES, codigoRegistro.id);
    registrarLog('OTP_BLOQUEADO_TENTATIVAS', { usuarioId: usuario.id });
    throw new Error('Máximo de tentativas excedido. Solicite um novo código.');
  }
  
  // Validar código
  if (codigoRegistro.codigo !== codigo) {
    firestoreUpdate(COL.OTP_CODES, codigoRegistro.id, {
      tentativas: codigoRegistro.tentativas + 1
    });
    registrarLog('OTP_ERRADO', { 
      usuarioId: usuario.id, 
      tentativa: codigoRegistro.tentativas + 1 
    });
    throw new Error('Código incorreto');
  }
  
  // Código válido - marcar como usado
  if (protocoloAtivo('S9')) {
    firestoreUpdate(COL.OTP_CODES, codigoRegistro.id, { usado: true });
  }
  firestoreDelete(COL.OTP_CODES, codigoRegistro.id);
  
  // Criar sessão
  var sessao = criarSessao(usuario);
  
  registrarLog('LOGIN_SUCESSO', { 
    usuarioId: usuario.id, 
    tipo: 'OTP',
    perfil: usuario.perfil 
  });
  
  return {
    sucesso: true,
    token: sessao.token,
    usuario: {
      id: usuario.id,
      nome: usuario.nome,
      email: usuario.email,
      perfil: usuario.perfil,
      setor: usuario.setor,
      setorId: usuario.setorId
    }
  };
}

// ─────────────────────────────────────────
// LOGIN ADMIN (Email + Senha)
// ─────────────────────────────────────────

function loginAdmin(email, senha) {
  if (protocoloAtivo('S4')) {
    email = sanitizarInput(email);
    senha = sanitizarInput(senha);
  }
  if (protocoloAtivo('S3')) validarRateLimit(email);
  
  var usuario = buscarUsuarioPorEmail(email);
  
  if (!usuario || usuario.perfil !== 'admin') {
    if (protocoloAtivo('S1')) {
      registrarLog('TENTATIVA_LOGIN_ADMIN_NEGADO', { email: mascararEmail(email) });
      throw new Error('Dados incorretos. Tente novamente.');
    }
    throw new Error('Acesso negado');
  }
  
  // Verificar senha (hash simples para demonstração)
  var senhaHash = hashSenha(senha);
  if (usuario.senhaHash !== senhaHash) {
    if (protocoloAtivo('S3')) incrementarTentativasFalhas(email);
    registrarLog('LOGIN_ADMIN_SENHA_ERRADA', { usuarioId: usuario.id });
    throw new Error('Dados incorretos. Tente novamente.');
  }
  
  // Criar sessão
  var sessao = criarSessao(usuario);
  
  registrarLog('LOGIN_ADMIN_SUCESSO', { usuarioId: usuario.id });
  
  return {
    sucesso: true,
    token: sessao.token,
    usuario: {
      id: usuario.id,
      nome: usuario.nome,
      email: usuario.email,
      perfil: usuario.perfil
    }
  };
}

// ─────────────────────────────────────────
// GESTÃO DE SESSÃO
// ─────────────────────────────────────────

function criarSessao(usuario) {
  var token = Utilities.getUuid();
  var expiracao = new Date();
  expiracao.setHours(expiracao.getHours() + CONFIG.SESSAO_DURACAO_HORAS);
  
  var sessao = {
    token: token,
    usuarioId: usuario.id,
    email: usuario.email,
    perfil: usuario.perfil,
    setorId: usuario.setorId || null,
    criadoEm: new Date(),
    expiracao: expiracao,
    ativa: true
  };
  
  // Salvar sessão no PropertiesService (temporário)
  var props = PropertiesService.getScriptProperties();
  props.setProperty('SESSAO_' + token, JSON.stringify(sessao));
  
  return sessao;
}

function getSessionUser(token) {
  if (!token) return null;
  
  var props = PropertiesService.getScriptProperties();
  var sessaoJson = props.getProperty('SESSAO_' + token);
  
  if (!sessaoJson) return null;
  
  var sessao = JSON.parse(sessaoJson);
  
  // Verificar expiração
  if (new Date() > new Date(sessao.expiracao)) {
    props.deleteProperty('SESSAO_' + token);
    return null;
  }
  
  return sessao;
}

function verificarSessaoAtiva(token) {
  var sessao = getSessionUser(token);
  return sessao !== null;
}

function validarPermissao(token, permissaoRequerida) {
  var sessao = getSessionUser(token);
  
  if (!sessao) {
    throw new Error('Sessão expirada. Faça login novamente.');
  }
  
  var hierarquia = {
    'funcionario': 1,
    'chefia': 2,
    'admin': 3
  };
  
  var nivelUsuario = hierarquia[sessao.perfil] || 0;
  var nivelRequerido = hierarquia[permissaoRequerida] || 0;
  
  if (nivelUsuario < nivelRequerido) {
    throw new Error('Permissão insuficiente');
  }
  
  return sessao;
}

function logout(token) {
  if (token) {
    var props = PropertiesService.getScriptProperties();
    var sessaoJson = props.getProperty('SESSAO_' + token);
    if (sessaoJson) {
      var sessao = JSON.parse(sessaoJson);
      registrarLog('LOGOUT', { usuarioId: sessao.usuarioId });
      props.deleteProperty('SESSAO_' + token);
    }
  }
  return { sucesso: true };
}

// ─────────────────────────────────────────
// VALIDAÇÕES DE SEGURANÇA
// ─────────────────────────────────────────

function validarDominioEmail(email) {
  var dominio = email.split('@')[1];
  if (!dominio || DOMINIOS_PERMITIDOS.indexOf(dominio.toLowerCase()) === -1) {
    throw new Error('Domínio de email não autorizado');
  }
}

function validarRateLimit(email) {
  var cache = CacheService.getScriptCache();
  var chave = 'RATE_' + email.toLowerCase().trim();
  var tentativas = cache.get(chave);
  
  if (tentativas) {
    var count = parseInt(tentativas, 10);
    if (count >= 5) {
      throw new Error('Muitas tentativas. Aguarde 15 minutos.');
    }
    cache.put(chave, (count + 1).toString(), 900); // 15 minutos
  } else {
    cache.put(chave, '1', 60); // 1 minuto inicial
  }
}

function incrementarTentativasFalhas(email) {
  var cache = CacheService.getScriptCache();
  var chave = 'FAIL_' + email.toLowerCase().trim();
  var tentativas = cache.get(chave);
  
  if (tentativas) {
    cache.put(chave, (parseInt(tentativas, 10) + 1).toString(), 900);
  } else {
    cache.put(chave, '1', 900);
  }
}

function hashSenha(senha) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, senha)
    .map(function(b) { return (b + 256).toString(16).slice(-2); })
    .join('');
}

function enviarOtpEmail(email, codigo, nome) {
  try {
    var template = EMAIL_TEMPLATES.OTP;
    var corpo = template.corpo.replace('{codigo}', codigo);
    if (nome) {
      corpo = corpo.replace('{nome}', nome);
    }
    
    MailApp.sendEmail({
      to: email,
      subject: template.assunto,
      body: corpo,
      name: 'Sistema de Férias Hospitalar'
    });
    
    return true;
  } catch (e) {
    Logger.log('Erro ao enviar email OTP: ' + e.message);
    throw new Error('Erro ao enviar código. Tente novamente.');
  }
}


testRunner();
