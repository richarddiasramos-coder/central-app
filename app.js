// Minha Central: tela. Motor em motor.js, dados em dados.js.
import * as M from './motor.js';
import { criarRepo, pedirLogin, logado, sair, gisPronto, linkPlanilha, ls, NOME_PLANILHA } from './dados.js';

const CFG = window.CENTRAL_CONFIG || {};
const VERSAO = '1.1 · 25/12/2026';
const MODELOS = [
  { id: 'financas', nome: 'Minhas Finanças', para: 'gastos por voz, quanto ainda posso gastar, aviso de vencimento e guardar 10%' },
  { id: 'imoveis', nome: 'Central de Imóveis', para: 'lead vira card, retorno em 3 e 7 dias, visitas do dia' },
  { id: 'casa-vitrine', nome: 'Casa e Vitrine', para: 'pauta de posts, afazeres, cardápio e lista do mercado' },
  { id: 'gestor', nome: 'Central do Gestor', para: 'propostas paradas, "prometeram para você" e o que decidir' },
];
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const agora = () => new Date();
const hoje = () => M.iso(agora());

let modelo = null, repo = null, aba = null, ouvindo = null;

function aviso(t) { const el = $('#aviso'); el.textContent = t; el.classList.add('on'); clearTimeout(aviso.h); aviso.h = setTimeout(() => el.classList.remove('on'), 3200); }

// ---------------- início ----------------
async function iniciar() {
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  const url = new URLSearchParams(location.search);
  const pedido = url.get('modelo');
  if (pedido && MODELOS.some(m => m.id === pedido)) { if (ls.get('modelo', '') !== pedido) { ls.del('modo'); } ls.set('modelo', pedido); }
  const id = ls.get('modelo', '') || CFG.MODELO_PADRAO;
  if (!id) return telaModelos();
  try { modelo = await (await fetch('modelos/' + id + '.json', { cache: 'no-cache' })).json(); }
  catch { try { modelo = await (await fetch('modelos/' + id + '.json')).json(); } catch { return telaErro('Não consegui abrir o modelo. Confira a internet e abra de novo.'); } }
  document.documentElement.style.setProperty('--cor', modelo.cor || '#1F3A5F');
  document.title = modelo.nome;
  const modo = ls.get('modo', '');
  if (!modo) return telaEntrada();
  repo = criarRepo(modo);
  if (modo === 'teste' && !repo.itens.length) repo.iniciar(M.exemplos(modelo, agora()), configPadrao());
  render();
  if (modo === 'google' && logado()) sincronizar(false);
  agendarAvisoParar();
  window.addEventListener('online', () => repo && repo.enviar().then(render).catch(() => {}));
}

const configPadrao = () => Object.fromEntries((modelo.config || []).map(c => [c.chave, c.padrao]));
const cfgAtual = () => ({ ...configPadrao(), ...(repo?.config || {}) });

function telaErro(t) { $('#app').innerHTML = `<p class="carregando">${esc(t)}</p>`; }

function telaModelos() {
  $('#app').innerHTML = `<div class="entrada"><img class="logo" src="icones/icone-192.png" alt=""><h1>Minha Central</h1>
    <p>Escolha o seu modelo. Depois é só abrir pelo mesmo link.</p>
    <div class="modelos">${MODELOS.map(m => `<a href="?modelo=${m.id}"><b>${esc(m.nome)}</b>${esc(m.para)}</a>`).join('')}</div></div>`;
}

function telaEntrada() {
  const temLogin = !!CFG.CLIENT_ID;
  $('#app').innerHTML = `<div class="entrada"><img class="logo" src="icones/icone-192.png" alt="">
    <h1>${esc(modelo.nome)}</h1><p>${esc(modelo.boasVindas)}</p>
    <div class="col">
      ${temLogin ? '<button id="entrar">Entrar com o Google</button>' : '<p class="nota">O login do Google ainda não foi configurado neste link. Dá para experimentar com dados de exemplo.</p>'}
      <button class="sec" id="testar">Experimentar sem login</button>
    </div>
    <p class="nota" style="margin-top:22px">Com o Google, a Central cria a planilha "${NOME_PLANILHA}" no <b>seu</b> Drive e só mexe nela. Ninguém mais vê os seus dados.</p>
    <p class="nota"><a href="?">Trocar de modelo</a></p></div>`;
  $('#testar').onclick = () => { ls.set('modo', 'teste'); repo = criarRepo('teste'); repo.iniciar(M.exemplos(modelo, agora()), configPadrao()); render(); aviso('Modo teste: dados inventados, só neste aparelho'); };
  if (temLogin) $('#entrar').onclick = () => entrarGoogle(true);
}

function entrarGoogle(primeira) {
  if (!gisPronto()) { aviso('O Google ainda está carregando. Tente de novo em 2 segundos.'); return; }
  pedirLogin(CFG.CLIENT_ID, primeira).then(async () => {
    ls.set('modo', 'google');
    if (!repo || repo.modo !== 'google') repo = criarRepo('google');
    await sincronizar(true);
  }).catch(e => aviso(e.message));
}

async function sincronizar(avisar) {
  try {
    $('#app').querySelector('.pilula')?.replaceChildren('Sincronizando…');
    await repo.conectar(modelo, configPadrao());
    await repo.enviar();
    render(); if (avisar) aviso('Pronto. Seus dados estão na planilha ' + NOME_PLANILHA);
  } catch (e) { render(); if (e.login) { if (avisar) aviso(e.message); } else aviso(e.message); }
}

// ---------------- tela principal ----------------
function render() {
  if (!repo) return;
  const h = hoje(), cfg = cfgAtual(), itens = repo.itens.filter(i => i.status !== 'arquivado');
  const hj = M.montarHoje(modelo, itens, cfg, h);
  const ns = M.numeros(modelo, itens, cfg, h);
  const pns = M.montarPaineis(modelo, itens, cfg, h);
  const pend = repo.pendentes();
  const pil = repo.modo === 'teste' ? '<span class="pilula teste">Modo teste</span>'
    : !navigator.onLine ? '<span class="pilula fora">Sem internet</span>'
    : !logado() ? '<button class="mini" id="sinc">Sincronizar</button>'
    : pend ? `<span class="pilula teste">Enviando ${pend}</span>` : '<span class="pilula">Salvo no Drive</span>';
  aba = aba && modelo.tipos.some(t => t.id === aba) ? aba : modelo.tipos[0].id;
  const parar = M.horaDeParar(modelo, agora(), ls.get('parar.' + repo.modo, ''));
  const dt = agora().toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' });

  $('#app').innerHTML = `
  <div class="topo"><div><h1>${esc(modelo.nome)}</h1><div class="sub">${esc(dt)}</div></div>
    <div style="display:flex;align-items:center;gap:6px">${pil}<button class="engrenagem" id="ajustes" aria-label="Ajustes">⚙️</button></div></div>

  ${parar ? `<div class="cartao parar"><div class="titulo">Hora de parar</div><p style="margin:0 0 10px">${esc(modelo.parar.pergunta)}</p>
    <div class="acoes-fim"><button id="pararFalar">🎤 Responder</button><button class="leve" id="pararNada">Nada hoje</button></div></div>` : ''}

  <div class="cartao hoje"><h2>Hoje</h2>
    ${hj.itens.length ? '<ul>' + hj.itens.map((x, i) => `<li><div class="txt">${esc(x.texto)}</div>${botoesHoje(x, i)}</li>`).join('') + '</ul>'
      : '<p class="vazio">Nada urgente. Bom sinal.</p>'}
    ${hj.total > hj.itens.length ? `<button class="mais" id="verMais">+ ${hj.total - hj.itens.length} depois desses</button>` : ''}
  </div>

  <div class="falar">
    <button class="mic" id="mic" aria-label="Falar">${ICONE_MIC}<span>Falar</span></button>
    <div class="ouvido" id="ouvido"></div>
    <div class="dica">${esc(modelo.dicaFalar)}</div>
    <button class="mais" id="escrever">ou escrever</button>
  </div>

  ${ns.length ? '<div class="numeros">' + ns.map(n => `<div class="numero ${n.alerta ? 'alerta' : ''}"><div class="v">${esc(n.texto)}</div><div class="r">${esc(n.rotulo)}${n.metaTexto ? ' · meta ' + esc(n.metaTexto) : ''}</div>${n.meta ? `<div class="barra"><i style="width:${Math.max(0, Math.min(100, n.valor / n.meta * 100)).toFixed(0)}%"></i></div>` : ''}</div>`).join('') + '</div>' : ''}

  ${pns.map((p, pi) => painel(p, pi)).join('')}

  <div class="cartao"><div class="abas">${modelo.tipos.map(t => `<button data-aba="${t.id}" class="${t.id === aba ? 'on' : ''}">${t.emoji || ''} ${esc(t.plural || t.nome)}</button>`).join('')}</div>
    ${lista(itens.filter(i => i.tipo === aba), h)}
    <button class="mais" id="novo">+ Adicionar ${esc((modelo.tipos.find(t => t.id === aba) || {}).nome || '')}</button>
  </div>

  <div class="acoes-fim"><button class="sec" id="ia">✨ Perguntar à IA</button><button class="sec" id="ajustes2">⚙️ Ajustes</button></div>`;

  $('#mic').onclick = () => ouvir(texto => confirmar(M.entender(texto, modelo, hoje())));
  $('#escrever').onclick = () => escrever();
  $('#ajustes').onclick = $('#ajustes2').onclick = abrirAjustes;
  $('#ia').onclick = abrirIA;
  $('#novo').onclick = () => confirmar({ tipo: aba, titulo: '', valor: '', data: (modelo.tipos.find(t => t.id === aba) || {}).dataPadrao === 'hoje' ? hoje() : '', pessoa: '' });
  $('#sinc') && ($('#sinc').onclick = () => entrarGoogle(false));
  $('#verMais') && ($('#verMais').onclick = () => verTodosHoje());
  document.querySelectorAll('[data-aba]').forEach(b => b.onclick = () => { aba = b.dataset.aba; render(); });
  document.querySelectorAll('[data-abrir]').forEach(b => b.onclick = () => abrirItem(b.dataset.abrir));
  document.querySelectorAll('[data-novo-dia]').forEach(b => { const [pi, d] = b.dataset.novoDia.split('|'); const tp = [].concat(pns[+pi].tipos || [])[0]; b.onclick = () => confirmar({ tipo: tp, titulo: '', valor: '', data: d, pessoa: '' }); });
  ligarBotoesHoje(hj.itens);
  if (parar) {
    $('#pararFalar').onclick = () => ouvir(responderParar);
    $('#pararNada').onclick = () => responderParar('nada hoje');
  }
}

const ICONE_MIC = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 14a3 3 0 0 0 3-3V5a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3Zm5-3a5 5 0 0 1-10 0H5a7 7 0 0 0 6 6.92V21h2v-3.08A7 7 0 0 0 19 11h-2Z"/></svg>';

function painel(p, pi) {
  let corpo = '';
  if (p.tipo === 'linhas') corpo = p.linhas.map(l => `<div class="linha ${l.destaque ? 'destaque' : ''} ${l.alerta ? 'alerta' : ''}"><span>${esc(l.rotulo)}</span><b>${esc(l.valor)}</b></div>`).join('');
  if (p.tipo === 'lista') corpo = p.linhas.length
    ? p.linhas.map(l => `<button class="linha clicavel" data-abrir="${esc(l.id)}"><span>${esc(l.texto)}</span><small class="${l.atrasado ? 'atraso' : ''}">${esc(l.quando)}</small></button>`).join('')
      + (p.total > p.linhas.length ? `<p class="vazio">+ ${p.total - p.linhas.length} na lista abaixo</p>` : '')
    : `<p class="vazio">${esc(p.vazio || 'Nada por aqui.')}</p>`;
  if (p.tipo === 'semana') corpo = p.dias.length
    ? p.dias.map(d => `<div class="dia"><div class="rot">${esc(d.rotulo)}</div><div class="conteudo">${d.itens.length
        ? d.itens.map(it => `<button class="clicavel ${it.feito ? 'feito' : ''}" data-abrir="${esc(it.id)}">${esc(it.texto)}</button>`).join('')
        : `<button class="clicavel vago" data-novo-dia="${pi}|${d.data}">${esc(p.vazio || '—')} <span>+</span></button>`}</div></div>`).join('')
    : `<p class="vazio">${esc(p.vazio || 'Nada por aqui.')}</p>`;
  return `<div class="cartao painel"><h2>${esc(p.titulo)}</h2>${corpo}</div>`;
}

function botoesHoje(x, i) {
  if (!x.item) return '';
  const acoes = (modelo.acoes || {})[x.item.tipo] || [];
  return `<div class="botoes">${acoes.map((a, j) => `<button class="mini ${j ? 'leve' : ''}" data-h="${i}" data-a="${j}">${esc(a.rotulo)}</button>`).join('')}
    ${x.regra.cobrar && M.cobranca(modelo, x.item, hoje()) ? `<button class="mini sec" data-cobrar="${i}">Mensagem pronta</button>` : ''}</div>`;
}
function ligarBotoesHoje(lista) {
  document.querySelectorAll('[data-h]').forEach(b => b.onclick = () => acao(lista[+b.dataset.h].item, +b.dataset.a));
  document.querySelectorAll('[data-cobrar]').forEach(b => b.onclick = () => abrirCobranca(lista[+b.dataset.cobrar].item));
}

function lista(itens, h) {
  if (!itens.length) return '<p class="vazio">Nada aqui ainda. Toque em Falar.</p>';
  const ord = [...itens].sort((a, b) => (M.aberto(b) - M.aberto(a)) || String(a.proximo || a.data || '9').localeCompare(String(b.proximo || b.data || '9')) || String(b.criado).localeCompare(String(a.criado)));
  const abertos = ord.filter(M.aberto), feitos = ord.filter(i => !M.aberto(i)).slice(0, 8);
  return [...abertos, ...feitos].map(it => {
    const info = [it.valor !== '' && it.valor != null ? M.dinheiro(it.valor) : '', it.pessoa, it.data ? M.quando(it.data, h) : '', it.proximo ? 'retorno ' + M.quando(it.proximo, h) : '', !M.aberto(it) ? it.status : ''].filter(Boolean).join(' · ');
    return `<div class="item ${M.aberto(it) ? '' : 'feito'}"><button class="abrir" data-abrir="${esc(it.id)}"><div class="l1"><span>${esc(it.titulo)}</span></div>${info ? `<div class="l2">${esc(info)}</div>` : ''}</button></div>`;
  }).join('');
}

// ---------------- voz ----------------
function ouvir(depois) {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) { escrever(depois, 'Este navegador não ouve direto. Toque no microfone do teclado e fale.'); return; }
  if (ouvindo) { ouvindo.stop(); return; }
  const r = new SR(); r.lang = 'pt-BR'; r.interimResults = true; r.maxAlternatives = 1; r.continuous = false;
  let final = '';
  const mic = $('#mic'), ouvido = $('#ouvido');
  const fim = () => { ouvindo = null; mic && mic.classList.remove('ouvindo'); };
  r.onresult = e => { let parcial = ''; for (const res of e.results) { if (res.isFinal) final = res[0].transcript; else parcial += res[0].transcript; } if (ouvido) ouvido.textContent = final || parcial; };
  r.onerror = e => { fim(); if (e.error === 'not-allowed') aviso('Permita o microfone para falar.'); else if (e.error === 'no-speech') aviso('Não ouvi nada. Tente de novo.'); else aviso('Não deu para ouvir: ' + e.error); };
  r.onend = () => { fim(); const t = (final || (ouvido && ouvido.textContent) || '').trim(); if (ouvido) ouvido.textContent = ''; if (t) depois(t); };
  ouvindo = r; mic && mic.classList.add('ouvindo'); if (ouvido) ouvido.textContent = 'Ouvindo…';
  try { r.start(); } catch { fim(); }
}

function escrever(depois = t => confirmar(M.entender(t, modelo, hoje())), dica) {
  folha(`<h3>Escrever</h3>${dica ? `<p class="nota">${esc(dica)}</p>` : ''}
    <label class="campo"><span>${esc(modelo.dicaFalar)}</span><textarea id="txt" style="min-height:90px"></textarea></label>
    <div class="acoes-fim"><button id="ok">Continuar</button><button class="leve" data-fechar>Cancelar</button></div>`);
  $('#txt').focus();
  $('#ok').onclick = () => { const t = $('#txt').value.trim(); if (!t) return; fechar(); depois(t); };
}

// ---------------- confirmar / editar ----------------
function confirmar(campos, existente) {
  const tp = id => modelo.tipos.find(t => t.id === id) || modelo.tipos[0];
  const desenhar = c => {
    const t = tp(c.tipo);
    folha(`<h3>${existente ? 'Editar' : 'Entendi assim'}</h3>
      <label class="campo"><span>Tipo</span><select id="f_tipo">${modelo.tipos.map(x => `<option value="${x.id}" ${x.id === c.tipo ? 'selected' : ''}>${esc(x.nome)}</option>`).join('')}</select></label>
      <label class="campo"><span>O quê</span><input id="f_titulo" value="${esc(c.titulo)}"></label>
      ${t.usaValor ? `<label class="campo"><span>Valor (R$)</span><input id="f_valor" inputmode="decimal" value="${c.valor === '' || c.valor == null ? '' : esc(String(c.valor).replace('.', ','))}"></label>` : ''}
      <div class="linha2">
        ${t.usaData !== false || c.data ? `<label class="campo"><span>Data</span><input id="f_data" type="date" value="${esc(c.data || '')}"></label>` : ''}
        ${t.usaPessoa || c.pessoa ? `<label class="campo"><span>Quem</span><input id="f_pessoa" value="${esc(c.pessoa || '')}"></label>` : ''}
      </div>
      ${existente && t.seguimento ? `<label class="campo"><span>Próximo retorno</span><input id="f_proximo" type="date" value="${esc(c.proximo || '')}"></label>` : ''}
      ${existente ? `<div class="botoes" style="display:flex;flex-wrap:wrap;gap:8px;margin-bottom:12px">${((modelo.acoes || {})[c.tipo] || []).map((a, j) => `<button class="mini leve" data-acao="${j}">${esc(a.rotulo)}</button>`).join('')}
        ${M.cobranca(modelo, c, hoje()) ? '<button class="mini sec" id="cobrar">Mensagem pronta</button>' : ''}
        ${M.aberto(c) ? '' : '<button class="mini leve" id="reabrir">Reabrir</button>'}</div>` : ''}
      <div class="acoes-fim"><button id="salvar">Salvar</button><button class="leve" data-fechar>Cancelar</button></div>
      ${existente ? '<p style="text-align:center"><button class="mais" id="arquivar">Tirar da lista</button></p>' : `<p class="nota">Ouvi: "${esc(c.detalhe || '')}"</p>`}`);
    $('#f_tipo').onchange = () => desenhar({ ...ler(c), tipo: $('#f_tipo').value });
    $('#salvar').onclick = () => {
      const v = ler(c);
      if (!v.titulo) { aviso('Escreva o que é'); return; }
      const it = existente ? { ...existente, ...v, atualizado: new Date().toISOString() } : M.novoItem(v, modelo, agora());
      if (existente && tp(v.tipo).seguimento && $('#f_proximo')) it.proximo = $('#f_proximo').value;
      gravar(it); fechar(); aba = it.tipo; aviso(existente ? 'Atualizado' : 'Salvo'); render();
    };
    if (existente) {
      document.querySelectorAll('[data-acao]').forEach(b => b.onclick = () => { fechar(); acao(existente, +b.dataset.acao); });
      $('#arquivar').onclick = () => { gravar({ ...existente, status: 'arquivado', atualizado: new Date().toISOString() }); fechar(); render(); aviso('Tirado da lista'); };
      $('#cobrar') && ($('#cobrar').onclick = () => abrirCobranca(existente));
      $('#reabrir') && ($('#reabrir').onclick = () => { gravar({ ...existente, status: tp(existente.tipo).statusInicial === 'aberta' ? 'aberta' : 'aberto', atualizado: new Date().toISOString() }); fechar(); render(); });
    }
  };
  const ler = c => ({ ...c, tipo: $('#f_tipo').value, titulo: $('#f_titulo').value.trim(), valor: $('#f_valor') ? ($('#f_valor').value.trim() === '' ? '' : M.num($('#f_valor').value)) : (c.valor ?? ''),
    data: $('#f_data') ? $('#f_data').value : (c.data || ''), pessoa: $('#f_pessoa') ? $('#f_pessoa').value.trim() : (c.pessoa || '') });
  desenhar({ ...campos });
}

function abrirItem(id) { const it = repo.itens.find(i => i.id === id); if (it) confirmar(it, it); }

function gravar(it) { repo.salvar(it).then(render).catch(e => { aviso(e.message); render(); }); }

function acao(item, j) {
  const a = ((modelo.acoes || {})[item.tipo] || [])[j]; if (!a) return;
  const { item: novo, extra } = M.aplicarAcao(item, a, modelo, agora());
  gravar(novo); if (extra) gravar(extra);
  aviso(a.rotulo + ' ✓'); render();
}

function verTodosHoje() {
  const hj = M.montarHoje(modelo, repo.itens.filter(i => i.status !== 'arquivado'), cfgAtual(), hoje(), 50);
  folha(`<h3>Tudo para hoje (${hj.total})</h3><div class="hoje"><ul>${hj.itens.map((x, i) => `<li><div class="txt">${esc(x.texto)}</div>${botoesHoje(x, i)}</li>`).join('')}</ul></div>
    <button class="leve" data-fechar style="width:100%;margin-top:10px">Fechar</button>`);
  document.querySelectorAll('#camada [data-h]').forEach(b => b.onclick = () => { fechar(); acao(hj.itens[+b.dataset.h].item, +b.dataset.a); });
  document.querySelectorAll('#camada [data-cobrar]').forEach(b => b.onclick = () => abrirCobranca(hj.itens[+b.dataset.cobrar].item));
}

function abrirCobranca(it) {
  const msg = M.cobranca(modelo, it, hoje());
  folha(`<h3>Mensagem pronta</h3><label class="campo"><span>Confira e ajuste antes de mandar</span><textarea id="msg">${esc(msg)}</textarea></label>
    <div class="acoes-fim"><button id="zap">Abrir no WhatsApp</button><button class="sec" id="copiar">Copiar</button></div>
    <p class="nota">O WhatsApp abre com o texto. Você escolhe o contato e manda.</p>
    <button class="leve" data-fechar style="width:100%">Fechar</button>`);
  $('#copiar').onclick = () => copiar($('#msg').value);
  $('#zap').onclick = () => { window.open('https://wa.me/?text=' + encodeURIComponent($('#msg').value), '_blank', 'noopener'); };
}

async function copiar(t) { try { await navigator.clipboard.writeText(t); aviso('Copiado'); } catch { aviso('Não deu para copiar. Segure o texto e copie.'); } }

// ---------------- Hora de parar ----------------
function responderParar(texto) {
  ls.set('parar.' + repo.modo, hoje());
  repo.anotar('hora de parar', texto).catch(() => {});
  const r = M.resumoDoDia(modelo, repo.itens.filter(i => i.status !== 'arquivado'), hoje());
  const t = M.acharTipo(texto, modelo);
  const pareceItem = !/^\s*(nada|nao|não|tudo certo)\b/i.test(texto) && (t.palavras || []).some(p => M.sem(texto).includes(M.sem(p)));
  folha(`<h3>Dia fechado</h3>
    <div class="numeros"><div class="numero"><div class="v">${r.lancados}</div><div class="r">movimentos hoje</div></div>
    <div class="numero"><div class="v">${r.feitos}</div><div class="r">resolvidos</div></div>
    <div class="numero ${r.abertos ? 'alerta' : ''}"><div class="v">${r.abertos}</div><div class="r">ficam para amanhã</div></div></div>
    <p class="nota">Anotei: "${esc(texto)}"</p>
    ${pareceItem ? '<button id="virar" style="width:100%;margin-bottom:10px">Lançar isso como ' + esc(t.nome) + '</button>' : ''}
    <button class="leve" data-fechar style="width:100%">Fechar</button>`);
  $('#virar') && ($('#virar').onclick = () => { fechar(); confirmar(M.entender(texto, modelo, hoje())); });
  render();
}

function agendarAvisoParar() {
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  const [h, m] = String(modelo.parar?.hora || '18:30').split(':').map(Number);
  const alvo = new Date(); alvo.setHours(h, m, 0, 0);
  const falta = alvo - Date.now();
  if (falta <= 0 || falta > 14 * 3600e3) return;
  setTimeout(async () => {
    const reg = await navigator.serviceWorker?.ready.catch(() => null);
    const op = { body: modelo.parar.pergunta, icon: 'icones/icone-192.png', tag: 'parar' };
    reg ? reg.showNotification('Hora de parar', op) : new Notification('Hora de parar', op);
    render();
  }, falta);
}

function linkAgenda() {
  const [h, m] = String(modelo.parar?.hora || '18:30').split(':');
  const d = hoje().replace(/-/g, '');
  const fim = M.pad(+m + 5 >= 60 ? +h + 1 : +h) + M.pad((+m + 5) % 60);
  const p = new URLSearchParams({ action: 'TEMPLATE', text: 'Hora de parar (' + modelo.nome + ')', details: modelo.parar.pergunta + '\nAbra: ' + location.origin + location.pathname + '?modelo=' + modelo.id, dates: `${d}T${M.pad(h)}${M.pad(m)}00/${d}T${fim}00`, ctz: Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/Sao_Paulo', recur: 'RRULE:FREQ=DAILY' });
  return 'https://calendar.google.com/calendar/render?' + p.toString();
}

// ---------------- Perguntar à IA ----------------
function abrirIA() {
  const itens = repo.itens.filter(i => i.status !== 'arquivado');
  const montar = q => M.textoParaIA(modelo, itens, cfgAtual(), hoje(), q);
  folha(`<h3>Perguntar à IA</h3>
    <label class="campo"><span>Sua pergunta</span><input id="q" value="${esc(modelo.ia?.perguntaPadrao || '')}"></label>
    <label class="campo"><span>O que vai junto (já sem telefone, CPF e e-mail). Pode apagar o que quiser.</span><textarea id="txtia" style="min-height:200px"></textarea></label>
    <div class="ias">${M.IAS.map(i => `<button class="${i.id === 'gemini' ? '' : 'sec'}" data-ia="${i.id}">${esc(i.nome)}</button>`).join('')}</div>
    <p class="nota">Abre a IA grátis da sua conta com o texto pronto. No Gemini, o texto é copiado: é só colar.</p>
    <button class="leve" data-fechar style="width:100%">Fechar</button>`);
  const atualizar = () => { $('#txtia').value = montar($('#q').value); };
  atualizar(); $('#q').oninput = atualizar;
  document.querySelectorAll('[data-ia]').forEach(b => b.onclick = async () => {
    const ia = M.IAS.find(i => i.id === b.dataset.ia); const q = M.limparDados($('#txtia').value);
    repo.anotar('ia', ia.nome + ': ' + $('#q').value).catch(() => {});
    if (ia.copia) { await copiar(q); window.open(ia.url(q), '_blank', 'noopener'); }
    else window.open(ia.url(M.cortarParaLink(q)), '_blank', 'noopener');
  });
}

// ---------------- Ajustes ----------------
function abrirAjustes() {
  const cfg = cfgAtual();
  const plan = linkPlanilha();
  folha(`<h3>Ajustes</h3>
    ${(modelo.config || []).map(c => `<label class="campo"><span>${esc(c.rotulo)}</span><input data-cfg="${c.chave}" inputmode="decimal" value="${esc(cfg[c.chave] ?? '')}"></label>`).join('')}
    ${(modelo.config || []).length ? '<button id="salvarCfg" style="width:100%;margin-bottom:14px">Salvar ajustes</button>' : ''}
    <div class="links">
      <a href="${esc(linkAgenda())}" target="_blank" rel="noopener">⏰ Lembrete diário da "Hora de parar" na Agenda</a>
      ${'Notification' in window && Notification.permission !== 'granted' ? '<a href="#" id="notif">🔔 Avisar aqui às ' + esc(modelo.parar?.hora || '18:30') + ' (com o app aberto)</a>' : ''}
      ${plan ? `<a href="${esc(plan)}" target="_blank" rel="noopener">📄 Abrir minha planilha no Drive</a>` : ''}
      ${repo.modo === 'teste' && CFG.CLIENT_ID ? '<a href="#" id="irGoogle">🔐 Sair do teste e entrar com o Google</a>' : ''}
      ${repo.modo === 'teste' ? '<a href="#" id="zerar">↺ Recomeçar o teste</a>' : ''}
      <a href="#" id="instalar">📲 Como pôr na tela inicial</a>
      <a href="#" id="sair">${repo.modo === 'teste' ? '← Voltar ao início' : 'Sair da conta Google neste aparelho'}</a>
    </div>
    <p class="nota">Modelo: ${esc(modelo.nome)} · versão ${esc(VERSAO)}</p>
    <button class="leve" data-fechar style="width:100%">Fechar</button>`);
  $('#salvarCfg') && ($('#salvarCfg').onclick = () => { const v = {}; document.querySelectorAll('[data-cfg]').forEach(i => { v[i.dataset.cfg] = i.value.trim(); }); repo.salvarConfig(v).catch(e => aviso(e.message)); fechar(); render(); aviso('Ajustes salvos'); });
  $('#notif') && ($('#notif').onclick = async e => { e.preventDefault(); const p = await Notification.requestPermission(); aviso(p === 'granted' ? 'Combinado' : 'Sem permissão para avisar'); agendarAvisoParar(); fechar(); });
  $('#irGoogle') && ($('#irGoogle').onclick = e => { e.preventDefault(); fechar(); entrarGoogle(true); });
  $('#zerar') && ($('#zerar').onclick = e => { e.preventDefault(); repo.iniciar(M.exemplos(modelo, agora()), configPadrao()); ls.del('parar.teste'); fechar(); render(); });
  $('#instalar').onclick = e => { e.preventDefault(); folha(`<h3>Pôr na tela inicial</h3><p><b>Android (Chrome):</b> toque nos 3 pontinhos ⋮ e em <b>Adicionar à tela inicial</b> (ou <b>Instalar app</b>).</p><p><b>iPhone (Safari):</b> toque em <b>Compartilhar</b> ⬆️ e em <b>Adicionar à Tela de Início</b>.</p><button class="leve" data-fechar style="width:100%">Fechar</button>`); };
  $('#sair').onclick = e => { e.preventDefault(); if (repo.modo === 'google') sair(); ls.del('modo'); repo = null; fechar(); telaEntrada(); };
}

// ---------------- folha (janela de baixo) ----------------
function folha(html) {
  const c = $('#camada'); c.innerHTML = `<div class="folha" role="dialog" aria-modal="true">${html}</div>`; c.hidden = false;
  c.onclick = e => { if (e.target === c || e.target.closest('[data-fechar]')) fechar(); };
}
function fechar() { const c = $('#camada'); c.hidden = true; c.innerHTML = ''; }

window.addEventListener('focus', () => { if (repo) render(); });
iniciar();
