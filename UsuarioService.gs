/**
 * ==========================================
 * USUARIOSERVICE.GS - Gestão de Usuários
 * Sistema de Gestão de Férias Hospitalar v3
 * ==========================================
 */

// ─────────────────────────────────────────
// CRUD FUNCIONÁRIOS
// ─────────────────────────────────────────

function criarUsuario(dados, token) {
  if (protocoloAtivo('S7')) validarPermissao(token, 'admin');
  if (protocoloAtivo('S4')) dados = sanitizarInput(dados);
  
  // Validações
  if (!dados.nome || !dados.email || !dados.matricula) {
    throw new Error('Nome, email e matrícula são obrigatórios');
  }
  
  if (protocoloAtivo('E1')) validarEmailUnico(dados.email);
  if (protocoloAtivo('E1')) validarMatriculaUnica(dados.matricula);
  
  var usuario = {
    nome: dados.nome,
    email: dados.email.toLowerCase().trim(),
    matricula: dados.matricula.toUpperCase().trim(),
    cpf: dados.cpf ? formatarCPF(dados.cpf) : null,
    telefone: dados.telefone ? formatarTelefone(dados.telefone) : null,
    perfil: dados.perfil || 'funcionario',
    categoria: dados.categoria || 'administrativo',
    setorId: dados.setorId || null,
    setor: dados.setor || null,
    plantao: dados.plantao || PLANTOES.DIURNO,
    dataAdmissao: dados.dataAdmissao ? new Date(dados.dataAdmissao) : null,
    ativo: true,
    criadoEm: new Date(),
    criadoPor: getSessionUser(token).usuarioId
  };
  
  // Se for admin, criar senha hash
  if (usuario.perfil === 'admin' && dados.senha) {
    usuario.senhaHash = hashSenha(dados.senha);
  }
  
  var resultado = firestoreCreate(COL.FUNCIONARIOS, usuario);
  
  registrarLog('USUARIO_CRIADO', { 
    usuarioId: resultado.id, 
    nome: usuario.nome,
    perfil: usuario.perfil 
  });
  
  return { 
    sucesso: true, 
    mensagem: 'Usuário criado com sucesso',
    usuario: { id: resultado.id, ...usuario }
  };
}

function editarUsuario(id, dados, token) {
  if (protocoloAtivo('S7')) validarPermissao(token, 'admin');
  if (protocoloAtivo('S4')) dados = sanitizarInput(dados);
  
  var usuario = firestoreGet(COL.FUNCIONARIOS, id);
  if (!usuario) {
    throw new Error('Usuário não encontrado');
  }
  
  // Campos permitidos para edição
  var camposPermitidos = ['nome', 'telefone', 'perfil', 'categoria', 
                       'setorId', 'setor', 'plantao', 'ativo'];
  
  var atualizacao = {
    atualizadoEm: new Date(),
    atualizadoPor: getSessionUser(token).usuarioId
  };
  
  camposPermitidos.forEach(function(campo) {
    if (dados[campo] !== undefined) {
      atualizacao[campo] = dados[campo];
    }
  });
  
  // Atualizar senha se fornecida
  if (dados.senha && usuario.perfil === 'admin') {
    atualizacao.senhaHash = hashSenha(dados.senha);
  }
  
  firestoreUpdate(COL.FUNCIONARIOS, id, atualizacao);
  
  registrarLog('USUARIO_EDITADO', { 
    usuarioId: id, 
    campos: Object.keys(atualizacao) 
  });
  
  return { 
    sucesso: true, 
    mensagem: 'Usuário atualizado com sucesso' 
  };
}

function inativarUsuario(id, token) {
  if (protocoloAtivo('S7')) validarPermissao(token, 'admin');
  
  var usuario = firestoreGet(COL.FUNCIONARIOS, id);
  if (!usuario) {
    throw new Error('Usuário não encontrado');
  }
  
  firestoreUpdate(COL.FUNCIONARIOS, id, {
    ativo: false,
    inativadoEm: new Date(),
    inativadoPor: getSessionUser(token).usuarioId
  });
  
  registrarLog('USUARIO_INATIVADO', { usuarioId: id });
  
  return { sucesso: true, mensagem: 'Usuário inativado' };
}

function reativarUsuario(id, token) {
  if (protocoloAtivo('S7')) validarPermissao(token, 'admin');
  
  var usuario = firestoreGet(COL.FUNCIONARIOS, id);
  if (!usuario) {
    throw new Error('Usuário não encontrado');
  }
  
  firestoreUpdate(COL.FUNCIONARIOS, id, {
    ativo: true,
    reativadoEm: new Date(),
    reativadoPor: getSessionUser(token).usuarioId
  });
  
  registrarLog('USUARIO_REATIVADO', { usuarioId: id });
  
  return { sucesso: true, mensagem: 'Usuário reativado' };
}

function listarUsuarios(token, filtros) {
  if (protocoloAtivo('S7')) validarPermissao(token, 'chefia');
  
  var sessao = getSessionUser(token);
  var usuarios = firestoreGetAll(COL.FUNCIONARIOS);
  
  // Chefia só vê funcionários do seu setor
  if (sessao.perfil === 'chefia') {
    usuarios = usuarios.filter(function(u) {
      return u.setorId === sessao.setorId;
    });
  }
  
  // Aplicar filtros adicionais
  if (filtros) {
    if (filtros.ativo !== undefined) {
      usuarios = usuarios.filter(function(u) { 
        return u.ativo === filtros.ativo; 
      });
    }
    if (filtros.perfil) {
      usuarios = usuarios.filter(function(u) { 
        return u.perfil === filtros.perfil; 
      });
    }
    if (filtros.setorId) {
      usuarios = usuarios.filter(function(u) { 
        return u.setorId === filtros.setorId; 
      });
    }
  }
  
  // Ordenar por nome
  usuarios.sort(function(a, b) {
    return (a.nome || '').localeCompare(b.nome || '');
  });
  
  // Sanitizar saída
  return usuarios.map(function(u) {
    return {
      id: u.id,
      nome: u.nome,
      email: u.email,
      matricula: u.matricula,
      perfil: u.perfil,
      categoria: u.categoria,
      setor: u.setor,
      setorId: u.setorId,
      plantao: u.plantao,
      ativo: u.ativo,
      dataAdmissao: u.dataAdmissao
    };
  });
}

function getUsuario(id, token) {
  var sessao = getSessionUser(token);
  if (!sessao) throw new Error('Sessão inválida');
  
  // Funcionário só vê próprio perfil
  if (sessao.perfil === 'funcionario' && sessao.usuarioId !== id) {
    throw new Error('Acesso negado');
  }
  
  // Chefia só vê do seu setor
  if (sessao.perfil === 'chefia') {
    var usuario = firestoreGet(COL.FUNCIONARIOS, id);
    if (!usuario || usuario.setorId !== sessao.setorId) {
      throw new Error('Acesso negado');
    }
  }
  
  var usuario = firestoreGet(COL.FUNCIONARIOS, id);
  if (!usuario) {
    throw new Error('Usuário não encontrado');
  }
  
  // Não retornar senha
  delete usuario.senhaHash;
  
  return usuario;
}

function buscarUsuarioPorMatricula(matricula) {
  var usuarios = firestoreQuery(COL.FUNCIONARIOS, [
    { field: 'matricula', op: 'EQUAL', value: matricula.toUpperCase().trim() }
  ]);
  
  return usuarios.length > 0 ? usuarios[0] : null;
}

function buscarUsuarioPorCPF(cpf) {
  var usuarios = firestoreQuery(COL.FUNCIONARIOS, [
    { field: 'cpf', op: 'EQUAL', value: formatarCPF(cpf) }
  ]);
  
  return usuarios.length > 0 ? usuarios[0] : null;
}

// ─────────────────────────────────────────
// VALIDAÇÕES
// ─────────────────────────────────────────

function validarEmailUnico(email) {
  var existente = firestoreQuery(COL.FUNCIONARIOS, [
    { field: 'email', op: 'EQUAL', value: email.toLowerCase().trim() }
  ]);
  
  if (existente.length > 0) {
    throw new Error('Email já cadastrado');
  }
}

function validarMatriculaUnica(matricula) {
  var existente = firestoreQuery(COL.FUNCIONARIOS, [
    { field: 'matricula', op: 'EQUAL', value: matricula.toUpperCase().trim() }
  ]);
  
  if (existente.length > 0) {
    throw new Error('Matrícula já cadastrada');
  }
}

// ─────────────────────────────────────────
// IMPORTAÇÃO EM MASSA
// ─────────────────────────────────────────

function importarUsuarios(dados, token) {
  if (protocoloAtivo('S7')) validarPermissao(token, 'admin');
  
  var resultados = {
    sucesso: [],
    erros: []
  };
  
  dados.forEach(function(item, index) {
    try {
      var resultado = criarUsuario(item, token);
      resultados.sucesso.push({ 
        linha: index + 1, 
        id: resultado.usuario.id,
        nome: resultado.usuario.nome 
      });
    } catch (e) {
      resultados.erros.push({ 
        linha: index + 1, 
        erro: e.message 
      });
    }
  });
  
  registrarLog('IMPORTACAO_USUARIOS', { 
    total: dados.length,
    sucessos: resultados.sucesso.length,
    erros: resultados.erros.length 
  });
  
  return resultados;
}

