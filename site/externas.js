// Gera as páginas de Visão externa a partir do próprio painel, no navegador de quem edita.
// O painel roda num quadro isolado (sem acesso à sessão) e devolve só as partes externas.
(function () {
  const VERSAO = '1';
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  const AGENTE = `
window.addEventListener('message', function (ev) {
  if (ev.source !== parent || !ev.data || ev.data.tipo !== 'gerar') return;
  var d = ev.data;
  try {
    EMPS = d.emps; migrarCodigosAntigos();
    activeEmp = d.id; isWriter = false; isOwner = false; _CR = null; _CR_emp = d.id;
    var i = d.info || {};
    INFO_TAG = i.tag || ''; INFO_NOME = i.nomeComercial || ''; INFO_CLASSIF = i.classif || '';
    INFO_AREA = i.areaCons || ''; INFO_APTS = i.qtdApts || ''; INFO_SALAS = i.qtdSalas || ''; INFO_TIPO = i.tipoEdif || '';
    INFO_IMG = d.img || '';
    var limpar = function (h) {
      var e = document.createElement('div'); e.innerHTML = h;
      e.querySelectorAll('button').forEach(function (b) { b.remove(); });
      e.querySelectorAll('input,select,textarea').forEach(function (b) { b.disabled = true; });
      return e.innerHTML;
    };
    var p = buildExternoParts();
    parent.postMessage({ tipo: 'partes', id: d.id, info: limpar(p.info), crono: limpar(p.crono), entregas: limpar(p.entregas), nom: limpar(p.nom),
      css: Array.from(document.querySelectorAll('style')).map(function (s) { return s.textContent; }).join('\\n'),
      logo: (document.querySelector('.hdr-logo') || {}).src || '' }, '*');
  } catch (e) { parent.postMessage({ tipo: 'partes', id: d.id, erro: String(e && e.message || e) }, '*'); }
});
parent.postMessage({ tipo: 'pronto' }, '*');`;

  function montar(nome, dadosDe, r, dica) {
    const alternativa = r.crono.replace(r.entregas, '');
    return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(nome)} · Visão externa</title>
<style>${r.css}
html,body{background:var(--bg)}
.xw{max-width:1280px;margin:0 auto;padding:0 16px 40px}
.xh{display:flex;align-items:center;gap:14px;padding:14px 0;border-bottom:2px solid #e07820;flex-wrap:wrap}
.xh img{height:44px;width:auto;background:#fff;padding:5px 9px;box-sizing:content-box}
.xh h1{font-size:18px;font-weight:800;color:var(--t1);margin:0}
.xh .sub{font-size:11px;color:var(--t2);margin-top:2px}
.xt{display:flex;gap:2px;margin:14px 0 16px;border-bottom:1px solid var(--b1);overflow-x:auto}
.xt button{padding:8px 16px;font:600 12px 'Segoe UI',Arial,sans-serif;color:#aaa;background:none;border:1px solid transparent;border-bottom:none;border-radius:8px 8px 0 0;cursor:pointer;white-space:nowrap}
.xt button:hover{color:#e8e8e8;background:var(--s1)}
.xt button[aria-selected=true]{color:#e07820;background:var(--s1);border-color:var(--b1)}
.xp{overflow-x:auto}.xp[hidden]{display:none!important}
.xf{font-size:10px;color:var(--t2);text-align:right;margin-top:18px}
@media(max-width:700px){.xp div[style*="grid-template-columns:auto 1fr 1fr"]{grid-template-columns:1fr!important}}
</style></head><body>
<div class="xw">
  <div class="xh">
    ${r.logo ? `<img src="${esc(r.logo)}" alt="City Soluções Urbanas">` : ''}
    <div><h1>${esc(nome)}</h1><div class="sub">Visão externa · somente leitura · dados de ${esc(dadosDe)}</div></div>
  </div>
  <div class="xt" role="tablist">
    <button role="tab" data-t="info" aria-selected="true">📋 Informações</button>
    <button role="tab" data-t="crono" aria-selected="false">📅 Cronograma</button>
    <button role="tab" data-t="ent" aria-selected="false">📦 Entregas</button>
    <button role="tab" data-t="nom" aria-selected="false">🔤 Nomenclatura</button>
  </div>
  <div class="xp" id="p-info">${r.info}</div>
  <div class="xp" id="p-crono" hidden>${alternativa}</div>
  <div class="xp" id="p-ent" hidden>${r.entregas}</div>
  <div class="xp" id="p-nom" hidden>${r.nom}</div>
  <div class="xf">City Soluções Urbanas · Departamento de Projetos</div>
</div>
<script>
(function(){
  var bs=[].slice.call(document.querySelectorAll('.xt button'));
  bs.forEach(function(b){ b.addEventListener('click',function(){
    bs.forEach(function(x){ var on=x===b; x.setAttribute('aria-selected',on); document.getElementById('p-'+x.dataset.t).hidden=!on; });
  }); });
})();
${dica}
<\/script></body></html>`;
  }

  // Devolve partes(id) de cada obra a partir do HTML do painel
  function abrirGerador(htmlPainel) {
    return new Promise((resolve, reject) => {
      const q = document.createElement('iframe');
      q.setAttribute('sandbox', 'allow-scripts'); q.setAttribute('aria-hidden', 'true'); q.tabIndex = -1;
      q.style.cssText = 'position:fixed;left:-9999px;top:0;width:1400px;height:900px;border:0;visibility:hidden';
      const espera = {};
      const ouvir = ev => {
        if (ev.source !== q.contentWindow || !ev.data) return;
        if (ev.data.tipo === 'pronto') { clearTimeout(limite); resolve({ partes, fechar }); }
        if (ev.data.tipo === 'partes' && espera[ev.data.id]) { espera[ev.data.id](ev.data); delete espera[ev.data.id]; }
      };
      const fechar = () => { removeEventListener('message', ouvir); q.remove(); };
      const limite = setTimeout(() => { fechar(); reject(new Error('gerador não respondeu')); }, 20000);
      const partes = m => new Promise((ok, erro) => {
        const t = setTimeout(() => erro(new Error('tempo esgotado')), 15000);
        espera[m.id] = r => { clearTimeout(t); r.erro ? erro(new Error(r.erro)) : ok(r); };
        q.contentWindow.postMessage({ tipo: 'gerar', ...m }, '*');
      });
      addEventListener('message', ouvir);
      const k = htmlPainel.lastIndexOf('</body>');
      const agente = '<script>' + AGENTE + '<\/script>';
      // Gráficos e planilhas não entram na Visão externa: sem bibliotecas de fora
      q.srcdoc = (k < 0 ? htmlPainel + agente : htmlPainel.slice(0, k) + agente + htmlPainel.slice(k))
        .replace(/<script src=[^>]*><\/script>/g, '')
        .replace(/<head[^>]*>/i, m => m + '<script>window.claude={use:async function(){return null}};window.Chart=function(){this.destroy=this.update=function(){}};<\/script>');
      document.body.append(q);
    });
  }

  async function resumo(v) {
    const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(v)));
    return Array.from(new Uint8Array(h), b => b.toString(16).padStart(2, '0')).join('');
  }

  async function executar(sb) {
    const [docs, pag, ext] = await Promise.all([
      sb.from('documentos').select('caminho,dados,atualizado_em').or('caminho.like.obra/%,caminho.like.emp-info/%,caminho.like.emp-img/%'),
      sb.from('paginas').select('html,atualizado_em').eq('slug', 'controle-de-entregas').maybeSingle(),
      sb.from('externas').select('emp_id,impressao,ativa'),
    ]);
    if (docs.error || pag.error || ext.error || !pag.data) throw new Error('não foi possível ler os dados');
    const por = Object.fromEntries(docs.data.map(d => [d.caminho, d.dados]));
    const obras = Object.fromEntries(docs.data.filter(d => d.caminho.startsWith('obra/')).map(d => [d.caminho.slice(5), d.dados]));
    const ids = Object.keys(obras); if (!ids.length) return;
    const dadosDe = [pag.data, ...docs.data].map(d => d.atualizado_em).sort((a, b) => new Date(a) - new Date(b)).pop();
    const atual = Object.fromEntries(ext.data.map(e => [e.emp_id, e]));
    const hoje = new Date().toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' }); // atrasos mudam com o dia
    const fazer = [];
    for (const id of ids) {
      const bruto = por['emp-info/' + id] || {}, info = bruto.data || bruto, img = (por['emp-img/' + id] || {}).img || '';
      const impressao = await resumo([VERSAO, hoje, pag.data.atualizado_em, obras[id].obra, info, img]);
      if (!atual[id] || !atual[id].ativa || atual[id].impressao !== impressao) fazer.push({ id, info, img, impressao });
    }
    if (fazer.length) {
      const h = pag.data.html, i = h.indexOf('(function(){\n  var _tt'), f = i < 0 ? -1 : h.indexOf('<\/script>', i);
      const dica = f < 0 ? '' : h.slice(i, f);
      const g = await abrirGerador(h);
      try {
        for (const o of fazer) {
          const nome = obras[o.id].obra.nome || o.id;
          const r = await g.partes({ id: o.id, emps: JSON.parse(JSON.stringify({ [o.id]: obras[o.id].obra })), info: o.info, img: o.img });
          const { error } = await sb.rpc('publicar_externa', { p_emp: o.id, p_titulo: nome, p_html: montar(nome, obras[o.id].updatedAt || hoje, r, dica), p_impressao: o.impressao, p_dados_de: dadosDe });
          if (error) throw error;
        }
      } finally { g.fechar(); }
    }
    return fazer.length;
  }

  // Uma execução por vez; pedidos durante a execução viram mais uma no final
  let rodando = null, denovo = false;
  function atualizar(sb) {
    if (rodando) { denovo = true; return rodando; }
    rodando = (async () => { let r; do { denovo = false; r = await executar(sb); } while (denovo); return r; })().finally(() => { rodando = null; });
    return rodando;
  }
  const link = slug => new URL('visao-externa/?obra=' + encodeURIComponent(slug), document.baseURI).href;
  window.CityExternas = { atualizar, link };
})();
