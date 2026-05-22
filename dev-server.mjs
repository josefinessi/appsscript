import express from 'express';
import bodyParser from 'body-parser';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
// import "@mcpher/gas-fakes/main.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.use(bodyParser.json());

// --- MOCKS GAS BÁSICOS ---
global.Logger = { log: (...args) => console.log('[GAS Logger]', ...args) };
global.Utilities = {
  getUuid: () => Math.random().toString(36).substring(2),
  base64EncodeWebSafe: (s) => Buffer.from(s).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''),
  Charset: { UTF_8: 'UTF-8' }
};
global.Session = { getActiveUser: () => ({ getEmail: () => 'dev@hospital.com.br' }) };
global.PropertiesService = {
  getScriptProperties: () => ({
    setProperty: (k, v) => { console.log(`Prop Set: ${k}=${v}`); },
    getProperty: (k) => null,
    deleteProperty: (k) => { console.log(`Prop Delete: ${k}`); }
  })
};
global.CacheService = { getScriptCache: () => ({ get: () => null, put: () => {} }) };
global.MailApp = { sendEmail: (obj) => console.log('[Email Sent]', obj) };
global.UrlFetchApp = { fetch: () => ({ getContentText: () => '{}', getResponseCode: () => 200 }) };

// --- CARREGAR TODOS OS ARQUIVOS .GS ---
const gsFiles = fs.readdirSync(__dirname).filter(f => f.endsWith('.gs') && !f.startsWith('test-') && !f.startsWith('run-'));
gsFiles.forEach(file => {
  console.log(`Carregando ${file}...`);
  let code = fs.readFileSync(path.join(__dirname, file), 'utf8');
  
  // Transformar funções para o escopo global: function name() -> global.name = function()
  code = code.replace(/^function\s+([a-zA-Z0-9_]+)\s*\(/gm, 'global.$1 = function(');
  
  // Transformar variáveis globais: var/const/let NAME = -> global.NAME =
  code = code.replace(/^(var|const|let)\s+([A-Z0-9_]+)\s*=/gm, 'global.$2 =');
  
  try {
    eval(code);
  } catch (e) {
    console.error(`Erro ao carregar ${file}:`, e.message);
  }
});

// --- MOCK DO GOOGLE APPS SCRIPT NA WEB ---
const gasMockScript = `
<script>
  window.google = {
    script: {
      run: {
        withSuccessHandler: function(handler) {
          this._successHandler = handler;
          return this;
        },
        withFailureHandler: function(handler) {
          this._failureHandler = handler;
          return this;
        },
        _successHandler: null,
        _failureHandler: null,
        _execute: async function(functionName, args) {
          try {
            const response = await fetch('/rpc', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ functionName, args })
            });
            const result = await response.json();
            if (result.error) {
              if (this._failureHandler) this._failureHandler(result.error);
              else console.error(result.error);
            } else {
              if (this._successHandler) this._successHandler(result.result);
            }
          } catch (e) {
            if (this._failureHandler) this._failureHandler(e.message);
            else console.error(e);
          }
        }
      }
    }
  };

  // Proxy para capturar chamadas dinâmicas como google.script.run.minhaFuncao()
  window.google.script.run = new Proxy(window.google.script.run, {
    get: function(target, prop) {
      if (prop === 'withSuccessHandler' || prop === 'withFailureHandler' || prop.startsWith('_')) {
        return target[prop];
      }
      return function() {
        const args = Array.from(arguments);
        target._execute(prop, args);
      };
    }
  });
</script>
`;

// --- ROTAS ---

// Simular doGet
app.get('/', (req, res) => {
  const page = req.query.page || 'login';
  const htmlFile = page === 'login' ? 'Login.html' : 
                   page === 'formulario' ? 'Formulario.html' :
                   page === 'painel' ? 'PainelRespostas.html' :
                   page === 'dashboard' ? 'PainelDashboard.html' :
                   page === 'cadastros' ? 'PainelCadastros.html' : 'Login.html';
  
  if (fs.existsSync(path.join(__dirname, htmlFile))) {
    let content = fs.readFileSync(path.join(__dirname, htmlFile), 'utf8');
    // Injetar mock do google.script.run
    content = content.replace('</head>', `${gasMockScript}</head>`);
    res.send(content);
  } else {
    res.status(404).send('Página não encontrada');
  }
});

// Simular google.script.run
app.post('/rpc', async (req, res) => {
  const { functionName, args } = req.body;
  console.log(`RPC: ${functionName}`, args);
  
  if (typeof global[functionName] === 'function') {
    try {
      const result = await global[functionName](...args);
      res.json({ result });
    } catch (e) {
      res.json({ error: e.message });
    }
  } else {
    res.json({ error: `Função ${functionName} não encontrada` });
  }
});

const PORT = 8080;
app.listen(PORT, () => {
  console.log(`Servidor de desenvolvimento rodando em http://localhost:${PORT}`);
  console.log(`Acesse: http://localhost:${PORT}/?page=login`);
});

// Manter o processo vivo
setInterval(() => {}, 1000);
