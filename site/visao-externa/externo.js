// Página pública: mostra a Visão externa de uma obra. Não usa login e não tem como gravar nada.
(async function () {
  const aviso = document.getElementById('aviso'), cfg = window.CITY_CONFIG;
  const obra = new URLSearchParams(location.search).get('obra') || '';
  try {
    const r = await fetch(cfg.url + '/rest/v1/rpc/externa', { method: 'POST', headers: { apikey: cfg.chave, 'content-type': 'application/json' }, body: JSON.stringify({ p_slug: obra }) });
    if (!r.ok) throw new Error(r.status);
    const d = await r.json();
    if (!d) { aviso.textContent = 'Página não encontrada. Peça o link atualizado ao Departamento de Projetos.'; return; }
    let html = d.html;
    if (d.gantt) {
      const ajuste = '<style>.head,.foot,.tabs{display:none!important}.wrap{max-width:none!important;padding:10px 10px 12px!important}.g-scroll{max-height:calc(100vh - 210px)!important}</style>' +
        '<script>addEventListener("load",function(){var b=document.querySelector(".tab[data-t=gantt]");if(b)b.click();});<\/script>';
      const k = d.gantt.lastIndexOf('</body>');
      const g = k < 0 ? d.gantt + ajuste : d.gantt.slice(0, k) + ajuste + d.gantt.slice(k);
      const doc = new DOMParser().parseFromString(html, 'text/html'), alvo = doc.getElementById('p-crono');
      if (alvo) {
        const f = doc.createElement('iframe');
        f.title = 'Gantt completo'; f.setAttribute('srcdoc', g); f.setAttribute('sandbox', 'allow-scripts');
        f.setAttribute('style', 'display:block;width:100%;height:82vh;min-height:620px;border:1px solid var(--b1);border-radius:12px;background:#3C3E43;margin-bottom:18px');
        alvo.replaceChildren(f);
        html = '<!doctype html>' + doc.documentElement.outerHTML;
      }
    }
    document.title = d.titulo + ' · Visão externa';
    const q = document.getElementById('quadro'); q.srcdoc = html; q.hidden = false; aviso.hidden = true;
  } catch (e) { aviso.textContent = 'Não foi possível carregar agora. Tente de novo em alguns minutos.'; }
})();
