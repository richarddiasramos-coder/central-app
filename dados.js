// Onde os dados moram.
// - Modo Google: planilha "Minha Central" no Drive da própria pessoa (escopo drive.file:
//   o app só enxerga arquivos que ele mesmo criou). Nada passa por servidor nosso.
// - Modo teste: só neste aparelho (localStorage), com dados inventados.
import { COLUNAS } from './motor.js';

const ESCOPO = 'https://www.googleapis.com/auth/drive.file';
const SHEETS = 'https://sheets.googleapis.com/v4/spreadsheets';
const DRIVE = 'https://www.googleapis.com/drive/v3/files';
export const NOME_PLANILHA = 'Minha Central';
const ABAS = { Itens: COLUNAS, Registro: ['quando', 'tipo', 'texto'], Config: ['chave', 'valor'] };

const ls = {
  get: (k, d) => { try { const v = localStorage.getItem('mc.' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set: (k, v) => localStorage.setItem('mc.' + k, JSON.stringify(v)),
  del: k => localStorage.removeItem('mc.' + k),
};
export { ls };

// ---------------- login Google (Google Identity Services) ----------------
let token = ls.get('token', null), cliente = null, esperando = null;
const valido = () => token && token.ate > Date.now() + 60e3;

export function gisPronto() { return !!(window.google && google.accounts && google.accounts.oauth2); }

function montarCliente(clientId) {
  if (cliente || !gisPronto()) return cliente;
  cliente = google.accounts.oauth2.initTokenClient({
    client_id: clientId,
    scope: ESCOPO,
    callback: r => {
      const fim = esperando; esperando = null;
      if (r.error) { fim && fim.nao(new Error(r.error_description || r.error)); return; }
      token = { valor: r.access_token, ate: Date.now() + (r.expires_in || 3600) * 1000 };
      ls.set('token', token);
      fim && fim.sim(token.valor);
    },
    error_callback: e => { const fim = esperando; esperando = null; fim && fim.nao(new Error(e.type === 'popup_closed' ? 'Login fechado' : (e.message || 'Não deu para entrar'))); },
  });
  return cliente;
}

// Precisa ser chamado direto no toque do botão (o Google só abre a janela com um toque).
export function pedirLogin(clientId, primeiraVez) {
  return new Promise((sim, nao) => {
    const c = montarCliente(clientId);
    if (!c) return nao(new Error('O login do Google ainda não carregou. Confira a internet.'));
    esperando = { sim, nao };
    c.requestAccessToken({ prompt: primeiraVez ? 'consent' : '', login_hint: ls.get('email', '') || undefined });
  });
}
export const logado = () => valido();
export function sair() {
  if (token && gisPronto()) try { google.accounts.oauth2.revoke(token.valor, () => {}); } catch { /* nada */ }
  token = null; ls.del('token'); ls.del('planilha');
}

async function api(url, opt = {}) {
  if (!valido()) throw Object.assign(new Error('Toque em "Sincronizar" para entrar de novo.'), { login: true });
  const r = await fetch(url, { ...opt, headers: { Authorization: 'Bearer ' + token.valor, 'Content-Type': 'application/json', ...(opt.headers || {}) } });
  if (r.status === 401) { token = null; ls.del('token'); throw Object.assign(new Error('Sessão do Google expirou. Toque em "Sincronizar".'), { login: true }); }
  if (!r.ok) { let m = r.status + ''; try { m = (await r.json()).error.message; } catch { /* nada */ } throw new Error('Google: ' + m); }
  return r.status === 204 ? null : r.json();
}

// ---------------- planilha ----------------
async function acharOuCriar(modelo, configPadrao) {
  let id = ls.get('planilha', '');
  if (id) return id;
  const q = encodeURIComponent(`name='${NOME_PLANILHA}' and mimeType='application/vnd.google-apps.spreadsheet' and trashed=false`);
  const achou = await api(`${DRIVE}?q=${q}&fields=files(id,name,modifiedTime)&orderBy=modifiedTime%20desc&pageSize=5`);
  if (achou.files && achou.files.length) { id = achou.files[0].id; ls.set('planilha', id); return id; }
  const nova = await api(SHEETS, { method: 'POST', body: JSON.stringify({
    properties: { title: NOME_PLANILHA, locale: 'pt_BR', timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/Sao_Paulo' },
    sheets: Object.keys(ABAS).map(t => ({ properties: { title: t, gridProperties: { frozenRowCount: 1 } } })),
  }) });
  id = nova.spreadsheetId;
  const cfg = [['modelo', modelo.id], ...Object.entries(configPadrao)];
  await api(`${SHEETS}/${id}/values:batchUpdate`, { method: 'POST', body: JSON.stringify({ valueInputOption: 'RAW', data: [
    ...Object.entries(ABAS).map(([t, cab]) => ({ range: t + '!A1', values: [cab] })),
    { range: 'Config!A2', values: cfg },
  ] }) });
  ls.set('planilha', id);
  return id;
}

export const linkPlanilha = () => { const id = ls.get('planilha', ''); return id ? 'https://docs.google.com/spreadsheets/d/' + id + '/edit' : ''; };

// ---------------- repositório único para a tela ----------------
// Tudo é guardado primeiro no aparelho (abre rápido e funciona sem internet)
// e uma fila manda para a planilha quando der.
export function criarRepo(modo) {
  const chave = modo === 'teste' ? 'teste' : 'google';
  let estado = ls.get('dados.' + chave, { itens: [], config: {}, registro: [] });
  let fila = ls.get('fila.' + chave, []);
  const gravar = () => { ls.set('dados.' + chave, estado); ls.set('fila.' + chave, fila); };
  let linhas = ls.get('linhas.' + chave, {}); // id -> número da linha na planilha
  let id = null, enviando = null;

  const repo = {
    modo,
    get itens() { return estado.itens; },
    get config() { return estado.config; },
    get registro() { return estado.registro; },
    pendentes: () => fila.length,
    iniciar(lista, config) { estado = { itens: lista, config, registro: [] }; gravar(); },

    async conectar(modelo, configPadrao) {
      if (modo === 'teste') return;
      id = await acharOuCriar(modelo, configPadrao);
      await repo.baixar();
    },
    async baixar() {
      if (modo === 'teste' || !id) return;
      const r = await api(`${SHEETS}/${id}/values:batchGet?ranges=Itens!A1:L&ranges=Config!A1:B&valueRenderOption=UNFORMATTED_VALUE`);
      const [itensV, cfgV] = r.valueRanges.map(v => v.values || []);
      const cab = itensV[0] || COLUNAS;
      const daPlanilha = itensV.slice(1).map((l, i) => { const o = {}; cab.forEach((c, j) => { o[c] = l[j] ?? ''; }); o._linha = i + 2; return o; }).filter(o => o.id);
      linhas = Object.fromEntries(daPlanilha.map(o => [o.id, o._linha]));
      // o que ainda está na fila (feito sem internet) vence o que veio da planilha
      const naFila = new Map(fila.filter(f => f.item).map(f => [f.item.id, f.item]));
      const ids = new Set(daPlanilha.map(o => o.id));
      estado.itens = [...daPlanilha.map(o => { delete o._linha; return naFila.get(o.id) || o; }), ...[...naFila.values()].filter(it => !ids.has(it.id))];
      estado.config = Object.fromEntries(cfgV.slice(1).filter(l => l[0]).map(l => [l[0], l[1] ?? '']));
      ls.set('linhas.' + chave, linhas); gravar();
    },
    salvar(item) {
      const i = estado.itens.findIndex(x => x.id === item.id);
      if (i >= 0) estado.itens[i] = item; else estado.itens.push(item);
      if (modo !== 'teste') fila.push({ op: 'item', item });
      gravar(); return repo.enviar();
    },
    anotar(tipo, texto) {
      const l = { quando: new Date().toISOString(), tipo, texto };
      estado.registro.push(l); estado.registro = estado.registro.slice(-200);
      if (modo !== 'teste') fila.push({ op: 'registro', linha: l });
      gravar(); return repo.enviar();
    },
    salvarConfig(cfg) {
      estado.config = { ...estado.config, ...cfg };
      if (modo !== 'teste') fila.push({ op: 'config', config: estado.config });
      gravar(); return repo.enviar();
    },
    enviar() {
      if (modo === 'teste' || !fila.length) return Promise.resolve();
      if (!valido() || !id || !navigator.onLine) return Promise.resolve();
      if (!enviando) enviando = repo._enviar().finally(() => { enviando = null; });
      return enviando;
    },
    async _enviar() {
      while (fila.length) {
        const f = fila[0];
        if (f.op === 'item') {
          const valores = [COLUNAS.map(c => f.item[c] ?? '')];
          const linha = linhas[f.item.id];
          if (linha) await api(`${SHEETS}/${id}/values/Itens!A${linha}?valueInputOption=RAW`, { method: 'PUT', body: JSON.stringify({ values: valores }) });
          else {
            const r = await api(`${SHEETS}/${id}/values/Itens!A1:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`, { method: 'POST', body: JSON.stringify({ values: valores }) });
            const m = /!A(\d+)/.exec(r.updates?.updatedRange || ''); if (m) linhas[f.item.id] = +m[1];
          }
        } else if (f.op === 'registro') {
          await api(`${SHEETS}/${id}/values/Registro!A1:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`, { method: 'POST', body: JSON.stringify({ values: [[f.linha.quando, f.linha.tipo, f.linha.texto]] }) });
        } else if (f.op === 'config') {
          const vals = Object.entries(f.config).map(([k, v]) => [k, String(v)]);
          await api(`${SHEETS}/${id}/values/Config!A2:B${vals.length + 1}?valueInputOption=RAW`, { method: 'PUT', body: JSON.stringify({ values: vals }) });
        }
        fila.shift(); ls.set('linhas.' + chave, linhas); gravar();
      }
    },
  };
  return repo;
}
