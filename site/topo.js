// Topo do Controle de Entregas: botões das edificações em cima e, abaixo, uma faixa com o nome e a
// imagem da obra selecionada (aba Informações). Roda dentro do painel, sem alterar o HTML dele.
window.CityTopo = (function () {
  const css = `
.hdr .hdr-logo,.hdr .hdr-l{display:none!important}
body .main,body .main>div[style*="max-width"]{max-width:none!important}
body .emp-bar{border-bottom:none}
body .hdr{position:relative;z-index:5;min-height:clamp(240px,21vw,420px);padding:14px 20px 18px;align-items:flex-end;align-content:flex-end;border-bottom:2px solid #e07820}
body .hdr.sem-img{min-height:84px;align-items:center}
.topo-img{position:absolute;inset:0;z-index:-2;background:#222 center 17%/cover no-repeat}
.hdr:not(.sem-img)::before{content:"";position:absolute;inset:0;z-index:-1;background:linear-gradient(to top,rgba(0,0,0,.85),rgba(0,0,0,.45) 25%,rgba(0,0,0,0) 50%)}
.topo-nome{font-size:28px;line-height:1.2;font-weight:700;color:#fff;margin:0;overflow-wrap:anywhere}
.hdr:not(.sem-img) .topo-nome{text-shadow:0 1px 6px rgba(0,0,0,.7)}
@media(max-width:700px){body .hdr:not(.sem-img){min-height:330px}.topo-nome{font-size:21px}}
@media print{.topo-img,.hdr::before{display:none!important}.hdr{min-height:0!important}.topo-nome{color:#000;text-shadow:none!important}}`;

  function agente() {
    const hdr = document.querySelector('.hdr'), barra = document.getElementById('emp-bar');
    if (!hdr || !barra || typeof renderEmpBar !== 'function') return;
    hdr.before(barra);
    const img = document.createElement('div'), nome = document.createElement('h1');
    img.className = 'topo-img'; nome.className = 'topo-nome';
    hdr.prepend(img); hdr.firstElementChild.nextElementSibling.prepend(nome); hdr.classList.add('sem-img');
    const obras = {}; // o que o banco informa de cada obra: { info, img }

    function desenhar() {
      const emp = EMPS[activeEmp], o = obras[activeEmp] || {};
      if (!emp) { nome.textContent = ''; img.style.backgroundImage = ''; hdr.classList.add('sem-img'); return; }
      const i = o.info || emp.info || {}, titulo = String(i.nomeComercial || '').trim() || emp.nome || '';
      nome.textContent = [String(i.tag || '').trim(), titulo].filter(Boolean).join(' - ');
      const ok = /^data:image\/[a-z+.-]+;base64,[A-Za-z0-9+/=]+$/i.test(o.img || '');
      img.style.backgroundImage = ok ? 'url("' + o.img + '")' : '';
      hdr.classList.toggle('sem-img', !ok);
    }
    // O próprio salvamento só volta como aviso um minuto depois (ver ponte.js); aqui a faixa muda na hora
    let ligado = false;
    function ligarSalvamentos() {
      if (ligado) return; ligado = true;
      const doc = db.doc;
      db.doc = function (caminho) {
        const d = doc.apply(this, arguments), m = /^emp-(info|img)\/(.+)$/.exec(caminho); if (!m) return d;
        const anotar = v => { const o = obras[m[2]]; if (!o) return; if (m[1] === 'info') o.info = v; else o.img = v.img || ''; desenhar(); };
        return Object.assign({}, d, {
          set: async v => { const r = await d.set(v); anotar(v || {}); return r; },
          delete: async () => { const r = await d.delete(); anotar({}); return r; },
        });
      };
    }
    // Acompanha a obra selecionada, inclusive o que outra pessoa salvar
    function acompanhar(id) {
      if (!db || !id || !EMPS[id] || obras[id]) return;
      ligarSalvamentos(); const o = obras[id] = {};
      const ouvir = (caminho, fn) => { try { db.doc(caminho).onSnapshot(s => { fn(s.exists ? s.data() || {} : {}); if (id === activeEmp) desenhar(); }); } catch (e) {} };
      ouvir('emp-info/' + id, d => { o.info = d.data || d; });
      ouvir('emp-img/' + id, d => { o.img = d.img || ''; });
    }
    const original = renderEmpBar;
    window.renderEmpBar = function () { const r = original.apply(this, arguments); acompanhar(activeEmp); desenhar(); return r; };
    acompanhar(activeEmp); desenhar();
  }
  return { inicio: '<style>' + css + '</style>', fim: '<script>(' + agente + ')();<\/script>' };
})();
