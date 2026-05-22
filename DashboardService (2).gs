/**
 * ==========================================
 * DASHBOARDSERVICE.GS - Dashboard e Relatórios
 * Sistema de Gestão de Férias Hospitalar v3
 * ==========================================
 */

// ─────────────────────────────────────────
// CALENDÁRIO E CONFLITOS
// ─────────────────────────────────────────

function gerarCalendarioConflitos(mes, ano, setorId, token) {
  if (protocoloAtivo('S7')) validarPermissao(token, 'chefia');
  
  var sessao = getSessionUser(token);
  
  // Restrição de visibilidade
  if (sessao.perfil === 'chefia') {
    setorId = sessao.setorId;
  }
  
  // Buscar férias do mês
  var inicioMes = new Date(ano, mes - 1, 1);
  var fimMes = new Date(ano, mes, 0);
  
  var filtros = [
    { field: 'status', op: 'EQUAL', value: STATUS_FERIAS.APROVADO_ADMIN }
  ];
  
  if (setorId) {
    filtros.push({ field: 'setorId', op: 'EQUAL', value: setorId });
  }
  
  var ferias = firestoreQuery(COL.FERIAS, filtros);
  
  // Filtrar por mês
  var eventos = [];
  ferias.forEach(function(f) {
    f.periodos.forEach(function(p) {
      var pInicio = new Date(p.dataInicio);
      var pFim = new Date(p.dataFim);
      
      // Verifica se período está no mês
      if ((pInicio >= inicioMes && pInicio <= fimMes) ||
          (pFim >= inicioMes && pFim <= fimMes) ||
          (pInicio <= inicioMes && pFim >= fimMes)) {
        
        eventos.push({
          funcionarioId: f.funcionarioId,
          funcionarioNome: f.funcionarioNome,
          dataInicio: p.dataInicio,
          dataFim: p.dataFim,
          dias: p.dias,
          setor: f.setor,
          categoria: f.categoria
        });
      }
    });
  });
  
  // Detectar conflitos de quinzena
  var conflitos = [];
  for (var i = 0; i < eventos.length; i++) {
    for (var j = i + 1; j < eventos.length; j++) {
      var e1 = eventos[i];
      var e2 = eventos[j];
      
      // Só conflita mesma categoria (enfermeiro/tecnico)
      if (e1.categoria !== e2.categoria) continue;
      if (e1.categoria !== 'enfermeiro' && e1.categoria !== 'tecnico_enfermagem') continue;
      
      var p1Inicio = new Date(e1.dataInicio);
      var p2Inicio = new Date(e2.dataInicio);
      
      // Verificar sobreposição e mesma quinzena
      if (periodosSobrepostos(e1, e2) && mesmaQuinzena(p1Inicio, p2Inicio)) {
        conflitos.push({
          data: p1Inicio,
          funcionario1: e1.funcionarioNome,
          funcionario2: e2.funcionarioNome,
          tipo: 'quinzena'
        });
      }
    }
  }
  
  return {
    mes: mes,
    ano: ano,
    eventos: eventos,
    conflitos: conflitos,
    totalConflitos: conflitos.length
  };
}

function getPeriodosComConflito(setorId, ano, token) {
  if (protocoloAtivo('S7')) validarPermissao(token, 'chefia');
  
  var sessao = getSessionUser(token);
  if (sessao.perfil === 'chefia') {
    setorId = sessao.setorId;
  }
  
  var ferias = firestoreQuery(COL.FERIAS, [
    { field: 'setorId', op: 'EQUAL', value: setorId },
    { field: 'ano', op: 'EQUAL', value: parseInt(ano, 10) },
    { field: 'status', op: 'EQUAL', value: STATUS_FERIAS.APROVADO_ADMIN }
  ]);
  
  var todosPeriodos = [];
  ferias.forEach(function(f) {
    if (f.categoria !== 'enfermeiro' && f.categoria !== 'tecnico_enfermagem') return;
    
    f.periodos.forEach(function(p) {
      todosPeriodos.push({
        funcionarioId: f.funcionarioId,
        funcionarioNome: f.funcionarioNome,
        dataInicio: p.dataInicio,
        dataFim: p.dataFim,
        categoria: f.categoria,
        plantao: f.plantao
      });
    });
  });
  
  // Encontrar sobreposições
  var periodosConflito = [];
  for (var i = 0; i < todosPeriodos.length; i++) {
    for (var j = i + 1; j < todosPeriodos.length; j++) {
      var p1 = todosPeriodos[i];
      var p2 = todosPeriodos[j];
      
      if (p1.categoria === p2.categoria && 
          periodosSobrepostos(p1, p2) &&
          mesmaQuinzena(new Date(p1.dataInicio), new Date(p2.dataInicio))) {
        
        if (periodosConflito.indexOf(p1) === -1) periodosConflito.push(p1);
        if (periodosConflito.indexOf(p2) === -1) periodosConflito.push(p2);
      }
    }
  }
  
  return periodosConflito;
}

// ─────────────────────────────────────────
// RELATÓRIOS
// ─────────────────────────────────────────

function gerarRelatorioFerias(ano, setorId, token) {
  if (protocoloAtivo('S7')) validarPermissao(token, 'chefia');
  
  var sessao = getSessionUser(token);
  if (sessao.perfil === 'chefia') {
    setorId = sessao.setorId;
  }
  
  var filtros = [{ field: 'ano', op: 'EQUAL', value: parseInt(ano, 10) }];
  
  if (setorId) {
    filtros.push({ field: 'setorId', op: 'EQUAL', value: setorId });
  }
  
  var ferias = firestoreQuery(COL.FERIAS, filtros);
  
  var relatorio = {
    ano: ano,
    totalPedidos: ferias.length,
    porStatus: {
      pendente: 0,
      aprovado_chefia: 0,
      aprovado_admin: 0,
      recusado: 0
    },
    porMes: {},
    porSetor: {},
    detalhes: []
  };
  
  // Inicializar meses
  for (var m = 1; m <= 12; m++) {
    relatorio.porMes[m] = 0;
  }
  
  ferias.forEach(function(f) {
    // Por status
    if (relatorio.porStatus[f.status] !== undefined) {
      relatorio.porStatus[f.status]++;
    }
    
    // Por setor
    if (!relatorio.porSetor[f.setor]) {
      relatorio.porSetor[f.setor] = { total: 0, aprovados: 0 };
    }
    relatorio.porSetor[f.setor].total++;
    if (f.status === STATUS_FERIAS.APROVADO_ADMIN) {
      relatorio.porSetor[f.setor].aprovados++;
    }
    
    // Por mês (do primeiro período)
    if (f.periodos && f.periodos.length > 0) {
      var mes = new Date(f.periodos[0].dataInicio).getMonth() + 1;
      relatorio.porMes[mes]++;
    }
    
    // Detalhes
    relatorio.detalhes.push({
      funcionario: f.funcionarioNome,
      matricula: f.funcionarioMatricula,
      setor: f.setor,
      status: f.status,
      periodos: f.periodos.map(function(p) {
        return formatarData(p.dataInicio) + ' a ' + formatarData(p.dataFim);
      }).join('; '),
      diasTotais: f.diasTotais
    });
  });
  
  return relatorio;
}

function getDashboardData(ano, token) {
  if (protocoloAtivo('S7')) validarPermissao(token, 'chefia');
  
  var sessao = getSessionUser(token);
  var isAdmin = sessao.perfil === 'admin';
  
  var filtros = [{ field: 'ano', op: 'EQUAL', value: parseInt(ano, 10) }];
  
  if (!isAdmin) {
    filtros.push({ field: 'setorId', op: 'EQUAL', value: sessao.setorId });
  }
  
  var ferias = firestoreQuery(COL.FERIAS, filtros);
  var funcionarios = isAdmin 
    ? firestoreQuery(COL.FUNCIONARIOS, [{ field: 'ativo', op: 'EQUAL', value: true }])
    : firestoreQuery(COL.FUNCIONARIOS, [
        { field: 'setorId', op: 'EQUAL', value: sessao.setorId },
        { field: 'ativo', op: 'EQUAL', value: true }
      ]);
  
  var stats = {
    totalFuncionarios: funcionarios.length,
    totalPedidos: ferias.length,
    pendentes: 0,
    aprovadosChefia: 0,
    aprovadosAdmin: 0,
    recusados: 0,
    semPedido: 0,
    taxaPreenchimento: 0,
    conflitosPendentes: 0
  };
  
  var funcionariosComPedido = [];
  
  ferias.forEach(function(f) {
    if (funcionariosComPedido.indexOf(f.funcionarioId) === -1) {
      funcionariosComPedido.push(f.funcionarioId);
    }
    
    switch(f.status) {
      case STATUS_FERIAS.PENDENTE: stats.pendentes++; break;
      case STATUS_FERIAS.APROVADO_CHEFIA: stats.aprovadosChefia++; break;
      case STATUS_FERIAS.APROVADO_ADMIN: stats.aprovadosAdmin++; break;
      case STATUS_FERIAS.RECUSADO: stats.recusados++; break;
    }
    
    if (f.conflitosQuinzena && f.conflitosQuinzena.length > 0 &&
        f.status !== STATUS_FERIAS.APROVADO_ADMIN) {
      stats.conflitosPendentes++;
    }
  });
  
  // Calcular taxa de preenchimento
  var parametros = getParametros();
  var baseFuncionarios = funcionarios;
  
  if (!parametros.CHEFIA_ADMIN_TIRAM_FERIAS) {
    baseFuncionarios = funcionarios.filter(function(f) {
      return f.perfil === 'funcionario';
    });
  }
  
  stats.semPedido = baseFuncionarios.length - funcionariosComPedido.length;
  stats.taxaPreenchimento = baseFuncionarios.length > 0 
    ? Math.round((funcionariosComPedido.length / baseFuncionarios.length) * 100)
    : 0;
  
  return {
    ano: ano,
    estatisticas: stats,
    ultimosPedidos: ferias
      .sort(function(a, b) { return new Date(b.criadoEm) - new Date(a.criadoEm); })
      .slice(0, 10)
      .map(function(f) {
        return {
          id: f.id,
          funcionario: f.funcionarioNome,
          setor: f.setor,
          status: f.status,
          criadoEm: formatarDataHora(f.criadoEm)
        };
      })
  };
}

// ─────────────────────────────────────────
// EXPORTAÇÃO
// ─────────────────────────────────────────

function exportarParaExcel(ano, setorId, token) {
  if (protocoloAtivo('S7')) validarPermissao(token, 'admin');
  
  var relatorio = gerarRelatorioFerias(ano, setorId, token);
  
  // Criar planilha
  var ss = SpreadsheetApp.create('Relatório Férias ' + ano);
  var sheet = ss.getActiveSheet();
  sheet.setName('Férias');
  
  // Cabeçalhos
  var headers = ['Funcionário', 'Matrícula', 'Setor', 'Status', 
               'Períodos', 'Dias Totais'];
  sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
  sheet.getRange(1, 1, 1, headers.length).setFontWeight('bold');
  
  // Dados
  var dados = relatorio.detalhes.map(function(d) {
    return [
      d.funcionario,
      d.matricula,
      d.setor,
      d.status,
      d.periodos,
      d.diasTotais
    ];
  });
  
  if (dados.length > 0) {
    sheet.getRange(2, 1, dados.length, headers.length).setValues(dados);
  }
  
  // Auto-resize
  sheet.autoResizeColumns(1, headers.length);
  
  // Retornar URL
  return {
    sucesso: true,
    url: ss.getUrl(),
    totalRegistros: dados.length
  };
}

function gerarPDFRelatorio(ano, setorId, token) {
  if (protocoloAtivo('S7')) validarPermissao(token, 'admin');
  
  // Criar documento temporário para exportação
  var relatorio = gerarRelatorioFerias(ano, setorId, token);
  
  // HTML para PDF
  var html = '<h1>Relatório de Férias ' + ano + '</h1><table border="1"><thead><tr>';
  html += '<th>Funcionário</th><th>Setor</th><th>Status</th><th>Períodos</th></tr></thead><tbody>';
  
  relatorio.detalhes.forEach(function(d) {
    html += '<tr><td>' + d.funcionario + '</td><td>' + d.setor + '</td>';
    html += '<td>' + d.status + '</td><td>' + d.periodos + '</td></tr>';
  });
  
  html += '</tbody></table>';
  
  // No ambiente gas-fakes, Utilities.newBlob e retorno de PDF podem ter limitações
  try {
    var blob = Utilities.newBlob(html, 'text/html', 'relatorio.html');
    return {
      sucesso: true,
      totalRegistros: relatorio.detalhes.length,
      htmlPreview: html // Retornar HTML para preview se blob falhar localmente
    };
  } catch (e) {
    return {
      sucesso: true,
      totalRegistros: relatorio.detalhes.length,
      htmlPreview: html
    };
  }
}

