/**
 * ==========================================
 * APROVACAOSERVICE.GS - Fluxo de Aprovação
 * Sistema de Gestão de Férias Hospitalar v3
 * ==========================================
 */

// ─────────────────────────────────────────
// APROVAÇÃO PELA CHEFIA
// ─────────────────────────────────────────

function aprovarPedidoChefia(id, observacao, token) {
  if (protocoloAtivo('S7')) validarPermissao(token, 'chefia');
  if (protocoloAtivo('S4')) observacao = sanitizarInput(observacao);
  
  var sessao = getSessionUser(token);
  var pedido = firestoreGet(COL.FERIAS, id);
  
  if (!pedido) {
    throw new Error('Pedido não encontrado');
  }
  
  // Validar permissão
  if (sessao.setorId !== pedido.setorId) {
    throw new Error('Acesso negado');
  }
  
  // Validar status
  if (pedido.status !== STATUS_FERIAS.PENDENTE) {
    throw new Error('Pedido já processado');
  }
  
  // Protocolo T3 - Concorrência
  if (protocoloAtivo('T3')) adquirirLock('aprovacao_' + id);
  
  try {
    var atualizacao = {
      status: STATUS_FERIAS.APROVADO_CHEFIA,
      aprovadoChefia: true,
      aprovadoPorChefia: sessao.usuarioId,
      aprovadoEmChefia: new Date(),
      observacaoChefia: observacao || '',
      atualizadoEm: new Date()
    };
    
    firestoreUpdate(COL.FERIAS, id, atualizacao);
    
    registrarLog('CHEFIA_APROVOU', { 
      pedidoId: id, 
      funcionarioId: pedido.funcionarioId,
      chefiaId: sessao.usuarioId 
    });
    
    // Notificar admin
    notificarAdminNovoPedido(pedido);
    
    return { 
      sucesso: true, 
      mensagem: 'Pedido aprovado e encaminhado para administração' 
    };
    
  } catch (e) {
    if (MODO_DEV) console.error('Erro na aprovação:', e.message);
    return { sucesso: false, mensagem: e.message };
  } finally {
    if (protocoloAtivo('T3')) liberarLock('aprovacao_' + id);
  }
}

function recusarPedidoChefia(id, motivo, token) {
  if (protocoloAtivo('S7')) validarPermissao(token, 'chefia');
  if (protocoloAtivo('S4')) motivo = sanitizarInput(motivo);
  
  if (!motivo || motivo.trim().length < 5) {
    throw new Error('Informe um motivo válido (mínimo 5 caracteres)');
  }
  
  var sessao = getSessionUser(token);
  var pedido = firestoreGet(COL.FERIAS, id);
  
  if (!pedido) {
    throw new Error('Pedido não encontrado');
  }
  
  if (sessao.setorId !== pedido.setorId) {
    throw new Error('Acesso negado');
  }
  
  if (pedido.status !== STATUS_FERIAS.PENDENTE) {
    throw new Error('Pedido já processado');
  }
  
  firestoreUpdate(COL.FERIAS, id, {
    status: STATUS_FERIAS.RECUSADO,
    aprovadoChefia: false,
    recusadoPorChefia: sessao.usuarioId,
    recusadoEmChefia: new Date(),
    observacaoChefia: motivo,
    atualizadoEm: new Date()
  });
  
  registrarLog('CHEFIA_RECUSOU', { 
    pedidoId: id, 
    funcionarioId: pedido.funcionarioId 
  });
  
  // Notificar funcionário
  notificarFuncionarioRecusa(pedido, motivo);
  
  return { sucesso: true, mensagem: 'Pedido recusado' };
}

// ─────────────────────────────────────────
// APROVAÇÃO PELO ADMIN
// ─────────────────────────────────────────

function aprovarPedidoAdmin(id, observacao, token) {
  if (protocoloAtivo('S7')) validarPermissao(token, 'admin');
  if (protocoloAtivo('S4')) observacao = sanitizarInput(observacao);
  
  var sessao = getSessionUser(token);
  var pedido = firestoreGet(COL.FERIAS, id);
  
  if (!pedido) {
    throw new Error('Pedido não encontrado');
  }
  
  // Protocolo E2 - Verificar se foi aprovado pela chefia
  if (protocoloAtivo('E2') && !pedido.aprovadoChefia) {
    throw new Error('Pedido deve ser aprovado pela chefia primeiro');
  }
  
  if (pedido.status !== STATUS_FERIAS.APROVADO_CHEFIA && 
      pedido.status !== STATUS_FERIAS.PENDENTE) {
    throw new Error('Pedido já processado');
  }
  
  if (protocoloAtivo('T3')) adquirirLock('aprovacao_admin_' + id);
  
  try {
    firestoreUpdate(COL.FERIAS, id, {
      status: STATUS_FERIAS.APROVADO_ADMIN,
      aprovadoAdmin: true,
      aprovadoPorAdmin: sessao.usuarioId,
      aprovadoEmAdmin: new Date(),
      observacaoAdmin: observacao || '',
      atualizadoEm: new Date()
    });
    
    registrarLog('ADMIN_APROVOU', { 
      pedidoId: id, 
      funcionarioId: pedido.funcionarioId 
    });
    
    // Notificar funcionário
    notificarFuncionarioAprovacao(pedido);
    
    return { sucesso: true, mensagem: 'Pedido aprovado definitivamente' };
    
  } finally {
    if (protocoloAtivo('T3')) liberarLock('aprovacao_admin_' + id);
  }
}

function recusarPedidoAdmin(id, motivo, token) {
  if (protocoloAtivo('S7')) validarPermissao(token, 'admin');
  if (protocoloAtivo('S4')) motivo = sanitizarInput(motivo);
  
  if (!motivo || motivo.trim().length < 5) {
    throw new Error('Informe um motivo válido');
  }
  
  var sessao = getSessionUser(token);
  var pedido = firestoreGet(COL.FERIAS, id);
  
  if (!pedido) {
    throw new Error('Pedido não encontrado');
  }
  
  if (pedido.status === STATUS_FERIAS.APROVADO_ADMIN ||
      pedido.status === STATUS_FERIAS.RECUSADO) {
    throw new Error('Pedido já finalizado');
  }
  
  firestoreUpdate(COL.FERIAS, id, {
    status: STATUS_FERIAS.RECUSADO,
    aprovadoAdmin: false,
    recusadoPorAdmin: sessao.usuarioId,
    recusadoEmAdmin: new Date(),
    observacaoAdmin: motivo,
    atualizadoEm: new Date()
  });
  
  registrarLog('ADMIN_RECUSOU', { 
    pedidoId: id, 
    funcionarioId: pedido.funcionarioId 
  });
  
  notificarFuncionarioRecusa(pedido, motivo);
  
  return { sucesso: true, mensagem: 'Pedido recusado' };
}

// ─────────────────────────────────────────
// LISTAGENS PARA APROVAÇÃO
// ─────────────────────────────────────────

function listarPendentesChefia(token, ano) {
  if (protocoloAtivo('S7')) validarPermissao(token, 'chefia');
  
  var sessao = getSessionUser(token);
  
  var filtros = [
    { field: 'setorId', op: 'EQUAL', value: sessao.setorId },
    { field: 'status', op: 'EQUAL', value: STATUS_FERIAS.PENDENTE }
  ];
  
  if (ano) {
    filtros.push({ field: 'ano', op: 'EQUAL', value: parseInt(ano, 10) });
  }
  
  return firestoreQuery(COL.FERIAS, filtros, { field: 'criadoEm', direction: 'DESCENDING' });
}

function listarPendentesAdmin(token, ano, setorId) {
  if (protocoloAtivo('S7')) validarPermissao(token, 'admin');
  
  var filtros = [
    { field: 'status', op: 'EQUAL', value: STATUS_FERIAS.APROVADO_CHEFIA }
  ];
  
  if (ano) {
    filtros.push({ field: 'ano', op: 'EQUAL', value: parseInt(ano, 10) });
  }
  
  if (setorId) {
    filtros.push({ field: 'setorId', op: 'EQUAL', value: setorId });
  }
  
  return firestoreQuery(COL.FERIAS, filtros, { field: 'aprovadoEmChefia', direction: 'DESCENDING' });
}

function listarTodosPendentes(token, ano) {
  if (protocoloAtivo('S7')) validarPermissao(token, 'admin');
  
  var filtros = [
    { field: 'status', op: 'IN', value: [STATUS_FERIAS.PENDENTE, STATUS_FERIAS.APROVADO_CHEFIA] }
  ];
  
  if (ano) {
    filtros.push({ field: 'ano', op: 'EQUAL', value: parseInt(ano, 10) });
  }
  
  var pendentes = firestoreQuery(COL.FERIAS, filtros);
  
  return {
    pendentesChefia: pendentes.filter(function(p) {
      return p.status === STATUS_FERIAS.PENDENTE;
    }),
    pendentesAdmin: pendentes.filter(function(p) {
      return p.status === STATUS_FERIAS.APROVADO_CHEFIA;
    })
  };
}

// ─────────────────────────────────────────
// NOTIFICAÇÕES
// ─────────────────────────────────────────

function notificarAdminNovoPedido(pedido) {
  // Buscar todos admins
  var admins = firestoreQuery(COL.FUNCIONARIOS, [
    { field: 'perfil', op: 'EQUAL', value: 'admin' },
    { field: 'ativo', op: 'EQUAL', value: true }
  ]);
  
  var periodosTexto = pedido.periodos.map(function(p) {
    return formatarData(p.dataInicio) + ' a ' + formatarData(p.dataFim);
  }).join('\n');
  
  admins.forEach(function(admin) {
    try {
      MailApp.sendEmail({
        to: admin.email,
        subject: 'Pedido Aguardando Aprovação Final - ' + pedido.funcionarioNome,
        body: 'Novo pedido de férias aprovado pela chefia aguarda sua aprovação:\n\n' +
              'Funcionário: ' + pedido.funcionarioNome + '\n' +
              'Setor: ' + pedido.setor + '\n' +
              'Períodos:\n' + periodosTexto + '\n\n' +
              'Acesse o painel administrativo para aprovar.',
        name: 'Sistema de Férias'
      });
    } catch (e) {
      Logger.log('Erro ao notificar admin: ' + e.message);
    }
  });
}

function notificarFuncionarioAprovacao(pedido) {
  var funcionario = firestoreGet(COL.FUNCIONARIOS, pedido.funcionarioId);
  if (!funcionario) return;
  
  var periodosTexto = pedido.periodos.map(function(p) {
    return 'Período ' + p.numero + ': ' + formatarData(p.dataInicio) + ' a ' + formatarData(p.dataFim);
  }).join('\n');
  
  try {
    var template = EMAIL_TEMPLATES.FERIAS_APROVADA;
    var corpo = template.corpo
      .replace('{nome}', funcionario.nome)
      .replace('{periodo1}', pedido.periodos[0] ? 
        formatarData(pedido.periodos[0].dataInicio) + ' a ' + formatarData(pedido.periodos[0].dataFim) : '-')
      .replace('{periodo2}', pedido.periodos[1] ? 
        formatarData(pedido.periodos[1].dataInicio) + ' a ' + formatarData(pedido.periodos[1].dataFim) : '-')
      .replace('{periodo3}', pedido.periodos[2] ? 
        formatarData(pedido.periodos[2].dataInicio) + ' a ' + formatarData(pedido.periodos[2].dataFim) : '-');
    
    MailApp.sendEmail({
      to: funcionario.email,
      subject: template.assunto,
      body: corpo,
      name: 'Sistema de Férias'
    });
  } catch (e) {
    Logger.log('Erro ao notificar funcionário: ' + e.message);
  }
}

function notificarFuncionarioRecusa(pedido, motivo) {
  var funcionario = firestoreGet(COL.FUNCIONARIOS, pedido.funcionarioId);
  if (!funcionario) return;
  
  try {
    var template = EMAIL_TEMPLATES.FERIAS_RECUSADA;
    var corpo = template.corpo
      .replace('{nome}', funcionario.nome)
      .replace('{motivo}', motivo);
    
    MailApp.sendEmail({
      to: funcionario.email,
      subject: template.assunto,
      body: corpo,
      name: 'Sistema de Férias'
    });
  } catch (e) {
    Logger.log('Erro ao notificar recusa: ' + e.message);
  }
}

// ─────────────────────────────────────────
// ESTATÍSTICAS
// ─────────────────────────────────────────

function getEstatisticasAprovacao(ano, token) {
  if (protocoloAtivo('S7')) validarPermissao(token, 'chefia');
  
  var sessao = getSessionUser(token);
  var filtros = [{ field: 'ano', op: 'EQUAL', value: parseInt(ano, 10) }];
  
  if (sessao.perfil === 'chefia') {
    filtros.push({ field: 'setorId', op: 'EQUAL', value: sessao.setorId });
  }
  
  var ferias = firestoreQuery(COL.FERIAS, filtros);
  
  var stats = {
    total: ferias.length,
    pendentes: 0,
    aprovadosChefia: 0,
    aprovadosAdmin: 0,
    recusados: 0,
    porSetor: {}
  };
  
  ferias.forEach(function(f) {
    switch(f.status) {
      case STATUS_FERIAS.PENDENTE: stats.pendentes++; break;
      case STATUS_FERIAS.APROVADO_CHEFIA: stats.aprovadosChefia++; break;
      case STATUS_FERIAS.APROVADO_ADMIN: stats.aprovadosAdmin++; break;
      case STATUS_FERIAS.RECUSADO: stats.recusados++; break;
    }
    
    if (!stats.porSetor[f.setor]) {
      stats.porSetor[f.setor] = { total: 0, aprovados: 0 };
    }
    stats.porSetor[f.setor].total++;
    if (f.status === STATUS_FERIAS.APROVADO_ADMIN) {
      stats.porSetor[f.setor].aprovados++;
    }
  });
  
  return stats;
}

