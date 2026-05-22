/**
 * ==========================================
 * FERIASSERVICE.GS - Gestão de Férias
 * Sistema de Gestão de Férias Hospitalar v3
 * ==========================================
 */

// ─────────────────────────────────────────
// ENVIO DE SOLICITAÇÃO
// ─────────────────────────────────────────

function enviarRespostasFerias(dados, token) {
  // Protocolos de segurança
  if (protocoloAtivo('S4')) dados = sanitizarInput(dados);
  if (protocoloAtivo('S7')) validarPermissao(token, 'funcionario');
  
  var sessao = getSessionUser(token);
  var funcionarioId = dados.funcionarioId || sessao.usuarioId;
  
  // Verificar permissão
  if (sessao.perfil === 'funcionario' && funcionarioId !== sessao.usuarioId) {
    throw new Error('Acesso negado');
  }
  
  var funcionario = firestoreGet(COL.FUNCIONARIOS, funcionarioId);
  if (!funcionario) {
    throw new Error('Funcionário não encontrado');
  }
  
  // Protocolos de integridade
  if (protocoloAtivo('E2')) verificarPedidoExistente(funcionarioId, dados.ano);
  if (protocoloAtivo('E3')) validarPeriodos(dados.periodos);
  if (protocoloAtivo('E4')) validarAntecedencia(dados.periodos);
  if (protocoloAtivo('E5')) validarDiasTotais(dados.periodos);
  if (protocoloAtivo('E7')) validarAnoBase(dados.ano);
  
  // Protocolos de contingência/escala
  if (protocoloAtivo('L2')) {
    var conflitosQuinzena = validarQuinzena(funcionario, dados.periodos);
    if (conflitosQuinzena.length > 0) {
      // Se bloqueio estiver ativo, impedir
      var parametros = getParametros();
      if (parametros.BLOQUEAR_QUINZENA_CALENDARIO) {
        throw new Error('Conflito de quinzena detectado: ' + conflitosQuinzena.join(', '));
      }
    }
  }
  
  // Protocolo de filas
  if (protocoloAtivo('T1')) adquirirLock('ferias_' + funcionarioId);
  
  try {
    // Verificar se já existe pedido (substituição)
    var pedidoExistente = buscarPedidoFuncionarioAno(funcionarioId, dados.ano);
    
    var pedido = {
      funcionarioId: funcionarioId,
      funcionarioNome: funcionario.nome,
      funcionarioMatricula: funcionario.matricula,
      setorId: funcionario.setorId,
      setor: funcionario.setor,
      categoria: funcionario.categoria,
      plantao: funcionario.plantao,
      ano: dados.ano,
      periodos: dados.periodos.map(function(p, idx) {
        return {
          numero: idx + 1,
          dataInicio: p.dataInicio,
          dataFim: p.dataFim,
          dias: calcularDiasUteis(p.dataInicio, p.dataFim),
          observacao: p.observacao || ''
        };
      }),
      diasTotais: dados.periodos.reduce(function(total, p) {
        return total + calcularDiasUteis(p.dataInicio, p.dataFim);
      }, 0),
      status: STATUS_FERIAS.PENDENTE,
      aprovadoChefia: false,
      aprovadoAdmin: false,
      isMock: dados.isMock || false, // Adicionado para suporte a usuários mock
      conflitosQuinzena: conflitosQuinzena || [],
      observacaoChefia: '',
      observacaoAdmin: '',
      criadoEm: new Date(),
      atualizadoEm: new Date()
    };
    
    var resultado;
    if (pedidoExistente) {
      // Só permite substituir se não estiver aprovado
      if (protocoloAtivo('E2') && 
          (pedidoExistente.aprovadoChefia || pedidoExistente.aprovadoAdmin)) {
        throw new Error('Não é possível alterar pedido já aprovado');
      }
      
      resultado = firestoreUpdate(COL.FERIAS, pedidoExistente.id, pedido);
      resultado = { id: pedidoExistente.id };
      
      registrarLog('FERIAS_ATUALIZADA', { 
        pedidoId: pedidoExistente.id,
        funcionarioId: funcionarioId 
      });
    } else {
      resultado = firestoreCreate(COL.FERIAS, pedido);
      
      registrarLog('FERIAS_CRIADA', { 
        pedidoId: resultado.id,
        funcionarioId: funcionarioId 
      });
    }
    
    // Notificar chefia
    if (protocoloAtivo('S6')) {
      notificarChefiaNovoPedido(funcionario);
    }
    
    return {
      sucesso: true,
      mensagem: pedidoExistente ? 'Solicitação atualizada' : 'Solicitação enviada',
      pedidoId: resultado.id,
      conflitos: conflitosQuinzena
    };
    
  } finally {
    if (protocoloAtivo('T1')) liberarLock('ferias_' + funcionarioId);
  }
}

// ─────────────────────────────────────────
// CONSULTAS
// ─────────────────────────────────────────

function buscarPedidoFuncionarioAno(funcionarioId, ano) {
  var pedidos = firestoreQuery(COL.FERIAS, [
    { field: 'funcionarioId', op: 'EQUAL', value: funcionarioId },
    { field: 'ano', op: 'EQUAL', value: ano }
  ]);
  
  return pedidos.length > 0 ? pedidos[0] : null;
}

function listarFeriasFuncionario(funcionarioId, token) {
  var sessao = getSessionUser(token);
  
  // Verificar permissão
  if (sessao.perfil === 'funcionario' && sessao.usuarioId !== funcionarioId) {
    throw new Error('Acesso negado');
  }
  
  if (sessao.perfil === 'chefia') {
    var func = firestoreGet(COL.FUNCIONARIOS, funcionarioId);
    if (!func || func.setorId !== sessao.setorId) {
      throw new Error('Acesso negado');
    }
  }
  
  return firestoreQuery(COL.FERIAS, [
    { field: 'funcionarioId', op: 'EQUAL', value: funcionarioId }
  ], { field: 'ano', direction: 'DESCENDING' });
}

function listarFeriasPorSetor(setorId, ano, token) {
  if (protocoloAtivo('S7')) validarPermissao(token, 'chefia');
  
  var sessao = getSessionUser(token);
  
  // Chefia só vê seu setor
  if (sessao.perfil === 'chefia' && sessao.setorId !== setorId) {
    throw new Error('Acesso negado');
  }
  
  var filtros = [{ field: 'setorId', op: 'EQUAL', value: setorId }];
  
  if (ano) {
    filtros.push({ field: 'ano', op: 'EQUAL', value: parseInt(ano, 10) });
  }
  
  return firestoreQuery(COL.FERIAS, filtros, { field: 'criadoEm', direction: 'DESCENDING' });
}

function listarTodasFerias(filtros, token) {
  if (protocoloAtivo('S7')) validarPermissao(token, 'admin');
  
  var queryFiltros = [];
  
  if (filtros.ano) {
    queryFiltros.push({ field: 'ano', op: 'EQUAL', value: parseInt(filtros.ano, 10) });
  }
  
  if (filtros.status) {
    queryFiltros.push({ field: 'status', op: 'EQUAL', value: filtros.status });
  }
  
  if (filtros.setorId) {
    queryFiltros.push({ field: 'setorId', op: 'EQUAL', value: filtros.setorId });
  }
  
  var ferias = queryFiltros.length > 0 
    ? firestoreQuery(COL.FERIAS, queryFiltros)
    : firestoreGetAll(COL.FERIAS);
  
  return ferias.sort(function(a, b) {
    return new Date(b.criadoEm) - new Date(a.criadoEm);
  });
}

function getFerias(id, token) {
  var sessao = getSessionUser(token);
  
  var ferias = firestoreGet(COL.FERIAS, id);
  if (!ferias) {
    throw new Error('Pedido de férias não encontrado');
  }
  
  // Verificar permissão
  if (sessao.perfil === 'funcionario' && ferias.funcionarioId !== sessao.usuarioId) {
    throw new Error('Acesso negado');
  }
  
  if (sessao.perfil === 'chefia' && ferias.setorId !== sessao.setorId) {
    throw new Error('Acesso negado');
  }
  
  return ferias;
}

// ─────────────────────────────────────────
// CANCELAMENTO
// ─────────────────────────────────────────

function cancelarFerias(id, motivo, token) {
  var sessao = getSessionUser(token);
  
  var ferias = firestoreGet(COL.FERIAS, id);
  if (!ferias) {
    throw new Error('Pedido não encontrado');
  }
  
  // Funcionário só cancela próprio e pendente
  if (sessao.perfil === 'funcionario') {
    if (ferias.funcionarioId !== sessao.usuarioId) {
      throw new Error('Acesso negado');
    }
    if (ferias.status !== STATUS_FERIAS.PENDENTE) {
      throw new Error('Só é possível cancelar pedidos pendentes');
    }
  }
  
  firestoreUpdate(COL.FERIAS, id, {
    status: STATUS_FERIAS.CANCELADO,
    canceladoPor: sessao.usuarioId,
    canceladoEm: new Date(),
    motivoCancelamento: motivo || '',
    atualizadoEm: new Date()
  });
  
  registrarLog('FERIAS_CANCELADA', { 
    pedidoId: id, 
    funcionarioId: ferias.funcionarioId 
  });
  
  return { sucesso: true, mensagem: 'Pedido cancelado' };
}

// ─────────────────────────────────────────
// VALIDAÇÕES DE REGRAS
// ─────────────────────────────────────────

function verificarPedidoExistente(funcionarioId, ano) {
  var existente = buscarPedidoFuncionarioAno(funcionarioId, ano);
  if (existente && existente.aprovadoAdmin) {
    throw new Error('Já existe pedido aprovado para este ano');
  }
}

function validarPeriodos(periodos) {
  if (!Array.isArray(periodos) || periodos.length === 0) {
    throw new Error('Informe pelo menos um período de férias');
  }
  
  if (periodos.length > 3) {
    throw new Error('Máximo de 3 períodos permitidos');
  }
  
  periodos.forEach(function(p, idx) {
    if (!p.dataInicio || !p.dataFim) {
      throw new Error('Período ' + (idx + 1) + ': datas obrigatórias');
    }
    
    var inicio = new Date(p.dataInicio);
    var fim = new Date(p.dataFim);
    
    if (fim <= inicio) {
      throw new Error('Período ' + (idx + 1) + ': data fim deve ser posterior à data início');
    }
  });
  
  // Verificar sobreposição entre períodos
  for (var i = 0; i < periodos.length; i++) {
    for (var j = i + 1; j < periodos.length; j++) {
      if (periodosSobrepostos(periodos[i], periodos[j])) {
        throw new Error('Períodos não podem se sobrepor');
      }
    }
  }
}

function validarAntecedencia(periodos) {
  var hoje = new Date();
  hoje.setHours(0, 0, 0, 0);
  
  periodos.forEach(function(p, idx) {
    var inicio = new Date(p.dataInicio);
    var diasAntecedencia = Math.ceil((inicio - hoje) / (1000 * 60 * 60 * 24));
    
    if (diasAntecedencia < CONFIG.MIN_DIAS_ANTECEDENCIA) {
      throw new Error('Período ' + (idx + 1) + ': mínimo de ' + CONFIG.MIN_DIAS_ANTECEDENCIA + ' dias de antecedência');
    }
  });
}

function validarDiasTotais(periodos) {
  var totalDias = periodos.reduce(function(soma, p) {
    return soma + calcularDiasUteis(p.dataInicio, p.dataFim);
  }, 0);
  
  if (totalDias > CONFIG.MAX_DIAS_FERIAS) {
    throw new Error('Total de dias excede o limite de ' + CONFIG.MAX_DIAS_FERIAS + ' dias');
  }
}

function validarAnoBase(ano) {
  var anoAtual = new Date().getFullYear();
  if (ano < anoAtual || ano > anoAtual + 1) {
    throw new Error('Ano inválido. Permitido: ' + anoAtual + ' ou ' + (anoAtual + 1));
  }
}

// ─────────────────────────────────────────
// REGRAS DE QUINZENA
// ─────────────────────────────────────────

function validarQuinzena(funcionario, periodos) {
  var parametros = getParametros();
  var conflitos = [];
  
  // Se regras não se aplicam a todos setores e setor não é crítico
  if (!parametros.REGRAS_QUINZENA_TODOS_SETORES) {
    var setor = firestoreGet(COL.SETORES, funcionario.setorId);
    if (!setor || !setor.critico) {
      return conflitos;
    }
  }
  
  // Só aplica para enfermeiros e técnicos
  if (funcionario.categoria !== 'enfermeiro' && 
      funcionario.categoria !== 'tecnico_enfermagem') {
    return conflitos;
  }
  
  // Buscar outros funcionários do mesmo setor com férias aprovadas
  var feriasSetor = firestoreQuery(COL.FERIAS, [
    { field: 'setorId', op: 'EQUAL', value: funcionario.setorId },
    { field: 'status', op: 'EQUAL', value: STATUS_FERIAS.APROVADO_ADMIN }
  ]);
  
  periodos.forEach(function(periodo, idx) {
    var inicio = new Date(periodo.dataInicio);
    var fim = new Date(periodo.dataFim);
    
    feriasSetor.forEach(function(f) {
      if (f.funcionarioId === funcionario.id) return;
      
      f.periodos.forEach(function(fp) {
        var fpInicio = new Date(fp.dataInicio);
        var fpFim = new Date(fp.dataFim);
        
        if (periodosSobrepostos(
          { dataInicio: inicio, dataFim: fim },
          { dataInicio: fpInicio, dataFim: fpFim }
        )) {
          // Verificar se são da mesma quinzena
          if (mesmaQuinzena(inicio, fpInicio)) {
            conflitos.push('Período ' + (idx + 1) + ': conflito de quinzena com ' + f.funcionarioNome
            );
          }
        }
      });
    });
  });
  
  return conflitos;
}

function mesmaQuinzena(data1, data2) {
  // Mesmo mês e mesma quinzena (1-15 ou 16-fim)
  if (data1.getMonth() !== data2.getMonth()) return false;
  if (data1.getFullYear() !== data2.getFullYear()) return false;
  
  var quinzena1 = data1.getDate() <= 15 ? 1 : 2;
  var quinzena2 = data2.getDate() <= 15 ? 1 : 2;
  
  return quinzena1 === quinzena2;
}

// ─────────────────────────────────────────
// UTILITÁRIOS
// ─────────────────────────────────────────

function periodosSobrepostos(p1, p2) {
  var inicio1 = new Date(p1.dataInicio);
  var fim1 = new Date(p1.dataFim);
  var inicio2 = new Date(p2.dataInicio);
  var fim2 = new Date(p2.dataFim);
  
  return inicio1 <= fim2 && inicio2 <= fim1;
}

function calcularDiasUteis(dataInicio, dataFim) {
  var inicio = new Date(dataInicio);
  var fim = new Date(dataFim);
  var dias = 0;
  
  while (inicio <= fim) {
    var diaSemana = inicio.getDay();
    if (diaSemana !== 0 && diaSemana !== 6) {
      dias++;
    }
    inicio.setDate(inicio.getDate() + 1);
  }
  
  return dias;
}

function notificarChefiaNovoPedido(funcionario) {
  // Buscar chefes do setor
  var chefes = firestoreQuery(COL.FUNCIONARIOS, [
    { field: 'setorId', op: 'EQUAL', value: funcionario.setorId },
    { field: 'perfil', op: 'EQUAL', value: 'chefia' },
    { field: 'ativo', op: 'EQUAL', value: true }
  ]);
  
  chefes.forEach(function(chefe) {
    var template = EMAIL_TEMPLATES.PEDIDO_NOVO;
    var corpo = template.corpo
      .replace('{funcionario}', funcionario.nome)
      .replace('{setor}', funcionario.setor);
    
    try {
      MailApp.sendEmail({
        to: chefe.email,
        subject: template.assunto,
        body: corpo,
        name: 'Sistema de Férias'
      });
    } catch (e) {
      Logger.log('Erro ao notificar chefia: ' + e.message);
    }
  });
}

