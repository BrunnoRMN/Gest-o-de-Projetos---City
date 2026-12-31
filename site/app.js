(function () {
  const $ = id => document.getElementById(id);
  const cfg = window.CITY_CONFIG;
  const cria = (tag, props, ...filhos) => {
    const e = Object.assign(document.createElement(tag), props || {});
    e.append(...filhos.filter(f => f !== null && f !== undefined));
    return e;
  };
  const PAPEIS = { admin: 'Administrador', editor: 'Editor', leitor: 'Leitor' };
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
  async function carregarMenu() {
    const { data } = await sb.from('paginas').select('slug,titulo,grupo,ordem,origem_url,somente_admin').order('ordem').order('slug');
    paginas = data || [];
    const itens = paginas.map(p => cria('a', { href: '#' + p.slug, textContent: p.titulo }));
    if (perfil.papel === 'admin') itens.push(cria('a', { href: '#visao-externa', textContent: 'Visão Externa' }), cria('a', { href: '#administracao', textContent: 'Administração' }));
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
    clearTimeout(tExt); if (perfil.papel === 'leitor') return;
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
    const daCasa = perfil.papel === 'admin' && (alvo === 'administracao' || alvo === 'visao-externa');
    if (!daCasa && !paginas.some(p => p.slug === alvo)) alvo = paginas[0] ? paginas[0].slug : (perfil.papel === 'admin' ? 'administracao' : '');
    if (ponte && ponte.temPendencia() && !confirm('Há alterações que ainda não foram salvas. Trocar de página mesmo assim?')) {
      history.replaceState(null, '', '#' + aberta); return;
    }
    const n = ++vez;
    await fechar();
    $('vazio').hidden = true; $('admin').hidden = true;
    document.querySelectorAll('#menu a').forEach(a => { if (a.hash === '#' + alvo) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
    if (!alvo) { $('vazio').hidden = false; $('vazio').textContent = 'Nenhum dashboard publicado ainda.'; return; }
    if (alvo === 'administracao' || alvo === 'visao-externa') { if (perfil.papel === 'admin') { aberta = alvo; $('admin').hidden = false; $('admin').replaceChildren(); if (alvo === 'visao-externa') telaExterna(); else admin(); } return; }
    const { data, error } = await sb.from('paginas').select('html').eq('slug', alvo).maybeSingle();
    if (n !== vez) return;
    if (error || !data) { $('vazio').hidden = false; $('vazio').textContent = 'Não foi possível abrir este dashboard. Atualize a página ou entre de novo.'; return; }
    aberta = alvo;
    ponte = CityPonte.criarPonte(sb, perfil, estado);
    window.__cityClaude = ponte.claude;
    // O dashboard roda num quadro da mesma origem e encontra window.claude pronto, como no Claude
    // Só o administrador abre os cronogramas; para os demais, os atalhos para eles somem do painel
    const inicio = '<script>window.claude=parent.__cityClaude;<\/script>' +
      (perfil.papel === 'admin' ? '' : '<style>a[href^="https://claude.ai/"]{display:none!important}</style>');
    const topo = alvo === 'controle-de-entregas' ? CityTopo : { inicio: '', fim: '' };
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
    const p = paginas.find(x => x.origem_url && a.href === x.origem_url);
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

  // Um site por obra, aberto sem login
  async function telaExterna() {
    const corpo = cria('tbody'), aviso = cria('div', { className: 'aviso', textContent: 'Preparando as páginas…' });
    $('admin').replaceChildren(cria('div', {}, cria('h2', { textContent: 'Visão Externa' }),
      cria('p', { textContent: 'Um site por obra, só para leitura e sem login: quem tem o link, abre. Atualiza sozinho quando o Controle de Entregas é salvo.' }), aviso, tab(['Obra', 'Atualizada em', 'Link', ''], corpo)));
    let falhou = false; try { await CityExternas.atualizar(sb); } catch (e) { falhou = true; }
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
        const equipe = p.papel === 'admin' ? 'Todas as obras'
          : cria('select', { ariaLabel: 'Equipe de ' + p.email, onchange: () => mudar(p, { equipe_id: equipe.value ? +equipe.value : null }) }, ...opcoesEquipe(p.equipe_id));
        const acoes = eu ? ['(você)'] : [
          cria('button', { textContent: p.ativo ? 'Bloquear' : 'Liberar', onclick: () => mudar(p, { ativo: !p.ativo }) }), ' ',
          cria('button', { textContent: 'Novo convite', onclick: async () => { if (!p.trocar_senha && !confirm('A senha atual de ' + p.email + ' deixa de funcionar e a pessoa cria outra pelo convite. Continuar?')) return; try { mostrarConvite(p.nome, p.email, (await funcao({ acao: 'convidar', user_id: p.user_id })).codigo); } catch (e) { avisar(avisoP, e.message); } listarPessoas(); } }), ' ',
          cria('button', { className: 'risco', textContent: 'Remover', onclick: async () => { if (!confirm('Remover o acesso de ' + p.email + '?')) return; try { await funcao({ acao: 'remover', user_id: p.user_id }); } catch (e) { avisar(avisoP, e.message); } listarPessoas(); } })];
        return cria('tr', {}, cria('td', { textContent: p.nome }), cria('td', { textContent: p.email }), cria('td', {}, sel), cria('td', {}, equipe),
          cria('td', { textContent: !p.ativo ? 'Bloqueado' : p.trocar_senha ? 'Convite pendente' : 'Ativo' }), cria('td', {}, ...acoes));
      }));
    }
    const nome = cria('input', { required: true }), email = cria('input', { type: 'email', required: true });
    const equipeN = cria('select');
    const papel = cria('select', {}, ...['leitor', 'editor', 'admin'].map(v => cria('option', { value: v, textContent: PAPEIS[v] })));
    const novo = cria('form', { className: 'linha', onsubmit: async e => {
      e.preventDefault(); const b = e.submitter; if (b) b.disabled = true;
      try { const em = email.value.trim().toLowerCase(), r = await funcao({ acao: 'criar', nome: nome.value, email: em, papel: papel.value, equipe_id: papel.value !== 'admin' && equipeN.value ? +equipeN.value : null });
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
        return cria('tr', {}, cria('td', { textContent: p.titulo }), cria('td', { textContent: p.somente_admin ? 'Só administrador' : 'Toda a equipe' }), cria('td', {}, arq, cria('button', { textContent: 'Trocar arquivo HTML', onclick: () => arq.click() })));
      }));
    }
    const tit = cria('input', { required: true, placeholder: 'Cronograma City 45' }), arqN = cria('input', { type: 'file', accept: '.html', required: true });
    const novaP = cria('form', { className: 'linha', onsubmit: async e => {
      e.preventDefault();
      const slug = tit.value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
      const { error } = await sb.from('paginas').insert({ slug, titulo: tit.value.trim(), html: await arqN.files[0].text() });
      avisar(avisoD, error ? (error.code === '23505' ? 'Já existe um dashboard com esse nome.' : error.message) : 'Dashboard publicado.');
      if (!error) { novaP.reset(); listarPaginas(); }
    } }, cria('label', {}, 'Nome do dashboard', tit), cria('label', {}, 'Arquivo HTML', arqN), cria('button', { className: 'pri', textContent: 'Publicar' }));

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
      cria('div', {}, cria('h2', { textContent: 'Pessoas' }), cria('p', { textContent: 'Leitor vê e editor altera o Controle de Entregas, só nas obras da sua equipe. Administrador vê todas as obras, os cronogramas e esta página.' }), avisoP, novo, tab(['Nome', 'E-mail', 'Papel', 'Equipe', 'Situação', ''], corpoP)),
      cria('div', {}, cria('h2', { textContent: 'Dashboards' }), avisoD, novaP, tab(['Nome', 'Quem vê', ''], lista)),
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
