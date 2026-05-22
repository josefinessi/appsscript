/**
 * ==========================================
 * FIREBASEUTILS.GS - Operações Firestore
 * Sistema de Gestão de Férias Hospitalar v3
 * ==========================================
 */

// ─────────────────────────────────────────
// CONEXÃO E URLS
// ─────────────────────────────────────────

function getFirestoreBaseUrl() {
  return 'https://firestore.googleapis.com/v1/projects/' + FIREBASE_PROJECT_ID + '/databases/(default)/documents';
}

function getAccessToken() {
  try {
    return ScriptApp.getOAuthToken();
  } catch (e) {
    Logger.log('Erro ao obter token: ' + e.message);
    throw new Error('Falha na autenticação com Google');
  }
}

// ─────────────────────────────────────────
// OPERAÇÕES CRUD BÁSICAS
// ─────────────────────────────────────────

// ─────────────────────────────────────────
// BANCO DE DADOS MOCK (PARA MODO_DEV)
// ─────────────────────────────────────────

var DB_MOCK = {
  funcionarios: [
    { id: 'mock_admin', nome: 'Administrador (Mock)', email: 'admin@hospital.com.br', perfil: 'admin', setor: 'Administração', setorId: 'ADMIN_001', matricula: 'MOCK001', ativo: true },
    { id: 'mock_chefia', nome: 'Chefia (Mock)', email: 'chefia@hospital.com.br', perfil: 'chefia', setor: 'Enfermagem', setorId: 'SETOR_001', matricula: 'MOCK002', ativo: true },
    { id: 'mock_func', nome: 'Funcionário (Mock)', email: 'funcionario@hospital.com.br', perfil: 'funcionario', setor: 'Enfermagem', setorId: 'SETOR_001', matricula: 'MOCK003', ativo: true }
  ],
  ferias: [],
  setores: [
    { id: 'SETOR_001', nome: 'Enfermagem', critico: true, ativo: true },
    { id: 'ADMIN_001', nome: 'Administração', critico: false, ativo: true }
  ],
  logs: [],
  otpCodes: [],
  locks: [],
  parametros: []
};

function firestoreCreate(collection, data, id) {
  if (MODO_DEV) {
    if (!DB_MOCK[collection]) DB_MOCK[collection] = [];
    var docId = id || 'mock_' + Math.random().toString(36).substring(2);
    var newDoc = { id: docId, ...data };
    DB_MOCK[collection].push(newDoc);
    return { id: docId, data: data };
  }

  var url = getFirestoreBaseUrl();
  var headers = {
    'Authorization': 'Bearer ' + getAccessToken(),
    'Content-Type': 'application/json'
  };
  
  var docId = id || Utilities.getUuid();
  var documentPath = collection + '/' + docId;
  var fullUrl = url + '/' + documentPath;
  
  var firestoreData = convertToFirestoreDocument(data);
  
  var options = {
    method: 'PATCH',
    headers: headers,
    payload: JSON.stringify(firestoreData),
    muteHttpExceptions: true
  };
  
  try {
    var response = UrlFetchApp.fetch(fullUrl, options);
    var result = JSON.parse(response.getContentText());
    
    if (response.getResponseCode() >= 400) {
      throw new Error('Firestore error: ' + JSON.stringify(result));
    }
    
    return { id: docId, data: data };
  } catch (e) {
    Logger.log('Erro ao criar documento: ' + e.message);
    throw e;
  }
}

function firestoreGet(collection, id) {
  if (MODO_DEV) {
    var docs = DB_MOCK[collection] || [];
    var doc = docs.find(function(d) { return d.id === id; });
    return doc ? JSON.parse(JSON.stringify(doc)) : null;
  }

  var url = getFirestoreBaseUrl() + '/' + collection + '/' + id;
  var headers = { 'Authorization': 'Bearer ' + getAccessToken() };
  
  var options = {
    method: 'GET',
    headers: headers,
    muteHttpExceptions: true
  };
  
  try {
    var response = UrlFetchApp.fetch(url, options);
    
    if (response.getResponseCode() === 404) {
      return null;
    }
    
    if (response.getResponseCode() >= 400) {
      throw new Error('Firestore error: ' + response.getContentText());
    }
    
    var result = JSON.parse(response.getContentText());
    return convertFromFirestoreDocument(result);
  } catch (e) {
    Logger.log('Erro ao buscar documento: ' + e.message);
    return null;
  }
}

function firestoreUpdate(collection, id, data) {
  if (MODO_DEV) {
    var docs = DB_MOCK[collection] || [];
    var idx = docs.findIndex(function(d) { return d.id === id; });
    if (idx !== -1) {
      for (var key in data) { docs[idx][key] = data[key]; }
      return { id: id, data: docs[idx] };
    }
    throw new Error('Documento não encontrado para update');
  }

  var url = getFirestoreBaseUrl() + '/' + collection + '/' + id;
  var headers = {
    'Authorization': 'Bearer ' + getAccessToken(),
    'Content-Type': 'application/json'
  };
  
  var firestoreData = convertToFirestoreDocument(data);
  
  var options = {
    method: 'PATCH',
    headers: headers,
    payload: JSON.stringify(firestoreData),
    muteHttpExceptions: true
  };
  
  try {
    var response = UrlFetchApp.fetch(url, options);
    
    if (response.getResponseCode() >= 400) {
      throw new Error('Firestore update error: ' + response.getContentText());
    }
    
    return { id: id, data: data };
  } catch (e) {
    Logger.log('Erro ao atualizar documento: ' + e.message);
    throw e;
  }
}

function firestoreDelete(collection, id) {
  if (MODO_DEV) {
    if (DB_MOCK[collection]) {
      DB_MOCK[collection] = DB_MOCK[collection].filter(function(d) { return d.id !== id; });
    }
    return true;
  }

  var url = getFirestoreBaseUrl() + '/' + collection + '/' + id;
  var headers = { 'Authorization': 'Bearer ' + getAccessToken() };
  
  var options = {
    method: 'DELETE',
    headers: headers,
    muteHttpExceptions: true
  };
  
  try {
    UrlFetchApp.fetch(url, options);
    return true;
  } catch (e) {
    Logger.log('Erro ao deletar documento: ' + e.message);
    return false;
  }
}

function firestoreQuery(collection, filters, orderBy, limit) {
  if (MODO_DEV) {
    var results = (DB_MOCK[collection] || []).filter(function(doc) {
      if (!filters || filters.length === 0) return true;
      return filters.every(function(f) {
        var val = doc[f.field];
        if (f.op === 'EQUAL') return val === f.value;
        if (f.op === 'IN') return Array.isArray(f.value) && f.value.indexOf(val) !== -1;
        return true;
      });
    });

    if (orderBy) {
      results.sort(function(a, b) {
        var vA = a[orderBy.field];
        var vB = b[orderBy.field];
        var res = (vA < vB) ? -1 : (vA > vB) ? 1 : 0;
        return orderBy.direction === 'DESCENDING' ? -res : res;
      });
    }

    if (limit) results = results.slice(0, limit);
    return JSON.parse(JSON.stringify(results));
  }

  var url = getFirestoreBaseUrl() + ':runQuery';
  var headers = {
    'Authorization': 'Bearer ' + getAccessToken(),
    'Content-Type': 'application/json'
  };
  
  var structuredQuery = {
    from: [{ collectionId: collection }]
  };
  
  // Adicionar filtros
  if (filters && filters.length > 0) {
    if (filters.length === 1) {
      structuredQuery.where = buildFirestoreFilter(filters[0]);
    } else {
      structuredQuery.where = {
        compositeFilter: {
          op: 'AND',
          filters: filters.map(buildFirestoreFilter)
        }
      };
    }
  }
  
  // Ordenação
  if (orderBy) {
    structuredQuery.orderBy = {
      field: { fieldPath: orderBy.field },
      direction: orderBy.direction || 'ASCENDING'
    };
  }
  
  // Limite
  if (limit) {
    structuredQuery.limit = limit;
  }
  
  var payload = { structuredQuery: structuredQuery };
  
  var options = {
    method: 'POST',
    headers: headers,
    payload: JSON.stringify(payload),
    muteHttpExceptions: true
  };
  
  try {
    var response = UrlFetchApp.fetch(url, options);
    var results = JSON.parse(response.getContentText());
    
    var documents = [];
    if (Array.isArray(results)) {
      results.forEach(function(doc) {
        if (doc.document) {
          var data = convertFromFirestoreDocument(doc.document);
          var id = doc.document.name.split('/').pop();
          documents.push({ id: id, ...data });
        }
      });
    }
    
    return documents;
  } catch (e) {
    Logger.log('Erro na query: ' + e.message);
    return [];
  }
}

function firestoreGetAll(collection) {
  if (MODO_DEV) {
    return JSON.parse(JSON.stringify(DB_MOCK[collection] || []));
  }

  var url = getFirestoreBaseUrl() + '/' + collection;
  var headers = { 'Authorization': 'Bearer ' + getAccessToken() };
  
  var options = {
    method: 'GET',
    headers: headers,
    muteHttpExceptions: true
  };
  
  try {
    var response = UrlFetchApp.fetch(url, options);
    
    if (response.getResponseCode() >= 400) {
      return [];
    }
    
    var result = JSON.parse(response.getContentText());
    
    if (!result.documents) {
      return [];
    }
    
    return result.documents.map(function(doc) {
      var data = convertFromFirestoreDocument(doc);
      var id = doc.name.split('/').pop();
      return { id: id, ...data };
    });
  } catch (e) {
    Logger.log('Erro ao listar documentos: ' + e.message);
    return [];
  }
}

// ─────────────────────────────────────────
// CONVERSORES FIRESTORE
// ─────────────────────────────────────────

function convertToFirestoreDocument(data) {
  var fields = {};
  
  for (var key in data) {
    if (data.hasOwnProperty(key)) {
      fields[key] = convertValueToFirestore(data[key]);
    }
  }
  
  return { fields: fields };
}

function convertValueToFirestore(value) {
  if (value === null || value === undefined) {
    return { nullValue: null };
  }
  
  var type = typeof value;
  
  if (type === 'string') {
    return { stringValue: value };
  }
  
  if (type === 'number') {
    if (Number.isInteger(value)) {
      return { integerValue: value.toString() };
    }
    return { doubleValue: value };
  }
  
  if (type === 'boolean') {
    return { booleanValue: value };
  }
  
  if (type === 'object') {
    if (value instanceof Date) {
      return { timestampValue: value.toISOString() };
    }
    
    if (Array.isArray(value)) {
      return {
        arrayValue: {
          values: value.map(convertValueToFirestore)
        }
      };
    }
    
    // Objeto aninhado
    return {
      mapValue: {
        fields: convertToFirestoreDocument(value).fields
      }
    };
  }
  
  return { stringValue: String(value) };
}

function convertFromFirestoreDocument(doc) {
  if (!doc || !doc.fields) {
    return {};
  }
  
  var result = {};
  var fields = doc.fields;
  
  for (var key in fields) {
    if (fields.hasOwnProperty(key)) {
      result[key] = convertValueFromFirestore(fields[key]);
    }
  }
  
  return result;
}

function convertValueFromFirestore(value) {
  if (!value) return null;
  
  if (value.stringValue !== undefined) {
    return value.stringValue;
  }
  
  if (value.integerValue !== undefined) {
    return parseInt(value.integerValue, 10);
  }
  
  if (value.doubleValue !== undefined) {
    return value.doubleValue;
  }
  
  if (value.booleanValue !== undefined) {
    return value.booleanValue;
  }
  
  if (value.timestampValue !== undefined) {
    return new Date(value.timestampValue);
  }
  
  if (value.nullValue !== undefined) {
    return null;
  }
  
  if (value.arrayValue && value.arrayValue.values) {
    return value.arrayValue.values.map(convertValueFromFirestore);
  }
  
  if (value.mapValue && value.mapValue.fields) {
    var obj = {};
    for (var key in value.mapValue.fields) {
      if (value.mapValue.fields.hasOwnProperty(key)) {
        obj[key] = convertValueFromFirestore(value.mapValue.fields[key]);
      }
    }
    return obj;
  }
  
  return null;
}

function buildFirestoreFilter(filter) {
  var fieldFilter = {
    field: { fieldPath: filter.field },
    op: filter.op,
    value: convertValueToFirestore(filter.value)
  };
  
  return { fieldFilter: fieldFilter };
}

