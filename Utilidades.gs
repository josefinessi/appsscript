/**
 * ==========================================
 * UTILIDADES.GS - Funções Auxiliares
 * Sistema de Gestão de Férias Hospitalar v3
 * ==========================================
 */

// ─────────────────────────────────────────
// SANITIZAÇÃO E FORMATAÇÃO
// ─────────────────────────────────────────

function sanitizarInput(dados) {
  if (typeof dados === 'string') {
    // Remover caracteres perigosos
    return dados
      .replace(/[<>]/g, '') // Remove < >
      .replace(/javascript:/gi, '')
      .replace(/on\w+=/gi, '')
      .trim();
  }
  
  if (typeof dados === 'object' && dados !== null) {
    var limpo = {};
    for (var key in dados) {
      if (dados.hasOwnProperty(key)) {
        // Sanitizar chave também
        var chaveLimpa = key.replace(/[^a-zA-Z0-9_]/g, '');
        limpo[chaveLimpa] = sanitizarInput(dados[key]);
      }
    }
    return limpo;
  }
  
  return dados;
}

function formatarCPF(cpf) {
  if (!cpf) return '';
  var numeros = cpf.toString().replace(/\D/g, '');
  if (numeros.length !== 11) return cpf;
  
  return numeros.replace(
    /(\d{3})(\d{3})(\d{3})(\d{2})/,
    '$1.$2.$3-$4'
  );
}

function formatarTelefone(telefone) {
  if (!telefone) return '';
  var numeros = telefone.toString().replace(/\D/g, '');
  
  if (numeros.length === 11) {
    return numeros.replace(/(\d{2})(\d{5})(\d{4})/, '($1) $2-$3');
  }
  if (numeros.length === 10) {
    return numeros.replace(/(\d{2})(\d{4})(\d{4})/, '($1) $2-$3');
  }
  
  return telefone;
}

function formatarData(data) {
  if (!data) return '';
  var d = new Date(data);
  if (isNaN(d.getTime())) return '';
  
  return d.toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric'
  });
}

function formatarDataHora(data) {
  if (!data) return '';
  var d = new Date(data);
  if (isNaN(d.getTime())) return '';
  
  return d.toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
}

function mascararEmail(email) {
  if (!email) return '';
  var partes = email.split('@');
  if (partes.length !== 2) return email;
  
  var nome = partes[0];
  var dominio = partes[1];
  
  var nomeMascarado = nome.charAt(0) + '***' + nome.charAt(nome.length - 1);
  var dominioPartes = dominio.split('.');
  var dominioMascarado = dominioPartes
    .map(function(p) { return p.charAt(0) + '***'; })
    .join('.');
  
  return nomeMascarado + '@' + dominioMascarado;
}

// ─────────────────────────────────────────
// LOCKS (CONCORRÊNCIA)
// ─────────────────────────────────────────

function adquirirLock(chave, timeoutSegundos) {
  timeoutSegundos = timeoutSegundos || 30;
  var lockId = 'lock_' + chave;
  var expiracao = new Date();
  expiracao.setSeconds(expiracao.getSeconds() + timeoutSegundos);
  
  // Tentar criar lock
  try {
    var existente = firestoreGet(COL.LOCKS, lockId);
    if (existente && new Date() < new Date(existente.expiracao)) {
      throw new Error('Recurso ocupado. Tente novamente.');
    }
    
    firestoreCreate(COL.LOCKS, {
      chave: chave,
      expiracao: expiracao,
      criadoEm: new Date()
    }, lockId);
    
    return true;
  } catch (e) {
    Logger.log('Erro ao adquirir lock: ' + e.message);
    throw new Error('Sistema ocupado. Tente novamente em alguns segundos.');
  }
}

function liberarLock(chave) {
  var lockId = 'lock_' + chave;
  firestoreDelete(COL.LOCKS, lockId);
}

// ─────────────────────────────────────────
// PARÂMETROS DO SISTEMA
// ─────────────────────────────────────────

function getParametros() {
  var parametros = firestoreGetAll(COL.PARAMETROS);
  
  var defaults = {
    BLOQUEAR_QUINZENA_CALENDARIO: false,
    CHEFIA_ADMIN_TIRAM_FERIAS: true,
    REGRAS_QUINZENA_TODOS_SETORES: false
  };
  
  var resultado = { ...defaults };
  
  parametros.forEach(function(p) {
    resultado[p.chave] = p.valor;
  });
  
  return resultado;
}

function setParametros(novosParametros, token) {
  if (protocoloAtivo('S7')) validarPermissao(token, 'admin');
  
  var parametrosPermitidos = [
    'BLOQUEAR_QUINZENA_CALENDARIO',
    'CHEFIA_ADMIN_TIRAM_FERIAS',
    'REGRAS_QUINZENA_TODOS_SETORES'
  ];
  
  var resultados = { sucesso: [], erro: [] };
  
  for (var chave in novosParametros) {
    if (parametrosPermitidos.indexOf(chave) === -1) continue;
    
    try {
      // Buscar se já existe
      var existentes = firestoreQuery(COL.PARAMETROS, [
        { field: 'chave', op: 'EQUAL', value: chave }
      ]);
      
      var dados = {
        chave: chave,
        valor: novosParametros[chave],
        atualizadoEm: new Date()
      };
      
      if (existentes.length > 0) {
        firestoreUpdate(COL.PARAMETROS, existentes[0].id, dados);
      } else {
        firestoreCreate(COL.PARAMETROS, dados);
      }
      
      resultados.sucesso.push(chave);
    } catch (e) {
      resultados.erro.push({ chave: chave, erro: e.message });
    }
  }
  
  registrarLog('PARAMETROS_ATUALIZADOS', { 
    atualizados: resultados.sucesso 
  });
  
  return resultados;
}

// ─────────────────────────────────────────
// DOGet - Página Inicial
// ─────────────────────────────────────────

function doGet(e) {
  var page = e.parameter.page || 'login';
  
  switch(page) {
    case 'login':
      return HtmlService.createHtmlOutputFromFile('Login')
        .setTitle('Sistema de Férias - Login')
        .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
    
    case 'formulario':
      return HtmlService.createHtmlOutputFromFile('Formulario')
        .setTitle('Solicitar Férias')
        .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
    
    case 'painel':
      return HtmlService.createHtmlOutputFromFile('PainelRespostas')
        .setTitle('Painel de Aprovações')
        .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
    
    case 'dashboard':
      return HtmlService.createHtmlOutputFromFile('PainelDashboard')
        .setTitle('Dashboard')
        .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
    
    case 'cadastros':
      return HtmlService.createHtmlOutputFromFile('PainelCadastros')
        .setTitle('Cadastros')
        .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
    
    default:
      return HtmlService.createHtmlOutputFromFile('Login')
        .setTitle('Sistema de Férias');
  }
}

