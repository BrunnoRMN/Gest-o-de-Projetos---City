(function () {
  const $ = id => document.getElementById(id);
  const cfg = window.CITY_CONFIG;
  const cria = (tag, props, ...filhos) => {
    const e = Object.assign(document.createElement(tag), props || {});
    e.append(...filhos.filter(f => f !== null && f !== undefined));
    return e;
  };
  const PAPEIS = { admin: 'Administrador', gerente: 'Gerente', editor: 'Editor', leitor: 'Leitor' };
  const LS_PAINEL = 'city_dash_v2'; // cópia local que o painel guarda no navegador
  if (!/^https?:/.test(cfg.url)) {
    $('entrada').hidden = false; $('l-msg').textContent = 'Sistema ainda não configurado (config.js).';
    $('f-login').querySelector('button').disabled = true; $('f-login').onsubmit = e => e.preventDefault();
    return;
  }
  // sessionStorage: ao fechar o navegador, é preciso entrar de novo
  const sb = supabase.createClient(cfg.url, cfg.chave, { auth: { storage: window.sessionStorage, detectSessionInUrl: false } });
  let perfil = null, paginas = [], externas = [], ponte = null, aberta = null, vez = 0;

  // ---------- Versão do site ----------
  // O navegador guarda os arquivos por alguns minutos. Sem esta conferência, uma tela antiga
  // poderia trabalhar com o banco já atualizado e mostrar o painel vazio.
  const versao = document.querySelector('meta[name=versao]').content;
  async function versaoNova() {
    if (versao === 'local') return false;
    try { const r = await fetch('versao.txt?' + Date.now(), { cache: 'no-store' }); const v = (await r.text()).trim(); return r.ok && /^[0-9a-f]{7,40}$/.test(v) && v !== versao ? v : false; } catch (e) { return false; }
  }
  async function atualizarSite(v) {
    if (sessionStorage.getItem('versao_tentada') === v) return false; // publicação ainda se espalhando: não entra em laço
    sessionStorage.setItem('versao_tentada', v);
    await fetch(location.pathname, { cache: 'reload' }).catch(() => {});
    location.reload(); return true;
  }
  async function avisarVersao() { if (await versaoNova()) $('novidade').hidden = false; }
  $('b-novidade').onclick = async () => {
    if (ponte && ponte.temPendencia()) { $('b-novidade').textContent = 'Salvando… tente de novo em instantes'; return; }
    sessionStorage.removeItem('versao_tentada'); const v = await versaoNova(); if (v) atualizarSite(v); else $('novidade').hidden = true;
  };
  setInterval(avisarVersao, 5 * 60000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) avisarVersao(); });

  // ---------- Entrada ----------
  function mostrarLogin(msg) {
    localStorage.removeItem(LS_PAINEL);
    $('sistema').hidden = true; $('entrada').hidden = false;
    $('f-login').hidden = false; $('f-senha').hidden = true;
    $('l-msg').textContent = msg || ''; $('l-senha').value = '';
  }
  async function entrar() {
    const { data: { user } } = await sb.auth.getUser();
    if (!user) return mostrarLogin();
    const { data, error } = await sb.from('perfis').select('*').eq('user_id', user.id).maybeSingle();
    if (error) return mostrarLogin('Sem conexão com o servidor. Tente de novo.');
    if (!data || !data.ativo) { await sb.auth.signOut({ scope: 'local' }); return mostrarLogin('Seu acesso não está liberado. Fale com o administrador.'); }
    perfil = data;
    if (perfil.trocar_senha) { await sb.auth.signOut({ scope: 'local' }); return mostrarLogin('Para entrar, abra o convite que você recebeu e crie sua senha.'); }
    $('entrada').hidden = true; $('sistema').hidden = false;
    $('quem').textContent = (perfil.nome || perfil.email) + ' · ' + PAPEIS[perfil.papel];
    await carregarMenu(); rota();
  }
  $('f-login').onsubmit = async e => {
    e.preventDefault();
    const b = e.submitter || $('f-login').querySelector('button'); b.disabled = true; $('l-msg').textContent = '';
    const { error } = await sb.auth.signInWithPassword({ email: $('l-email').value.trim(), password: $('l-senha').value });
    b.disabled = false;
    if (error) {
      $('l-msg').textContent = error.status === 400 ? 'E-mail ou senha incorretos.'
        : error.status === 429 ? 'Muitas tentativas. Aguarde alguns minutos.' : 'Sem conexão com o servidor. Tente de novo.';
      return;
    }
    entrar();
  };
  // Convite: o link traz um código que vale uma vez, por 7 dias
  const codigoDoLink = () => (location.hash.match(/^#convite=([0-9a-f]{64})$/) || [])[1];
  async function abrirConvite(codigo) {
    await sb.auth.signOut({ scope: 'local' });
    let c; try { c = await funcao({ acao: 'ver_convite', codigo }); } catch (e) { history.replaceState(null, '', location.pathname); return mostrarLogin(e.message); }
    $('sistema').hidden = true; $('entrada').hidden = false; $('f-login').hidden = true; $('f-senha').hidden = false;
    $('s-email').value = c.email; $('s-quem').textContent = (c.nome ? c.nome + ', você' : 'Você') + ' vai entrar com o e-mail ' + c.email + '.'; $('s-1').focus();
  }
  $('f-senha').onsubmit = async e => {
    e.preventDefault();
    const n = $('s-1').value, m = $('s-msg'), b = $('f-senha').querySelector('button'); m.textContent = '';
    if (n !== $('s-2').value) { m.textContent = 'As senhas não são iguais.'; return; }
    if (n.length < 10) { m.textContent = 'Use ao menos 10 caracteres.'; return; }
    b.disabled = true;
    try {
      const { email } = await funcao({ acao: 'aceitar_convite', codigo: codigoDoLink(), senha: n });
      history.replaceState(null, '', location.pathname); $('s-1').value = $('s-2').value = '';
      const { error } = await sb.auth.signInWithPassword({ email, password: n });
      if (error) mostrarLogin('Senha criada. Entre com seu e-mail e a senha nova.'); else await entrar();
    } catch (x) { m.textContent = x.message; }
    b.disabled = false;
  };
  $('sair').onclick = async () => {
    if (ponte && ponte.temPendencia() && !confirm('Há alterações que ainda não foram salvas. Sair mesmo assim?')) return;
    await fechar(); await sb.auth.signOut({ scope: 'local' }); location.hash = ''; location.reload();
  };
  sb.auth.onAuthStateChange(ev => { if (ev === 'SIGNED_OUT' && !$('sistema').hidden) fechar().then(() => mostrarLogin('Sua sessão terminou. Entre de novo.')); });

  // ---------- Menu e dashboards ----------
  const eCrono = p => p.grupo === 'Cronogramas', veTudo = p => p.papel === 'admin' || p.papel === 'gerente', veCronos = () => veTudo(perfil) || !!perfil.coordenador;
  async function carregarMenu() {
    const { data } = await sb.from('paginas').select('slug,titulo,grupo,ordem,origem_url,somente_admin').order('ordem').order('slug');
    paginas = data || [];
    // Os cronogramas ficam juntos num painel só, com uma aba por obra
    const itens = paginas.filter(p => !eCrono(p)).map(p => cria('a', { href: '#' + p.slug, textContent: p.titulo }));
    if (veCronos()) itens.push(cria('a', { href: '#cronogramas', textContent: 'Cronogramas' }));
    if (veTudo(perfil)) itens.push(cria('a', { href: '#visao-externa', textContent: 'Visão Externa' }));
    if (perfil.papel === 'admin') itens.push(cria('a', { href: '#administracao', textContent: 'Administração' }));
    $('menu').replaceChildren(...(itens.length > 1 ? itens : []));
  }
  function estado(s) {
    const e = $('estado'); e.className = s.falhou ? 'erro' : '';
    if (!s.pendentes && !s.falhou) agendarExternas(4000);
    e.textContent = s.falhou ? '⚠ A última alteração não foi salva no servidor' : s.pendentes ? 'Salvando…' : 'Salvo no servidor';
  }
  // Páginas de Visão externa: refeitas alguns segundos depois de cada salvamento
  let tExt = 0;
  async function lerExternas() {
    const { data } = await sb.from('externas').select('emp_id,slug,titulo,atualizado_em').eq('ativa', true).neq('impressao', '').order('titulo');
    externas = data || []; window.__ligarExternas && window.__ligarExternas();
  }
  function agendarExternas(espera) {
    clearTimeout(tExt); if (!['admin', 'editor'].includes(perfil.papel)) return;
    tExt = setTimeout(async () => { try { await CityExternas.atualizar(sb); await lerExternas(); } catch (e) { console.warn('Visão externa não atualizada:', e.message); } }, espera);
  }
  async function fechar() {
    $('quadro').hidden = true; $('quadro').removeAttribute('srcdoc'); $('estado').textContent = '';
    localStorage.removeItem(LS_PAINEL);
    window.__ligarExternas = null;
    const p = ponte; ponte = null; aberta = null; if (p) await p.encerrar();
  }
  async function rota() {
    if (!perfil || $('sistema').hidden) return;
    let alvo = location.hash.slice(1);
    if (alvo === aberta && alvo) return;
    const admin_ = perfil.papel === 'admin', pedeCrono = alvo === 'cronogramas' || alvo.startsWith('cronograma-');
    const daCasa = (admin_ && alvo === 'administracao') || (veTudo(perfil) && alvo === 'visao-externa') || (veCronos() && pedeCrono);
    if (!daCasa && !paginas.some(p => p.slug === alvo)) alvo = paginas[0] ? paginas[0].slug : (perfil.papel === 'admin' ? 'administracao' : '');
    if (ponte && ponte.temPendencia() && !confirm('Há alterações que ainda não foram salvas. Trocar de página mesmo assim?')) {
      history.replaceState(null, '', '#' + aberta); return;
    }
    const n = ++vez;
    await fechar();
    $('vazio').hidden = true; $('admin').hidden = true; $('abas').hidden = true;
    document.querySelectorAll('#menu a').forEach(a => { if (a.hash === '#' + (pedeCrono && daCasa ? 'cronogramas' : alvo)) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
    if (!alvo) { $('vazio').hidden = false; $('vazio').textContent = 'Nenhum dashboard publicado ainda.'; return; }
    if (alvo === 'administracao' || alvo === 'visao-externa') { if (daCasa) { aberta = alvo; $('admin').hidden = false; $('admin').replaceChildren(); if (alvo === 'visao-externa') telaExterna(); else admin(); } return; }
    if (daCasa && pedeCrono) {
      const escolhida = await abrirCronogramas(alvo, n); if (n !== vez) return;
      aberta = alvo; if (!escolhida) return;
      alvo = escolhida; aberta = alvo; history.replaceState(null, '', '#' + alvo);
    }
    const { data, error } = await sb.from('paginas').select('html').eq('slug', alvo).maybeSingle();
    if (n !== vez) return;
    if (error || !data) { $('vazio').hidden = false; $('vazio').textContent = 'Não foi possível abrir este dashboard. Atualize a página ou entre de novo.'; return; }
    aberta = alvo;
    ponte = CityPonte.criarPonte(sb, perfil, estado);
    window.__cityClaude = ponte.claude;
    // O dashboard roda num quadro da mesma origem e encontra window.claude pronto, como no Claude
    // Só administrador e coordenador abrem os cronogramas; para os demais, os atalhos para eles somem do painel
    const inicio = '<script>window.claude=parent.__cityClaude;<\/script>' +
      (veCronos() ? '' : '<style>a[href^="https://claude.ai/"],a[href^="#cronograma"]{display:none!important}</style>');
    const topo = alvo === 'controle-de-entregas' ? CityTopo
      : pedeCrono ? { inicio: '<style>.wrap{max-width:none!important}.head .brand{display:none!important}@media(min-width:900px){.head{grid-template-columns:minmax(0,1fr) auto!important}}</style>', fim: '' } // a logo já está no menu
      : { inicio: '', fim: '' };
    // Os botões "Visão externa" e "Copiar link" do painel passam a usar as páginas deste site
    const fim = '<script>if(typeof EXT_LINKS==="object"&&typeof atualizarBotoesExterno==="function")parent.__externasNoPainel(EXT_LINKS,atualizarBotoesExterno);<\/script>';
    window.__externasNoPainel = (links, redesenhar) => {
      window.__ligarExternas = () => {
        Object.keys(links).forEach(k => delete links[k]);
        externas.forEach(x => { links[x.emp_id] = CityExternas.link(x.slug); });
        try { redesenhar(); } catch (e) {}
      };
      window.__ligarExternas();
    };
    const corpo = data.html.replace(/<head[^>]*>/i, m => m + inicio).replace(/<\/head>/i, m => topo.inicio + m), k = corpo.lastIndexOf('</body>');
    const html = k < 0 ? corpo + fim + topo.fim : corpo.slice(0, k) + fim + topo.fim + corpo.slice(k);
    const q = $('quadro');
    q.onload = () => { try { q.contentDocument.addEventListener('click', interceptar, true); } catch (e) {} };
    if (alvo === 'controle-de-entregas' && perfil.papel !== 'admin') {
      const { count } = await sb.from('documentos').select('caminho', { count: 'exact', head: true }).like('caminho', 'obra/%');
      if (n !== vez) return;
      if (count === 0) { $('vazio').hidden = false; $('vazio').textContent = 'Nenhuma obra liberada para a sua equipe ainda. Fale com o administrador.'; return; }
    }
    q.srcdoc = html; q.hidden = false;
    if (alvo === 'controle-de-entregas') { lerExternas(); agendarExternas(3000); }
  }
  // Links entre dashboards (antes apontavam para claude.ai) abrem aqui dentro
  function interceptar(ev) {
    const a = ev.target.closest && ev.target.closest('a[href]'); if (!a) return;
    const p = paginas.find(x => (x.origem_url && a.href === x.origem_url) || a.getAttribute('href') === '#' + x.slug);
    if (p) { ev.preventDefault(); ev.stopPropagation(); location.hash = p.slug; }
  }
  addEventListener('hashchange', () => { const c = codigoDoLink(); if (c) { fechar().then(() => abrirConvite(c)); } else rota(); });
  addEventListener('beforeunload', e => { if (ponte && ponte.temPendencia()) e.preventDefault(); });

  // ---------- Administração ----------
  async function funcao(corpo) {
    const { data, error } = await sb.functions.invoke('usuarios', { body: corpo });
    if (!error) return data;
    let m = 'Falha de conexão'; try { m = (await error.context.json()).erro || m; } catch (e) {}
    throw new Error(m);
  }
  function baixar(nome, texto) {
    const a = cria('a', { href: URL.createObjectURL(new Blob([texto], { type: 'application/json' })), download: nome });
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }
  const dt = s => new Date(s).toLocaleString('pt-BR');

  const tab = (cols, corpo) => cria('div', { className: 'rolar' }, cria('table', {}, cria('thead', {}, cria('tr', {}, ...cols.map(c => cria('th', { textContent: c })))), corpo));

  // ---------- Cronogramas: uma aba por obra (coordenador lê; administrador cria e troca) ----------
  const apelido = t => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const hojeISO = () => new Date().toLocaleDateString('sv-SE');
  async function lerCronogramas() {
    const [, { data, error }] = await Promise.all([carregarMenu(), sb.rpc('cronogramas')]);
    if (error || !data) throw new Error('Não foi possível ler os cronogramas.');
    const usadas = new Set();
    const obras = data.map(o => {
      const id = o.id, doc = o.dados ? { dados: o.dados, versao: o.versao } : null, url = doc && doc.dados.url;
      const pagina = url && paginas.find(p => eCrono(p) && (p.origem_url === url || '#' + p.slug === url)) || null;
      if (pagina) usadas.add(pagina.slug);
      return { id, nome: o.nome || id, doc, pagina, ancora: pagina ? pagina.slug : 'cronograma-obra-' + id };
    });
    // Cronograma publicado que não está ligado a nenhuma obra continua acessível
    const soltos = paginas.filter(p => eCrono(p) && !usadas.has(p.slug)).map(p => ({ id: null, nome: p.titulo.replace(/^Cronograma\s+/i, ''), doc: null, pagina: p, ancora: p.slug }));
    return { abas: obras.filter(o => o.doc || o.pagina).concat(soltos), semCrono: obras.filter(o => !o.doc && !o.pagina) };
  }
  async function salvarCrono(o, campos) {
    const { data, error } = await sb.rpc('salvar_documento', { p_caminho: 'crono/' + o.id, p_dados: { ...(o.doc ? o.doc.dados : {}), obra: o.nome, ...campos }, p_versao: o.doc ? o.doc.versao : 0 });
    if (error) throw error; if (!data[0].ok) throw new Error('Outra pessoa alterou este cronograma agora. Atualize a página e tente de novo.');
  }
  // Guarda o arquivo e liga à obra: o painel e a Visão externa passam a mostrar este cronograma
  async function guardarArquivo(o, arquivo) {
    const html = await arquivo.text();
    if (!/<html[\s>]/i.test(html)) throw new Error('Este arquivo não é o cronograma em HTML.');
    let slug = o.pagina && o.pagina.slug;
    if (slug) { const { data, error } = await sb.from('paginas').update({ html }).eq('slug', slug).select('slug'); if (error || !data.length) throw error || new Error('Não foi possível gravar.'); }
    else {
      slug = 'cronograma-' + apelido(o.nome); if (paginas.some(p => p.slug === slug) || slug.startsWith('cronograma-obra-')) slug += '-' + Date.now().toString(36);
      const { error } = await sb.from('paginas').insert({ slug, titulo: 'Cronograma ' + o.nome, grupo: 'Cronogramas', html }); if (error) throw error;
    }
    if (o.id) await salvarCrono(o, { status: 'publicado', publicadoEm: hojeISO(), url: o.pagina && o.doc && o.doc.dados.url || '#' + slug });
    return slug;
  }
  const irPara = h => { aberta = null; if (location.hash === '#' + h) rota(); else location.hash = h; };
  function botaoArquivo(o, texto, classe) {
    const arq = cria('input', { type: 'file', accept: '.html', hidden: true, onchange: async () => {
      const f = arq.files[0]; arq.value = ''; if (!f) return;
      if (o.pagina && !confirm('Substituir o cronograma de ' + o.nome + ' por este arquivo? A versão atual fica no histórico.')) return;
      b.disabled = true; try { irPara(await guardarArquivo(o, f)); } catch (e) { alert('Não foi possível guardar: ' + e.message); } b.disabled = false;
    } });
    const b = cria('button', { className: classe || '', type: 'button', textContent: texto, onclick: () => arq.click() });
    return cria('span', {}, arq, b);
  }
  // Mostra as abas; devolve o endereço da página a abrir, ou nada quando a própria tela já basta
  async function abrirCronogramas(alvo, n) {
    let c; try { c = await lerCronogramas(); } catch (e) { if (n === vez) { $('vazio').hidden = false; $('vazio').textContent = e.message; } return; }
    if (n !== vez) return;
    document.querySelector('#menu a[href="#cronogramas"]')?.setAttribute('aria-current', 'page');
    const chefe = perfil.papel === 'admin', nova = chefe && (alvo === 'cronograma-novo' || !c.abas.length);
    if (!chefe && !c.abas.length) { $('vazio').hidden = false; $('vazio').textContent = 'Nenhum cronograma publicado ainda.'; return; }
    const atual = nova ? null : c.abas.find(o => o.ancora === alvo || 'cronograma-obra-' + o.id === alvo) || c.abas[0];
    const marcar = (a, sim) => { if (sim) a.setAttribute('aria-current', 'page'); return a; };
    $('abas').replaceChildren(...c.abas.map(o => marcar(cria('a', { href: '#' + o.ancora, textContent: o.nome + (o.pagina ? '' : ' (em preparação)') }), o === atual)),
      ...(chefe ? [marcar(cria('a', { className: 'nova', href: '#cronograma-novo', textContent: '+ Novo cronograma' }), nova)] : []),
      ...(chefe && atual && atual.pagina ? [cria('span', { className: 'direita' }, botaoArquivo(atual, 'Atualizar arquivo'))] : []));
    $('abas').hidden = false;
    if (atual && atual.pagina) return atual.pagina.slug;
    $('admin').hidden = false;
    const passos = 'Envie o arquivo .mpp da obra ao Claude, no chat do projeto. Ele monta o cronograma no padrão das outras obras e devolve o arquivo para carregar aqui.';
    if (atual) {
      const d = atual.doc.dados, br = x => x ? x.split('-').reverse().join('/') : 'não informado';
      $('admin').replaceChildren(cria('div', {}, cria('h2', { textContent: 'Cronograma ' + atual.nome + ': em preparação' }),
        cria('p', { textContent: 'Recebimento da base de arquitetura: ' + br(d.recebimento) + ' · Kickoff: ' + br(d.kickoff) }), ...(!chefe ? [] : [cria('p', { textContent: passos }),
        cria('div', { className: 'linha' }, botaoArquivo(atual, 'Carregar cronograma (.html)', 'pri'),
          cria('button', { className: 'risco', type: 'button', textContent: 'Cancelar', onclick: async () => {
            if (!confirm('Cancelar o cronograma de ' + atual.nome + '?')) return;
            const { error } = await sb.from('documentos').delete().eq('caminho', 'crono/' + atual.id); if (error) alert(error.message); else irPara('cronogramas');
          } }))])));
      return;
    }
    const aviso = cria('div', { hidden: true, className: 'aviso' });
    const obra = cria('select', { required: true }, ...c.semCrono.map(o => cria('option', { value: o.id, textContent: o.nome })));
    const receb = cria('input', { type: 'date' }), kick = cria('input', { type: 'date' }), arq = cria('input', { type: 'file', accept: '.html' });
    const form = cria('form', { className: 'linha', onsubmit: async e => {
      e.preventDefault(); const b = e.submitter; if (b) b.disabled = true;
      const o = c.semCrono.find(x => x.id === obra.value);
      try {
        const campos = { status: 'solicitado', recebimento: receb.value, kickoff: kick.value, base: '', arquivo: '', obs: '', solicitadoEm: hojeISO(), solicitadoPor: perfil.nome || perfil.email };
        if (arq.files[0]) { o.doc = { dados: campos, versao: 0 }; irPara(await guardarArquivo(o, arq.files[0])); }
        else { await salvarCrono(o, campos); irPara('cronograma-obra-' + o.id); }
      } catch (x) { aviso.hidden = false; aviso.textContent = 'Não foi possível criar: ' + x.message; if (b) b.disabled = false; }
    } }, cria('label', {}, 'Obra', obra), cria('label', {}, 'Recebimento da base de arquitetura', receb), cria('label', {}, 'Kickoff dos projetos', kick),
      cria('label', {}, 'Arquivo .html, se já tiver', arq), cria('button', { className: 'pri', textContent: 'Criar cronograma' }));
    $('admin').replaceChildren(cria('div', {}, cria('h2', { textContent: 'Novo cronograma' }),
      ...(c.semCrono.length ? [cria('p', { textContent: passos }), aviso, form]
        : [cria('p', { textContent: 'Todas as obras já têm cronograma. Para uma obra nova, crie antes a edificação no Controle de Entregas, em "+ Nova edificação".' })])));
  }

  // Um site por obra, aberto sem login
  async function telaExterna() {
    const corpo = cria('tbody'), aviso = cria('div', { className: 'aviso', textContent: 'Preparando as páginas…' });
    $('admin').replaceChildren(cria('div', {}, cria('h2', { textContent: 'Visão Externa' }),
      cria('p', { textContent: 'Um site por obra, só para leitura e sem login: quem tem o link, abre. Atualiza sozinho quando o Controle de Entregas é salvo.' }), aviso, tab(['Obra', 'Atualizada em', 'Link', ''], corpo)));
    let falhou = false; if (perfil.papel === 'admin') try { await CityExternas.atualizar(sb); } catch (e) { falhou = true; }
    await lerExternas();
    corpo.replaceChildren(...externas.map(x => {
      const url = CityExternas.link(x.slug);
      const b = cria('button', { textContent: 'Copiar link', onclick: async () => { await navigator.clipboard.writeText(url); b.textContent = 'Copiado'; setTimeout(() => { b.textContent = 'Copiar link'; }, 2000); } });
      return cria('tr', {}, cria('td', { textContent: x.titulo }), cria('td', { textContent: dt(x.atualizado_em) }), cria('td', {}, cria('a', { href: url, target: '_blank', rel: 'noopener', textContent: url.replace(/^https?:\/\//, '') })), cria('td', {}, b));
    }));
    aviso.hidden = !falhou && externas.length > 0;
    aviso.textContent = falhou ? 'Não foi possível atualizar as páginas agora. Recarregue para tentar de novo.' : 'Nenhuma obra cadastrada ainda.';
  }

  function admin() {
    const avisoP = cria('div', { hidden: true }), corpoP = cria('tbody');
    const avisar = (el, ...c) => { el.className = 'aviso'; el.hidden = false; el.replaceChildren(...c); };
    const mostrarConvite = (nome, email, codigo) => {
      const link = location.origin + location.pathname + '#convite=' + codigo;
      const texto = 'Olá' + (nome ? ', ' + nome : '') + '!\n\nVocê foi convidado para o sistema de Gestão de Projetos da City.\n\nAbra o link abaixo e crie sua senha:\n' + link + '\n\nSeu usuário é o e-mail ' + email + '. O link vale por 7 dias e só pode ser usado uma vez.';
      const b = cria('button', { className: 'pri', type: 'button', textContent: 'Copiar convite', onclick: async () => { await navigator.clipboard.writeText(texto); b.textContent = 'Copiado'; setTimeout(() => { b.textContent = 'Copiar convite'; }, 2000); } });
      const m = cria('a', { className: 'botao', href: 'mailto:' + encodeURIComponent(email) + '?subject=' + encodeURIComponent('Convite: Gestão de Projetos City') + '&body=' + encodeURIComponent(texto.replace(/\n/g, '\r\n')), textContent: 'Enviar por e-mail' });
      avisar(avisoP, 'Convite de ' + email + ' pronto. Envie agora: o link não aparece de novo.', cria('br'), cria('code', { textContent: link }), cria('div', { className: 'linha' }, b, m));
    };

    let equipes = [];
    const opcoesEquipe = atual => [cria('option', { value: '', textContent: 'Sem equipe (não vê obras)', selected: !atual }),
      ...equipes.map(q => cria('option', { value: q.id, textContent: q.nome, selected: q.id === atual }))];
    async function listarPessoas() {
      const { data, error } = await sb.from('perfis').select('*').order('email');
      if (error) return avisar(avisoP, 'Erro ao listar: ' + error.message);
      const mudar = async (p, campos) => { const { error } = await sb.from('perfis').update(campos).eq('user_id', p.user_id); if (error) avisar(avisoP, error.message); listarPessoas(); };
      corpoP.replaceChildren(...data.map(p => {
        const eu = p.user_id === perfil.user_id;
        const sel = cria('select', { disabled: eu, ariaLabel: 'Papel de ' + p.email, onchange: () => mudar(p, { papel: sel.value }) },
          ...Object.entries(PAPEIS).map(([v, t]) => cria('option', { value: v, textContent: t, selected: v === p.papel })));
        const equipe = veTudo(p) ? 'Todas as obras'
          : cria('select', { ariaLabel: 'Equipe de ' + p.email, onchange: () => mudar(p, { equipe_id: equipe.value ? +equipe.value : null }) }, ...opcoesEquipe(p.equipe_id));
        const coord = cria('input', { type: 'checkbox', checked: !!p.coordenador, ariaLabel: 'Coordenador: ' + p.email, title: 'Coordenador: vê os cronogramas de todas as obras', onchange: () => mudar(p, { coordenador: coord.checked }) });
        const acoes = eu ? ['(você)'] : [
          cria('button', { textContent: p.ativo ? 'Bloquear' : 'Liberar', onclick: () => mudar(p, { ativo: !p.ativo }) }), ' ',
          cria('button', { textContent: 'Novo convite', onclick: async () => { if (!p.trocar_senha && !confirm('A senha atual de ' + p.email + ' deixa de funcionar e a pessoa cria outra pelo convite. Continuar?')) return; try { mostrarConvite(p.nome, p.email, (await funcao({ acao: 'convidar', user_id: p.user_id })).codigo); } catch (e) { avisar(avisoP, e.message); } listarPessoas(); } }), ' ',
          cria('button', { className: 'risco', textContent: 'Remover', onclick: async () => { if (!confirm('Remover o acesso de ' + p.email + '?')) return; try { await funcao({ acao: 'remover', user_id: p.user_id }); } catch (e) { avisar(avisoP, e.message); } listarPessoas(); } })];
        return cria('tr', {}, cria('td', { textContent: p.nome }), cria('td', { textContent: p.email }), cria('td', {}, sel), cria('td', {}, equipe),
          cria('td', {}, veTudo(p) ? 'Vê' : coord), cria('td', { textContent: !p.ativo ? 'Bloqueado' : p.trocar_senha ? 'Convite pendente' : 'Ativo' }), cria('td', {}, ...acoes));
      }));
    }
    const nome = cria('input', { required: true }), email = cria('input', { type: 'email', required: true });
    const equipeN = cria('select');
    const papel = cria('select', {}, ...['leitor', 'editor', 'gerente', 'admin'].map(v => cria('option', { value: v, textContent: PAPEIS[v] })));
    const novo = cria('form', { className: 'linha', onsubmit: async e => {
      e.preventDefault(); const b = e.submitter; if (b) b.disabled = true;
      try { const em = email.value.trim().toLowerCase(), r = await funcao({ acao: 'criar', nome: nome.value, email: em, papel: papel.value === 'gerente' ? 'leitor' : papel.value, equipe_id: !veTudo({ papel: papel.value }) && equipeN.value ? +equipeN.value : null });
        if (papel.value === 'gerente') { const { error } = await sb.from('perfis').update({ papel: 'gerente' }).eq('email', em); if (error) throw error; }
        mostrarConvite(nome.value.trim(), em, r.codigo); novo.reset(); listarPessoas(); }
      catch (x) { avisar(avisoP, x.message); }
      if (b) b.disabled = false;
    } }, cria('label', {}, 'Nome', nome), cria('label', {}, 'E-mail', email), cria('label', {}, 'Papel', papel), cria('label', {}, 'Equipe', equipeN), cria('button', { className: 'pri', textContent: 'Criar convite' }));

    // Equipes
    const avisoQ = cria('div', { hidden: true }), corpoQ = cria('tbody');
    async function listarEquipes() {
      const [q, v, o] = await Promise.all([sb.from('equipes').select('*').order('nome'), sb.from('equipe_obras').select('*'),
        sb.from('documentos').select('caminho,nome:dados->obra->>nome').like('caminho', 'obra/%').order('ordem')]);
      const err = q.error || v.error || o.error; if (err) return avisar(avisoQ, 'Erro ao listar: ' + err.message);
      equipes = q.data;
      const obras = o.data.map(x => ({ id: x.caminho.slice(5), nome: x.nome || x.caminho.slice(5) }));
      corpoQ.replaceChildren(...equipes.map(e => cria('tr', {}, cria('td', { textContent: e.nome }),
        cria('td', { className: 'obras' }, ...obras.map(b => {
          const cx = cria('input', { type: 'checkbox', checked: v.data.some(x => x.equipe_id === e.id && x.emp_id === b.id), onchange: async () => {
            const r = cx.checked ? await sb.from('equipe_obras').insert({ equipe_id: e.id, emp_id: b.id })
              : await sb.from('equipe_obras').delete().eq('equipe_id', e.id).eq('emp_id', b.id);
            if (r.error) avisar(avisoQ, r.error.message); listarEquipes();
          } });
          return cria('label', {}, cx, ' ' + b.nome);
        })),
        cria('td', {}, cria('button', { className: 'risco', textContent: 'Remover', onclick: async () => {
          if (!confirm('Remover a equipe "' + e.nome + '"? As pessoas dela ficam sem acesso às obras.')) return;
          const { error } = await sb.from('equipes').delete().eq('id', e.id); if (error) avisar(avisoQ, error.message); listarEquipes();
        } })))));
      const soltas = obras.filter(b => !v.data.some(x => x.emp_id === b.id)).map(b => b.nome);
      if (soltas.length && equipes.length) avisar(avisoQ, 'Sem equipe, só o administrador vê: ' + soltas.join(', ') + '.'); else avisoQ.hidden = true;
      const sel = equipeN.value; equipeN.replaceChildren(...opcoesEquipe(+sel || null));
      listarPessoas();
    }
    const nomeQ = cria('input', { required: true, placeholder: 'Equipe Nayda' });
    const novaQ = cria('form', { className: 'linha', onsubmit: async e => {
      e.preventDefault(); const { error } = await sb.from('equipes').insert({ nome: nomeQ.value.trim() });
      if (error) return avisar(avisoQ, error.code === '23505' ? 'Já existe uma equipe com esse nome.' : error.message);
      novaQ.reset(); listarEquipes();
    } }, cria('label', {}, 'Nome da equipe', nomeQ), cria('button', { className: 'pri', textContent: 'Criar equipe' }));

    // Dashboards
    const avisoD = cria('div', { hidden: true }), lista = cria('tbody');
    async function listarPaginas() {
      await carregarMenu();
      document.querySelector('#menu a[href="#administracao"]')?.setAttribute('aria-current', 'page');
      lista.replaceChildren(...paginas.map(p => {
        const arq = cria('input', { type: 'file', accept: '.html', hidden: true, onchange: async () => {
          const f = arq.files[0]; if (!f) return;
          const { error } = await sb.from('paginas').update({ html: await f.text() }).eq('slug', p.slug);
          avisar(avisoD, error ? error.message : p.titulo + ' atualizado.');
        } });
        return cria('tr', {}, cria('td', { textContent: p.titulo }), cria('td', { textContent: eCrono(p) ? 'Administrador e coordenadores' : p.somente_admin ? 'Só administrador' : 'Toda a equipe' }), cria('td', {}, arq, cria('button', { textContent: 'Trocar arquivo HTML', onclick: () => arq.click() })));
      }));
    }
    // Backup
    const avisoB = cria('div', { hidden: true });
    const arqB = cria('input', { type: 'file', accept: '.json', hidden: true, onchange: async () => {
      const f = arqB.files[0]; arqB.value = ''; if (!f) return;
      try {
        const j = JSON.parse(await f.text());
        if (!confirm('Restaurar ' + (j.documentos || []).length + ' documentos e ' + (j.paginas || []).length + ' dashboards deste arquivo? O conteúdo atual correspondente será substituído (e fica no histórico).')) return;
        const { data, error } = await sb.rpc('restaurar_backup', { p: j }); if (error) throw error;
        avisar(avisoB, 'Restaurado: ' + data.documentos + ' documentos e ' + data.paginas + ' dashboards gravados.'); listarPaginas(); listarHist();
      } catch (e) { avisar(avisoB, 'Não foi possível restaurar: ' + e.message); }
    } });
    const botoes = cria('div', { className: 'linha' },
      cria('button', { className: 'pri', textContent: 'Baixar backup agora', onclick: async () => { const { data, error } = await sb.rpc('backup_admin'); if (error) return avisar(avisoB, error.message); baixar('backup-gestao-' + new Date().toISOString().slice(0, 10) + '.json', JSON.stringify(data)); } }),
      cria('button', { textContent: 'Restaurar de um arquivo', onclick: () => arqB.click() }),
      cria('button', { textContent: 'Gerar chave do backup semanal', onclick: async () => {
        if (!confirm('A chave anterior, se existir, deixa de funcionar. Continuar?')) return;
        const { data, error } = await sb.rpc('gerar_chave_backup');
        if (error) return avisar(avisoB, error.message);
        avisar(avisoB, 'Cole esta chave no script do Google: ', cria('code', { textContent: data }), cria('br'), 'Ela não aparece de novo.');
      } }), arqB);

    // Histórico
    const corpoH = cria('tbody'), avisoH = cria('div', { hidden: true });
    async function listarHist() {
      const [{ data, error }, { data: ps }] = await Promise.all([
        sb.from('historico').select('id,tabela,chave,acao,em,por').order('id', { ascending: false }).limit(50),
        sb.from('perfis').select('user_id,nome,email')]);
      if (error) return avisar(avisoH, error.message);
      const quem = id => { const p = (ps || []).find(x => x.user_id === id); return p ? p.nome || p.email : '—'; };
      corpoH.replaceChildren(...data.map(h => cria('tr', {}, cria('td', { textContent: dt(h.em) }), cria('td', { textContent: h.chave }),
        cria('td', { textContent: h.acao === 'DELETE' ? 'Exclusão' : 'Alteração' }), cria('td', { textContent: quem(h.por) }),
        cria('td', {}, cria('button', { textContent: 'Voltar a como era antes', onclick: async () => {
          if (!confirm('Recolocar "' + h.chave + '" como estava antes de ' + dt(h.em) + '?')) return;
          const { data: v, error } = await sb.from('historico').select('conteudo').eq('id', h.id).single();
          if (error) return avisar(avisoH, error.message);
          const c = v.conteudo;
          const pac = h.tabela === 'documentos' ? { documentos: [{ caminho: c.caminho, dados: c.dados }], paginas: [] } : { documentos: [], paginas: [c] };
          const r = await sb.rpc('restaurar_backup', { p: { formato: 'city-gestao-1', ...pac } });
          avisar(avisoH, r.error ? r.error.message : 'Versão recolocada.'); listarHist(); listarPaginas();
        } })))));
    }
    $('admin').replaceChildren(
      cria('div', {}, cria('h2', { textContent: 'Equipes' }), cria('p', { textContent: 'Marque as obras que cada equipe pode ver. Vale na hora para quem abrir ou atualizar a página.' }), avisoQ, novaQ, tab(['Equipe', 'Obras', ''], corpoQ)),
      cria('div', {}, cria('h2', { textContent: 'Pessoas' }), cria('p', { textContent: 'Leitor vê e editor altera o Controle de Entregas, só nas obras da sua equipe. Gerente vê tudo, de todas as obras, sem editar. Administrador vê e altera tudo, inclusive esta página. Marque Coordenador em quem deve ver, só para leitura, os cronogramas de todas as obras.' }), avisoP, novo, tab(['Nome', 'E-mail', 'Papel', 'Equipe', 'Coordenador', 'Situação', ''], corpoP)),
      cria('div', {}, cria('h2', { textContent: 'Dashboards' }), cria('p', { textContent: 'Para criar o cronograma de uma obra, use o menu Cronogramas.' }), avisoD, tab(['Nome', 'Quem vê', ''], lista)),
      cria('div', {}, cria('h2', { textContent: 'Backup' }), avisoB, botoes),
      cria('div', {}, cria('h2', { textContent: 'Histórico de alterações' }), cria('p', { textContent: 'Últimas 50 alterações. Nada é perdido ao sobrescrever.' }), avisoH, tab(['Quando', 'Item', 'Tipo', 'Quem', ''], corpoH)));
    listarEquipes(); listarPaginas(); listarHist();
  }

  (async () => {
    const v = await versaoNova(); if (v && await atualizarSite(v)) return;
    const c = codigoDoLink(); if (c) return abrirConvite(c);
    const { data } = await sb.auth.getSession(); if (data.session) entrar(); else mostrarLogin();
  })();
})();
