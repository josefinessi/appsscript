/**
 * ==========================================
 * LOGSERVICE.GS - Auditoria e Logs
 * Sistema de Gestão de Férias Hospitalar v3
 * ==========================================
 */

function registrarLog(acao, dados) {
  try {
    var log = {
      acao: acao,
      dados: dados || {},
      timestamp: new Date(),
      ip: Session.getActiveUser().getEmail() || 'sistema',
      userAgent: 'AppsScript'
    };
    
    firestoreCreate(COL.LOGS, log);
    
    // Também logar no Apps Script Logger para debug
    Logger.log('[LOG] ' + acao + ': ' + JSON.stringify(dados));
  } catch (e) {
    // Não quebrar a operação principal se o log falhar
    Logger.log('Erro ao registrar log: ' + e.message);
  }
}

function listarLogs(filtros, token) {
  if (protocoloAtivo('S7')) validarPermissao(token, 'admin');
  
  var queryFiltros = [];
  
  if (filtros.acao) {
    queryFiltros.push({ field: 'acao', op: 'EQUAL', value: filtros.acao });
  }
  
  if (filtros.dataInicio && filtros.dataFim) {
    // Firestore não suporta range diretamente, filtramos na memória
  }
  
  var logs = queryFiltros.length > 0 
    ? firestoreQuery(COL.LOGS, queryFiltros)
    : firestoreGetAll(COL.LOGS);
  
  // Ordenar por timestamp decrescente
  logs.sort(function(a, b) {
    return new Date(b.timestamp) - new Date(a.timestamp);
  });
  
  // Limitar resultados
  if (filtros.limit) {
    logs = logs.slice(0, parseInt(filtros.limit, 10));
  }
  
  return logs.map(function(l) {
    return {
      id: l.id,
      acao: l.acao,
      dados: l.dados,
      timestamp: l.timestamp,
      dataFormatada: formatarDataHora(l.timestamp)
    };
  });
}

function getEstatisticasLogs(token) {
  if (protocoloAtivo('S7')) validarPermissao(token, 'admin');
  
  var hoje = new Date();
  hoje.setHours(0, 0, 0, 0);
  
  var logs = firestoreGetAll(COL.LOGS);
  
  var stats = {
    total: logs.length,
    hoje: 0,
    ultimos7Dias: 0,
    porAcao: {}
  };
  
  var seteDiasAtras = new Date(hoje);
  seteDiasAtras.setDate(seteDiasAtras.getDate() - 7);
  
  logs.forEach(function(l) {
    var data = new Date(l.timestamp);
    
    if (data >= hoje) {
      stats.hoje++;
    }
    if (data >= seteDiasAtras) {
      stats.ultimos7Dias++;
    }
    
    if (!stats.porAcao[l.acao]) {
      stats.porAcao[l.acao] = 0;
    }
    stats.porAcao[l.acao]++;
  });
  
  return stats;
}

function limparLogsAntigos(dias, token) {
  if (protocoloAtivo('S7')) validarPermissao(token, 'admin');
  
  var dataLimite = new Date();
  dataLimite.setDate(dataLimite.getDate() - dias);
  
  var logs = firestoreGetAll(COL.LOGS);
  var removidos = 0;
  
  logs.forEach(function(l) {
    if (new Date(l.timestamp) < dataLimite) {
      firestoreDelete(COL.LOGS, l.id);
      removidos++;
    }
  });
  
  registrarLog('LOGS_LIMPOS', { dias: dias, removidos: removidos });
  
  return { sucesso: true, removidos: removidos };
}

