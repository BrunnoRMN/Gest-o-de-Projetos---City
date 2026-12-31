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
  let perfil = null, paginas = [], ponte = null, aberta = null, senhaAtual = '', vez = 0;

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
    if (perfil.trocar_senha) {
      $('entrada').hidden = false; $('f-login').hidden = true; $('f-senha').hidden = false; $('s-email').value = perfil.email;
      return;
    }
    senhaAtual = '';
    $('entrada').hidden = true; $('sistema').hidden = false;
    $('quem').textContent = (perfil.nome || perfil.email) + ' · ' + PAPEIS[perfil.papel];
    await carregarMenu(); rota();
  }
  $('f-login').onsubmit = async e => {
    e.preventDefault();
    const b = e.submitter || $('f-login').querySelector('button'); b.disabled = true; $('l-msg').textContent = '';
    const senha = $('l-senha').value;
    const { error } = await sb.auth.signInWithPassword({ email: $('l-email').value.trim(), password: senha });
    b.disabled = false;
    if (error) {
      $('l-msg').textContent = error.status === 400 ? 'E-mail ou senha incorretos.'
        : error.status === 429 ? 'Muitas tentativas. Aguarde alguns minutos.' : 'Sem conexão com o servidor. Tente de novo.';
      return;
    }
    senhaAtual = senha; entrar();
  };
  $('f-senha').onsubmit = async e => {
    e.preventDefault();
    const n = $('s-1').value, m = $('s-msg');
    if (n !== $('s-2').value) { m.textContent = 'As senhas não são iguais.'; return; }
    if (n.length < 10) { m.textContent = 'Use ao menos 10 caracteres.'; return; }
    if (n === senhaAtual) { m.textContent = 'Escolha uma senha diferente da provisória.'; return; }
    const { error } = await sb.auth.updateUser({ password: n });
    if (error) { m.textContent = error.code === 'same_password' ? 'Escolha uma senha diferente da provisória.' : 'Não foi possível salvar: ' + error.message; return; }
    const r = await sb.rpc('senha_trocada');
    if (r.error) { m.textContent = 'Não foi possível concluir. Tente de novo.'; return; }
    m.textContent = ''; $('s-1').value = $('s-2').value = ''; entrar();
  };
  $('sair').onclick = async () => {
    if (ponte && ponte.temPendencia() && !confirm('Há alterações que ainda não foram salvas. Sair mesmo assim?')) return;
    await fechar(); await sb.auth.signOut({ scope: 'local' }); location.hash = ''; location.reload();
  };
  sb.auth.onAuthStateChange(ev => { if (ev === 'SIGNED_OUT' && !$('sistema').hidden) fechar().then(() => mostrarLogin('Sua sessão terminou. Entre de novo.')); });

  // ---------- Menu e dashboards ----------
  async function carregarMenu() {
    const { data } = await sb.from('paginas').select('slug,titulo,grupo,ordem,origem_url').order('ordem').order('slug');
    paginas = data || [];
    const itens = paginas.map(p => cria('a', { href: '#' + p.slug, textContent: p.titulo }));
    if (perfil.papel === 'admin') itens.push(cria('a', { href: '#administracao', textContent: 'Administração' }));
    $('menu').replaceChildren(...itens);
  }
  function estado(s) {
    const e = $('estado'); e.className = s.falhou ? 'erro' : '';
    e.textContent = s.falhou ? '⚠ A última alteração não foi salva no servidor' : s.pendentes ? 'Salvando…' : 'Salvo no servidor';
  }
  async function fechar() {
    $('quadro').hidden = true; $('quadro').removeAttribute('srcdoc'); $('estado').textContent = '';
    localStorage.removeItem(LS_PAINEL);
    const p = ponte; ponte = null; aberta = null; if (p) await p.encerrar();
  }
  async function rota() {
    if (!perfil || $('sistema').hidden) return;
    let alvo = location.hash.slice(1);
    if (alvo === aberta && alvo) return;
    if (alvo !== 'administracao' && !paginas.some(p => p.slug === alvo)) alvo = paginas[0] ? paginas[0].slug : (perfil.papel === 'admin' ? 'administracao' : '');
    if (ponte && ponte.temPendencia() && !confirm('Há alterações que ainda não foram salvas. Trocar de página mesmo assim?')) {
      history.replaceState(null, '', '#' + aberta); return;
    }
    const n = ++vez;
    await fechar();
    $('vazio').hidden = true; $('admin').hidden = true;
    document.querySelectorAll('#menu a').forEach(a => { if (a.hash === '#' + alvo) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
    if (!alvo) { $('vazio').hidden = false; $('vazio').textContent = 'Nenhum dashboard publicado ainda.'; return; }
    if (alvo === 'administracao') { if (perfil.papel === 'admin') { aberta = alvo; $('admin').hidden = false; admin(); } return; }
    const { data, error } = await sb.from('paginas').select('html').eq('slug', alvo).maybeSingle();
    if (n !== vez) return;
    if (error || !data) { $('vazio').hidden = false; $('vazio').textContent = 'Não foi possível abrir este dashboard. Atualize a página ou entre de novo.'; return; }
    aberta = alvo;
    ponte = CityPonte.criarPonte(sb, perfil, estado);
    window.__cityClaude = ponte.claude;
    // O dashboard roda num quadro da mesma origem e encontra window.claude pronto, como no Claude
    const inicio = '<script>window.claude=parent.__cityClaude;<\/script>';
    const html = data.html.replace(/<head[^>]*>/i, m => m + inicio);
    const q = $('quadro');
    q.onload = () => { try { q.contentDocument.addEventListener('click', interceptar, true); } catch (e) {} };
    q.srcdoc = html; q.hidden = false;
  }
  // Links entre dashboards (antes apontavam para claude.ai) abrem aqui dentro
  function interceptar(ev) {
    const a = ev.target.closest && ev.target.closest('a[href]'); if (!a) return;
    const p = paginas.find(x => x.origem_url && a.href === x.origem_url);
    if (p) { ev.preventDefault(); ev.stopPropagation(); location.hash = p.slug; }
  }
  addEventListener('hashchange', rota);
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

  function admin() {
    const avisoP = cria('div', { hidden: true }), corpoP = cria('tbody');
    const avisar = (el, ...c) => { el.className = 'aviso'; el.hidden = false; el.replaceChildren(...c); };
    const senhaDe = (email, s) => avisar(avisoP, 'Senha provisória de ' + email + ': ', cria('code', { textContent: s }),
      cria('br'), 'Envie para a pessoa agora: ela não aparece de novo. No primeiro acesso o sistema pede uma senha nova.');

    async function listarPessoas() {
      const { data, error } = await sb.from('perfis').select('*').order('email');
      if (error) return avisar(avisoP, 'Erro ao listar: ' + error.message);
      const mudar = async (p, campos) => { const { error } = await sb.from('perfis').update(campos).eq('user_id', p.user_id); if (error) avisar(avisoP, error.message); listarPessoas(); };
      corpoP.replaceChildren(...data.map(p => {
        const eu = p.user_id === perfil.user_id;
        const sel = cria('select', { disabled: eu, ariaLabel: 'Papel de ' + p.email, onchange: () => mudar(p, { papel: sel.value }) },
          ...Object.entries(PAPEIS).map(([v, t]) => cria('option', { value: v, textContent: t, selected: v === p.papel })));
        const acoes = eu ? ['(você)'] : [
          cria('button', { textContent: p.ativo ? 'Bloquear' : 'Liberar', onclick: () => mudar(p, { ativo: !p.ativo }) }), ' ',
          cria('button', { textContent: 'Nova senha', onclick: async () => { try { senhaDe(p.email, (await funcao({ acao: 'redefinir', user_id: p.user_id })).senha); } catch (e) { avisar(avisoP, e.message); } listarPessoas(); } }), ' ',
          cria('button', { className: 'risco', textContent: 'Remover', onclick: async () => { if (!confirm('Remover o acesso de ' + p.email + '?')) return; try { await funcao({ acao: 'remover', user_id: p.user_id }); } catch (e) { avisar(avisoP, e.message); } listarPessoas(); } })];
        return cria('tr', {}, cria('td', { textContent: p.nome }), cria('td', { textContent: p.email }), cria('td', {}, sel),
          cria('td', { textContent: !p.ativo ? 'Bloqueado' : p.trocar_senha ? 'Aguardando 1º acesso' : 'Ativo' }), cria('td', {}, ...acoes));
      }));
    }
    const nome = cria('input', { required: true }), email = cria('input', { type: 'email', required: true });
    const papel = cria('select', {}, ...['leitor', 'editor', 'admin'].map(v => cria('option', { value: v, textContent: PAPEIS[v] })));
    const novo = cria('form', { className: 'linha', onsubmit: async e => {
      e.preventDefault(); const b = e.submitter; if (b) b.disabled = true;
      try { const r = await funcao({ acao: 'criar', nome: nome.value, email: email.value, papel: papel.value }); senhaDe(email.value, r.senha); novo.reset(); listarPessoas(); }
      catch (x) { avisar(avisoP, x.message); }
      if (b) b.disabled = false;
    } }, cria('label', {}, 'Nome', nome), cria('label', {}, 'E-mail', email), cria('label', {}, 'Papel', papel), cria('button', { className: 'pri', textContent: 'Dar acesso' }));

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
        return cria('tr', {}, cria('td', { textContent: p.titulo }), cria('td', { textContent: p.grupo }), cria('td', {}, arq, cria('button', { textContent: 'Trocar arquivo HTML', onclick: () => arq.click() })));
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
    const tab = (cols, corpo) => cria('div', { className: 'rolar' }, cria('table', {}, cria('thead', {}, cria('tr', {}, ...cols.map(c => cria('th', { textContent: c })))), corpo));
    $('admin').replaceChildren(
      cria('div', {}, cria('h2', { textContent: 'Pessoas' }), cria('p', { textContent: 'Leitor só vê. Editor altera os dados do controle de entregas. Administrador também gerencia pessoas, dashboards e backup.' }), avisoP, novo, tab(['Nome', 'E-mail', 'Papel', 'Situação', ''], corpoP)),
      cria('div', {}, cria('h2', { textContent: 'Dashboards' }), avisoD, novaP, tab(['Nome', 'Grupo', ''], lista)),
      cria('div', {}, cria('h2', { textContent: 'Backup' }), avisoB, botoes),
      cria('div', {}, cria('h2', { textContent: 'Histórico de alterações' }), cria('p', { textContent: 'Últimas 50 alterações. Nada é perdido ao sobrescrever.' }), avisoH, tab(['Quando', 'Item', 'Tipo', 'Quem', ''], corpoH)));
    listarPessoas(); listarPaginas(); listarHist();
  }

  sb.auth.getSession().then(({ data }) => data.session ? entrar() : mostrarLogin());
})();
