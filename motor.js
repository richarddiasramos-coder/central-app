// Motor da Minha Central: entende a fala, monta o "Hoje", calcula os números
// e prepara o texto para a IA. Sem nada de tela aqui (dá para testar no Node).

export const COLUNAS = ['id', 'criado', 'atualizado', 'tipo', 'titulo', 'valor', 'data', 'pessoa', 'status', 'detalhe', 'proximo', 'etapa'];
export const ABERTOS = ['aberto', 'aberta', 'pendente'];

// ---------- datas (sempre AAAA-MM-DD, horário local) ----------
export const pad = n => String(n).padStart(2, '0');
export const iso = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
export const deIso = s => { const [a, m, d] = String(s).slice(0, 10).split('-').map(Number); return new Date(a, m - 1, d); };
export const somaDias = (s, n) => { const d = deIso(s); d.setDate(d.getDate() + n); return iso(d); };
export const difDias = (a, b) => Math.round((deIso(a) - deIso(b)) / 864e5); // a - b
const DIAS_SEMANA = ['domingo', 'segunda', 'terca', 'quarta', 'quinta', 'sexta', 'sabado'];
const MESES = ['janeiro', 'fevereiro', 'marco', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

export function quando(data, hoje) {
  if (!data) return '';
  const d = difDias(data, hoje);
  if (d === 0) return 'hoje';
  if (d === 1) return 'amanhã';
  if (d === -1) return 'ontem';
  if (d < 0) return 'há ' + (-d) + ' dias';
  if (d < 7) return ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'][deIso(data).getDay()];
  const x = deIso(data); return 'dia ' + pad(x.getDate()) + '/' + pad(x.getMonth() + 1);
}

export const sem = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
export const dinheiro = v => 'R$ ' + (Number(v) || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const num = v => {
  if (typeof v === 'number') return isFinite(v) ? v : 0;
  let s = String(v ?? '').trim().replace(/^r\$\s*/i, '');
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');      // 1.234,56
  else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');    // 1.800
  const n = parseFloat(s); return isFinite(n) ? n : 0;
};
export const aberto = it => ABERTOS.includes(sem(it.status || 'aberto'));

// ---------- entender a fala ----------
const NUM_PALAVRA = { um: 1, uma: 1, dois: 2, duas: 2, tres: 3, quatro: 4, cinco: 5, seis: 6, sete: 7, oito: 8, nove: 9, dez: 10, quinze: 15, vinte: 20, trinta: 30, cinquenta: 50, cem: 100 };
const NAO_NOME = new Set(['Eu', 'Ele', 'Ela', 'Hoje', 'Amanhã', 'Ontem', 'Dia', 'Mercado', 'Farmácia', 'Padaria', 'Reais', 'Real', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado', 'Domingo', 'Shopee', 'Shein', 'Pix', 'Luz', 'Água', 'Gás', 'Internet', 'Aluguel', 'Condomínio', 'Cartão', 'Instagram']);

export function acharTipo(texto, modelo) {
  const t = ' ' + sem(texto).replace(/[^a-z0-9 ]/g, ' ') + ' ';
  let melhor = null, pos = Infinity;
  for (const tp of modelo.tipos) for (const p of tp.palavras || []) {
    const i = t.indexOf(' ' + sem(p) + ' ');
    if (i >= 0 && i < pos) { pos = i; melhor = tp; }
  }
  return melhor || modelo.tipos.find(x => x.id === modelo.tipoPadrao) || modelo.tipos[0];
}

function acharValor(texto) {
  const t = sem(texto);
  let m = t.match(/r\$\s*(\d[\d.]*(?:,\d{1,2})?)\s*(mil)?/);
  if (!m) m = t.match(/(\d[\d.]*(?:,\d{1,2})?)\s*(mil|k)?\s*(?:reais|real|conto|contos|pila)\b/);
  if (!m) m = t.match(/(\d[\d.]*(?:,\d{1,2})?)\s*(mil|k)\b/);
  if (m) {
    let v = num(m[1]); if (m[2]) v *= 1000;
    return { valor: v, trecho: m[0] };
  }
  m = t.match(/\b(um|uma|dois|duas|tres|quatro|cinco|seis|sete|oito|nove|dez|quinze|vinte|trinta|cinquenta|cem)\s+(mil\s+)?(?:reais|real|conto|contos)\b/);
  if (m) return { valor: NUM_PALAVRA[m[1]] * (m[2] ? 1000 : 1), trecho: m[0] };
  // número solto ("gastei 32,50 na padaria"), desde que não seja data, dia ou quantidade de quartos/dias
  const re = /(^|\s)(\d{1,3}(?:\.\d{3})*(?:,\d{1,2})?|\d+(?:,\d{1,2})?)(?=\s|$|[.,;!?](?:\s|$))/g;
  while ((m = re.exec(t))) {
    const antes = t.slice(Math.max(0, m.index - 6), m.index + m[1].length), depois = t.slice(m.index + m[0].length, m.index + m[0].length + 12);
    if (/dia\s*$|as\s*$|às\s*$/.test(antes) || /^\s*(\/|de (janeiro|fevereiro|marco|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro)|dias?\b|quartos?\b|vagas?\b|h\b|horas?\b|anos?\b|%)/.test(depois)) continue;
    return { valor: num(m[2]), trecho: m[2] };
  }
  return null;
}

function acharData(texto, hoje, futuro) {
  const t = sem(texto);
  const regras = [
    [/\bdepois de amanha\b/, () => somaDias(hoje, 2)],
    [/\bamanha\b/, () => somaDias(hoje, 1)],
    [/\bontem\b/, () => somaDias(hoje, -1)],
    [/\bhoje\b/, () => hoje],
    [/\b(?:semana que vem|proxima semana)\b/, () => somaDias(hoje, 7)],
    [/\b(?:em|daqui a|daqui)\s+(\d+|um|uma|dois|duas|tres|quatro|cinco|dez|quinze)\s+dias?\b/, m => somaDias(hoje, +m[1] || NUM_PALAVRA[m[1]])],
    [/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/, m => {
      const h = deIso(hoje); let a = m[3] ? +m[3] : h.getFullYear(); if (a < 100) a += 2000;
      let d = new Date(a, +m[2] - 1, +m[1]);
      if (!m[3] && futuro && iso(d) < hoje) d = new Date(a + 1, +m[2] - 1, +m[1]);
      return iso(d);
    }],
    [new RegExp('\\b(?:dia\\s+)?(\\d{1,2})\\s+de\\s+(' + MESES.join('|') + ')\\b'), m => {
      const h = deIso(hoje); let d = new Date(h.getFullYear(), MESES.indexOf(m[2]), +m[1]);
      if (futuro && iso(d) < hoje) d = new Date(h.getFullYear() + 1, MESES.indexOf(m[2]), +m[1]);
      return iso(d);
    }],
    [/\bdia\s+(\d{1,2})\b/, m => {
      const h = deIso(hoje); let d = new Date(h.getFullYear(), h.getMonth(), +m[1]);
      if (futuro && iso(d) < hoje) d = new Date(h.getFullYear(), h.getMonth() + 1, +m[1]);
      return iso(d);
    }],
    [new RegExp('\\b(?:na |no |nessa |nesse |essa |esse |proxima |proximo )?(' + DIAS_SEMANA.join('|') + ')(?:-feira| feira)?\\b'), m => {
      const alvo = DIAS_SEMANA.indexOf(m[1]); const h = deIso(hoje).getDay();
      let n = (alvo - h + 7) % 7; if (!futuro && n > 0) n -= 7; // passado: a última
      return somaDias(hoje, n);
    }],
  ];
  for (const [re, fn] of regras) { const m = t.match(re); if (m) return { data: fn(m), trecho: m[0] }; }
  return null;
}

function acharPessoa(texto) {
  const re = /\b(?:com|pro|pra|para|do|da|ao|à|de|o|a|seu|dona|sr|sra)\.?\s+(?:o\s+|a\s+|seu\s+|dona\s+)?([A-ZÁÉÍÓÚÂÊÔÃÕÇ][a-zà-ÿ]+(?:\s+[A-ZÁÉÍÓÚÂÊÔÃÕÇ][a-zà-ÿ]+)?)/g;
  let m;
  while ((m = re.exec(texto))) { const nome = m[1].split(' ')[0]; if (!NAO_NOME.has(nome)) return m[1]; }
  return '';
}

function limparTitulo(texto, trechos, tipo) {
  let t = ' ' + texto + ' ';
  // remove trechos achados (comparando sem acento, mesma posição no texto original)
  for (const tr of trechos.filter(Boolean)) {
    const i = sem(t).indexOf(sem(tr));
    if (i >= 0) t = t.slice(0, i) + ' ' + t.slice(i + tr.length);
  }
  for (const p of (tipo.palavras || [])) {
    const i = (' ' + sem(t) + ' ').indexOf(' ' + sem(p) + ' ');
    if (i >= 0) { t = t.slice(0, i) + ' ' + t.slice(i + p.length); break; }
  }
  t = t.replace(/\s+/g, ' ').trim()
    .replace(/^(?:(?:eu|que|hoje|um|uma|o|a|os|as|no|na|nos|nas|em|de|do|da|com|pro|pra|para|e|r\$)\s+)+/i, '')
    .replace(/(?:\s+(?:de|do|da|no|na|em|e|pra|para|com|ate|até|r\$))+$/i, '')
    .replace(/[.,;!?]+$/, '').trim();
  return t ? t[0].toUpperCase() + t.slice(1) : '';
}

export function entender(texto, modelo, hoje) {
  const tipo = acharTipo(texto, modelo);
  const v = tipo.usaValor ? acharValor(texto) : null;
  const d = tipo.usaData !== false ? acharData(texto, hoje, !!tipo.futuro) : null;
  const pessoa = tipo.usaPessoa ? acharPessoa(texto) : '';
  const titulo = limparTitulo(texto, [v && v.trecho, d && d.trecho, pessoa], tipo) || tipo.nome;
  let data = d ? d.data : (tipo.dataPadrao === 'hoje' ? hoje : (/^\+\d+$/.test(tipo.dataPadrao || '') ? somaDias(hoje, +tipo.dataPadrao) : ''));
  return { tipo: tipo.id, titulo, valor: v ? v.valor : '', data, pessoa, status: tipo.statusInicial || 'aberto', detalhe: texto.trim() };
}

// ---------- itens ----------
export function novoItem(campos, modelo, agora) {
  const tipo = modelo.tipos.find(t => t.id === campos.tipo) || modelo.tipos[0];
  const hoje = iso(agora);
  const it = Object.fromEntries(COLUNAS.map(c => [c, '']));
  Object.assign(it, campos);
  it.id = it.id || 'c' + agora.getTime().toString(36) + Math.random().toString(36).slice(2, 6);
  it.criado = it.criado || agora.toISOString();
  it.atualizado = agora.toISOString();
  it.status = it.status || tipo.statusInicial || 'aberto';
  if (tipo.seguimento && !it.proximo && aberto(it)) { it.etapa = 0; it.proximo = somaDias(hoje, tipo.seguimento[0]); }
  return it;
}

// Aplica um botão (ação) num item. Devolve { item, extra } (extra = item novo, ex.: o gasto de uma conta paga).
export function aplicarAcao(item, acao, modelo, agora) {
  const hoje = iso(agora);
  const it = { ...item, atualizado: agora.toISOString() };
  let extra = null;
  if (acao.status) it.status = acao.status;
  if (acao.efeito === 'seguir') {
    const tipo = modelo.tipos.find(t => t.id === it.tipo) || {};
    const seg = tipo.seguimento || [];
    const etapa = (+it.etapa || 0) + 1;
    it.etapa = etapa;
    if (etapa < seg.length) {
      const base = somaDias(String(it.criado).slice(0, 10), seg[etapa]);
      it.proximo = base > hoje ? base : somaDias(hoje, 1);
    } else it.proximo = '';
  }
  if (acao.efeito === 'adiar') it.data = somaDias(hoje, acao.dias || 1);
  if (acao.efeito === 'virar' && acao.tipo) {
    extra = novoItem({ tipo: acao.tipo, titulo: it.titulo, valor: it.valor, data: hoje, pessoa: it.pessoa, detalhe: 'De: ' + it.titulo }, modelo, agora);
  }
  return { item: it, extra };
}

// ---------- números ----------
function noPeriodo(it, periodo, hoje) {
  const d = String(it.data || it.criado).slice(0, 10);
  if (periodo === 'mes') return d.slice(0, 7) === hoje.slice(0, 7);
  if (periodo === 'semana') return semanaDe(d) === semanaDe(hoje);
  if (periodo === 'hoje') return d === hoje;
  return true;
}
const semanaDe = s => { const d = deIso(s); d.setDate(d.getDate() - d.getDay()); return iso(d); };

function filtro(itens, q, hoje) {
  return itens.filter(it => (!q.tipo || [].concat(q.tipo).includes(it.tipo))
    && (!q.status || (q.status === 'aberto' ? aberto(it) : sem(it.status) === sem(q.status)))
    && (!q.periodo || noPeriodo(it, q.periodo, hoje))
    && (!q.atrasado || ((it.proximo || it.data) && (it.proximo || it.data) < hoje)));
}

export function fonte(f, ctx) {
  if (f == null) return 0;
  if (typeof f === 'number') return f;
  if (f.config) return num(ctx.config[f.config]);
  if (f.soma) return filtro(ctx.itens, { ...f, tipo: f.soma }, ctx.hoje).reduce((s, it) => s + num(it.valor), 0);
  if (f.conta) return filtro(ctx.itens, { ...f, tipo: f.conta }, ctx.hoje).length;
  if (f.pct) return num(ctx.config[f.pct]) / 100 * fonte(f.de, ctx);
  return 0;
}

export function numeros(modelo, itens, config, hoje) {
  const ctx = { itens, config, hoje };
  return (modelo.numeros || []).map(n => {
    const v = (n.formula || []).reduce((s, t) => s + (t.menos ? -fonte(t.menos, ctx) : fonte(t.mais ?? t, ctx)), 0);
    const meta = n.meta ? fonte(n.meta, ctx) : null;
    return { rotulo: n.rotulo, valor: v, texto: n.formato === 'dinheiro' ? dinheiro(v) : String(Math.round(v)), meta, metaTexto: meta == null ? '' : (n.formato === 'dinheiro' ? dinheiro(meta) : String(Math.round(meta))), alerta: n.alertaAbaixo != null && v < n.alertaAbaixo };
  });
}

// ---------- Hoje (no máximo 3) ----------
export function preencher(tpl, it, hoje, extra = {}) {
  return String(tpl || '').replace(/\{(\w+)\}/g, (_, k) => {
    if (k === 'quando') return quando(it.proximo && !it.data ? it.proximo : it.data, hoje);
    if (k === 'valor') return it.valor === '' ? '' : (Number(it.valor) || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    if (k === 'dias') return String(extra.dias ?? '');
    if (k in extra) return String(extra[k]);
    return String(it[k] ?? '');
  }).replace(/\s+([:,.])/g, '$1').replace(/R\$\s*$/, '').replace(/\s{2,}/g, ' ').trim();
}

export function montarHoje(modelo, itens, config, hoje, max = 3) {
  const lista = [];
  (modelo.hoje || []).forEach((r, ordem) => {
    const tipos = [].concat(r.tipos || []);
    const doTipo = itens.filter(it => !tipos.length || tipos.includes(it.tipo));
    if (r.regra === 'meta') {
      const ctx = { itens, config, hoje };
      const meta = fonte(r.meta, ctx), feito = fonte(r.feito, ctx);
      if (deIso(hoje).getDate() >= (r.aPartirDoDia || 1) && feito < meta)
        lista.push({ ordem, peso: 0, texto: preencher(r.texto, {}, hoje, { falta: dinheiro(meta - feito), meta: dinheiro(meta) }), regra: r });
      return;
    }
    for (const it of doTipo) {
      if (!aberto(it)) continue;
      let ok = false, peso = 0, dias = 0;
      const lim = r.diasConfig && num(config[r.diasConfig]) ? num(config[r.diasConfig]) : r.dias;
      if (r.regra === 'vence' && it.data) { dias = difDias(it.data, hoje); ok = dias <= (lim ?? 3); peso = dias; }
      if (r.regra === 'nodia' && it.data) { ok = it.data === hoje; }
      if (r.regra === 'retorno' && it.proximo) { dias = difDias(hoje, it.proximo); ok = dias >= 0; peso = -dias; }
      if (r.regra === 'parado') { dias = difDias(hoje, String(it.atualizado || it.criado).slice(0, 10)); ok = dias >= (lim ?? 5); peso = -dias; }
      if (r.regra === 'aberto') { dias = difDias(hoje, String(it.criado).slice(0, 10)); ok = true; peso = -dias; }
      if (ok) lista.push({ ordem, peso, item: it, regra: r, dias: Math.abs(dias), texto: preencher(dias < 0 && r.textoAtrasado ? r.textoAtrasado : r.texto, it, hoje, { dias: Math.abs(dias) }) });
    }
  });
  lista.sort((a, b) => a.ordem - b.ordem || a.peso - b.peso);
  const vistos = new Set(), saida = [];
  for (const x of lista) { const k = x.item ? x.item.id : x.texto; if (vistos.has(k)) continue; vistos.add(k); saida.push(x); }
  return { itens: saida.slice(0, max), total: saida.length };
}

// ---------- painéis (resumo do mês, lista, semana) ----------
const DIAS_SEM = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
export const rotuloDia = (d, hoje) => {
  const n = difDias(d, hoje);
  if (n === 0) return 'Hoje';
  if (n === 1) return 'Amanhã';
  const x = deIso(d); return DIAS_SEM[x.getDay()] + ' ' + pad(x.getDate()) + '/' + pad(x.getMonth() + 1);
};

export function montarPaineis(modelo, itens, config, hoje) {
  const vivos = itens.filter(it => it.status !== 'arquivado');
  return (modelo.paineis || []).map(p => {
    const tipos = [].concat(p.tipos || []);
    const doTipo = vivos.filter(it => !tipos.length || tipos.includes(it.tipo));
    if (p.tipo === 'linhas') {
      const ns = numeros({ numeros: p.linhas }, vivos, config, hoje);
      return { ...p, linhas: ns.map((n, i) => ({ rotulo: n.rotulo, valor: n.texto, alerta: n.alerta, destaque: !!p.linhas[i].destaque })) };
    }
    if (p.tipo === 'lista') {
      const campo = p.campo || 'data';
      let l = doTipo.filter(it => p.status !== 'aberto' || aberto(it));
      if (p.ateDias != null) l = l.filter(it => it[campo] && difDias(it[campo], hoje) <= p.ateDias);
      l.sort((a, b) => String(a[campo] || '9').localeCompare(String(b[campo] || '9')) || String(b.criado).localeCompare(String(a.criado)));
      const max = p.max || 6;
      return { ...p, total: l.length, linhas: l.slice(0, max).map(it => ({ id: it.id, texto: preencher(p.texto || '{titulo}', it, hoje), quando: it[campo] ? quando(it[campo], hoje) : (p.semData || ''), atrasado: !!(it[campo] && it[campo] < hoje) })) };
    }
    if (p.tipo === 'semana') {
      const dias = [];
      for (let i = 0; i < (p.dias || 7); i++) {
        const d = somaDias(hoje, i);
        const doDia = doTipo.filter(it => String(it.data).slice(0, 10) === d).map(it => ({ id: it.id, texto: preencher(p.texto || '{titulo}', it, hoje), feito: !aberto(it) }));
        if (doDia.length || !p.soComItens) dias.push({ data: d, rotulo: rotuloDia(d, hoje), itens: doDia });
      }
      return { ...p, dias };
    }
    return { ...p };
  });
}

export function cobranca(modelo, it, hoje) {
  const tipo = modelo.tipos.find(t => t.id === it.tipo) || {};
  return tipo.cobranca ? preencher(tipo.cobranca, { ...it, pessoa: it.pessoa || 'tudo bem' }, hoje) : '';
}

// ---------- Hora de parar ----------
export function horaDeParar(modelo, agora, ultimaResposta) {
  const [h, m] = String(modelo.parar?.hora || '18:30').split(':').map(Number);
  const passou = agora.getHours() * 60 + agora.getMinutes() >= h * 60 + m;
  return passou && ultimaResposta !== iso(agora);
}

export function resumoDoDia(modelo, itens, hoje) {
  const doDia = itens.filter(it => String(it.criado).slice(0, 10) === hoje || String(it.atualizado).slice(0, 10) === hoje);
  const feitos = doDia.filter(it => !aberto(it)).length;
  const abertos = itens.filter(it => aberto(it) && ((it.data && it.data <= hoje) || (it.proximo && it.proximo <= hoje))).length;
  return { lancados: doDia.length, feitos, abertos };
}

// ---------- Perguntar à IA ----------
export function limparDados(t) {
  return String(t || '')
    .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '[e-mail]')
    .replace(/\b\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}\b/g, '[cnpj]')
    .replace(/\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/g, '[cpf]')
    .replace(/(\+?55[\s-]?)?\(?\b\d{2}\)?[\s-]?9?\d{4}[\s-]?\d{4}\b/g, '[telefone]');
}

export function textoParaIA(modelo, itens, config, hoje, pergunta) {
  const h = montarHoje(modelo, itens, config, hoje, 5);
  const ns = numeros(modelo, itens, config, hoje);
  const abertos = itens.filter(aberto).slice(-25);
  const nomeTipo = id => (modelo.tipos.find(t => t.id === id) || {}).nome || id;
  const linhas = [
    (modelo.ia?.papel || 'Você me ajuda a organizar o dia.') + ' Responda em português, curto, em até 6 linhas.',
    '', 'Hoje é ' + hoje.split('-').reverse().join('/') + '.',
  ];
  if (ns.length) linhas.push('', 'Números:', ...ns.map(n => '- ' + n.rotulo + ': ' + n.texto + (n.metaTexto ? ' (meta ' + n.metaTexto + ')' : '')));
  if (h.itens.length) linhas.push('', 'Para hoje:', ...h.itens.map(x => '- ' + x.texto));
  if (abertos.length) linhas.push('', 'Em aberto:', ...abertos.map(it => '- ' + nomeTipo(it.tipo) + ': ' + it.titulo + (it.valor !== '' && it.valor != null ? ' (' + dinheiro(it.valor) + ')' : '') + (it.data ? ' · ' + quando(it.data, hoje) : '') + (it.pessoa ? ' · ' + it.pessoa : '')));
  linhas.push('', 'Minha pergunta: ' + (pergunta || modelo.ia?.perguntaPadrao || 'O que eu faço primeiro?'));
  return limparDados(linhas.join('\n'));
}

export const IAS = [
  { id: 'gemini', nome: 'Gemini', url: () => 'https://gemini.google.com/app', copia: true },
  { id: 'chatgpt', nome: 'ChatGPT', url: q => 'https://chatgpt.com/?q=' + encodeURIComponent(q) },
  { id: 'claude', nome: 'Claude', url: q => 'https://claude.ai/new?q=' + encodeURIComponent(q) },
  { id: 'copilot', nome: 'Copilot', url: q => 'https://copilot.microsoft.com/?q=' + encodeURIComponent(q) },
];
export const cortarParaLink = (q, max = 1800) => q.length <= max ? q : q.slice(0, max - 20) + '\n[...cortado]';

// ---------- exemplos (dados inventados) ----------
export function exemplos(modelo, agora) {
  const hoje = iso(agora);
  const rel = s => (s === '' || s == null) ? '' : (/^[+-]?\d+$/.test(String(s)) ? somaDias(hoje, +s) : s);
  return (modelo.exemplos || []).map((e, i) => {
    const criadoEm = rel(e.criado ?? 0); const atual = rel(e.atualizado ?? e.criado ?? 0);
    const it = novoItem({ ...e, id: 'ex' + i, data: rel(e.data), proximo: rel(e.proximo), criado: criadoEm + 'T09:00:00', status: e.status || '' }, modelo, agora);
    it.atualizado = atual + 'T09:00:00';
    if (e.proximo !== undefined) it.proximo = rel(e.proximo);
    return it;
  });
}
