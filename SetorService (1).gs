/**
 * ==========================================
 * SETORSERVICE.GS - Gestão de Setores
 * Sistema de Gestão de Férias Hospitalar v3
 * ==========================================
 */

// ─────────────────────────────────────────
// CRUD SETORES
// ─────────────────────────────────────────

function criarSetor(dados, token) {
  if (protocoloAtivo('S7')) validarPermissao(token, 'admin');
  if (protocoloAtivo('S4')) dados = sanitizarInput(dados);
  
  if (!dados.nome) {
    throw new Error('Nome do setor é obrigatório');
  }
  
  // Verificar nome duplicado
  var existente = firestoreQuery(COL.SETORES, [
    { field: 'nome', op: 'EQUAL', value: dados.nome.trim() }
  ]);
  
  if (existente.length > 0) {
    throw new Error('Setor com este nome já existe');
  }
  
  var setor = {
    nome: dados.nome.trim(),
    descricao: dados.descricao || '',
    critico: dados.critico || false, // Para regras de quinzena
    ativo: true,
    criadoEm: new Date(),
    criadoPor: getSessionUser(token).usuarioId
  };
  
  var resultado = firestoreCreate(COL.SETORES, setor);
  
  registrarLog('SETOR_CRIADO', { setorId: resultado.id, nome: setor.nome });
  
  return {
    sucesso: true,
    mensagem: 'Setor criado com sucesso',
    setor: { id: resultado.id, ...setor }
  };
}

function editarSetor(id, dados, token) {
  if (protocoloAtivo('S7')) validarPermissao(token, 'admin');
  if (protocoloAtivo('S4')) dados = sanitizarInput(dados);
  
  var setor = firestoreGet(COL.SETORES, id);
  if (!setor) {
    throw new Error('Setor não encontrado');
  }
  
  var atualizacao = {
    atualizadoEm: new Date(),
    atualizadoPor: getSessionUser(token).usuarioId
  };
  
  if (dados.nome !== undefined) atualizacao.nome = dados.nome.trim();
  if (dados.descricao !== undefined) atualizacao.descricao = dados.descricao;
  if (dados.critico !== undefined) atualizacao.critico = dados.critico;
  if (dados.ativo !== undefined) atualizacao.ativo = dados.ativo;
  
  firestoreUpdate(COL.SETORES, id, atualizacao);
  
  registrarLog('SETOR_EDITADO', { setorId: id, campos: Object.keys(atualizacao) });
  
  return { sucesso: true, mensagem: 'Setor atualizado' };
}

function inativarSetor(id, token) {
  if (protocoloAtivo('S7')) validarPermissao(token, 'admin');
  
  var setor = firestoreGet(COL.SETORES, id);
  if (!setor) {
    throw new Error('Setor não encontrado');
  }
  
  // Verificar se há funcionários ativos no setor
  var funcionarios = firestoreQuery(COL.FUNCIONARIOS, [
    { field: 'setorId', op: 'EQUAL', value: id },
    { field: 'ativo', op: 'EQUAL', value: true }
  ]);
  
  if (funcionarios.length > 0) {
    throw new Error('Não é possível inativar setor com funcionários ativos');
  }
  
  firestoreUpdate(COL.SETORES, id, {
    ativo: false,
    inativadoEm: new Date(),
    inativadoPor: getSessionUser(token).usuarioId
  });
  
  registrarLog('SETOR_INATIVADO', { setorId: id });
  
  return { sucesso: true, mensagem: 'Setor inativado' };
}

function listarSetores(token, apenasAtivos) {
  if (protocoloAtivo('S7')) {
    var sessao = getSessionUser(token);
    if (!sessao) throw new Error('Sessão inválida');
  }
  
  var setores = firestoreGetAll(COL.SETORES);
  
  if (apenasAtivos !== false) {
    setores = setores.filter(function(s) { return s.ativo !== false; });
  }
  
  // Ordenar por nome
  setores.sort(function(a, b) {
    return (a.nome || '').localeCompare(b.nome || '');
  });
  
  return setores.map(function(s) {
    return {
      id: s.id,
      nome: s.nome,
      descricao: s.descricao,
      critico: s.critico,
      ativo: s.ativo !== false
    };
  });
}

function getSetor(id, token) {
  var setor = firestoreGet(COL.SETORES, id);
  if (!setor) {
    throw new Error('Setor não encontrado');
  }
  return setor;
}

function getSetoresComEstatisticas(ano, token) {
  if (protocoloAtivo('S7')) validarPermissao(token, 'admin');
  
  var setores = listarSetores(token, true);
  
  return setores.map(function(s) {
    // Contar funcionários
    var funcionarios = firestoreQuery(COL.FUNCIONARIOS, [
      { field: 'setorId', op: 'EQUAL', value: s.id },
      { field: 'ativo', op: 'EQUAL', value: true }
    ]);
    
    // Contar férias do ano
    var ferias = firestoreQuery(COL.FERIAS, [
      { field: 'setorId', op: 'EQUAL', value: s.id },
      { field: 'ano', op: 'EQUAL', value: parseInt(ano, 10) }
    ]);
    
    return {
      ...s,
      totalFuncionarios: funcionarios.length,
      totalFerias: ferias.length,
      feriasAprovadas: ferias.filter(function(f) {
        return f.status === STATUS_FERIAS.APROVADO_ADMIN;
      }).length
    };
  });
}

