// Testa permissões, histórico, conflito e backup contra o Supabase local (supabase start + functions serve)
import { createRequire } from 'module';
const req = createRequire('/home/user/tools/');
const { createClient } = req('@supabase/supabase-js');
const URL = 'http://127.0.0.1:54321', PUB = process.env.PUB, SEC = process.env.SEC;
const novo = k => createClient(URL, k, { auth: { persistSession: false } });
let falhas = 0; const ok = (n, c, x) => { console.log((c ? 'ok    ' : 'FALHA ') + n, c ? '' : JSON.stringify(x)); if (!c) falhas++; };
const adm = novo(SEC);
for (const u of (await adm.auth.admin.listUsers()).data.users) await adm.auth.admin.deleteUser(u.id).catch(() => {});
let r = await adm.auth.admin.createUser({ email: 'admin@teste.com', password: 'senha-admin-123', email_confirm: true });
let i = await adm.from('perfis').upsert({ user_id: r.data.user?.id, email: 'admin@teste.com', nome: 'Admin', papel: 'admin', trocar_senha: false }); ok('cria primeiro admin', !i.error, i.error || r.error);
const entrar = async (e, s) => { const c = novo(PUB); const { error } = await c.auth.signInWithPassword({ email: e, password: s }); if (error) throw error; return c; };
const A = await entrar('admin@teste.com', 'senha-admin-123');
const fn = async (c, b) => { const { data, error } = await c.functions.invoke('usuarios', { body: b }); return error ? { erro: error.context?.status } : data; };

const carga = JSON.parse((await import('fs')).readFileSync('/home/user/carga/carga-inicial.json'));
r = await A.rpc('restaurar_backup', { p: carga }); ok('carga inicial', !r.error, r);
r = await A.rpc('backup_admin');
const norm = v => Array.isArray(v) ? v.map(norm) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map(k => [k, norm(v[k])])) : v;
const eq = (a, b) => JSON.stringify(norm(a)) === JSON.stringify(norm(b));
ok('backup devolve exatamente os mesmos dados', carga.documentos.every(d => eq(d.dados, r.data.documentos.find(x => x.caminho === d.caminho)?.dados)) && carga.paginas.every(p => r.data.paginas.find(x => x.slug === p.slug)?.html === p.html), 0);

const e1 = await fn(A, { acao: 'criar', email: 'editor@teste.com', nome: 'Editora', papel: 'editor' }), l1 = await fn(A, { acao: 'criar', email: 'leitor@teste.com', nome: 'Leitor', papel: 'leitor' });
ok('admin cria pessoas', e1.senha && l1.senha, [e1, l1]);
const E = await entrar('editor@teste.com', e1.senha), L = await entrar('leitor@teste.com', l1.senha);
ok('senha provisória não abre dados', (await E.from('documentos').select('caminho')).data.length === 0, 0);
for (const [c, s] of [[E, 'senha-editor-1'], [L, 'senha-leitor-1']]) { await c.auth.updateUser({ password: s }); await c.rpc('senha_trocada'); }
ok('após trocar a senha, vê tudo', (await L.from('documentos').select('caminho')).data.length === 12, 0);
const anon = novo(PUB);
for (const t of ['documentos', 'paginas', 'perfis', 'historico']) { const x = await anon.from(t).select('*'); ok('sem login não lê ' + t, !x.data?.length, x); }
ok('cadastro aberto bloqueado', !!(await anon.auth.signUp({ email: 'x@y.com', password: 'abcdefghijk' })).error, 0);
ok('leitor não grava', (await L.rpc('salvar_documento', { p_caminho: 'x/1', p_dados: {}, p_versao: 0 })).error?.code === '42501', 0);
await L.from('documentos').update({ dados: {} }).eq('caminho', 'v2/state'); await L.from('documentos').delete().eq('caminho', 'v2/state');
ok('leitor não altera nem apaga direto', (await adm.from('documentos').select('versao').eq('caminho', 'v2/state').single()).data?.versao === 1, 0);
ok('leitor não vira admin', (await L.from('perfis').update({ papel: 'admin' }).eq('email', 'leitor@teste.com').select()).data?.length === 0, 0);
ok('leitor/editor não usam função de pessoas', (await fn(L, { acao: 'criar', email: 'z@z.com', papel: 'admin' })).erro === 403 && (await fn(E, { acao: 'criar', email: 'z@z.com', papel: 'admin' })).erro === 403, 0);
ok('editor não vê histórico, pessoas nem backup', !(await E.from('historico').select('id')).data.length && (await E.from('perfis').select('email')).data.length === 1 && !!(await E.rpc('backup_admin')).error && !!(await E.rpc('gerar_chave_backup')).error && !!(await E.rpc('restaurar_backup', { p: carga })).error, 0);
await E.from('paginas').update({ html: 'x' }).eq('slug', 'controle-de-entregas');
ok('editor não troca HTML', (await A.from('paginas').select('html').eq('slug', 'controle-de-entregas').single()).data.html !== 'x', 0);
r = await E.rpc('salvar_documento', { p_caminho: 't/1', p_dados: { a: 1 }, p_versao: 0 }); ok('editor grava', r.data?.[0]?.ok, r);
r = await E.rpc('salvar_documento', { p_caminho: 't/1', p_dados: { a: 2 }, p_versao: 1 });
r = await E.rpc('salvar_documento', { p_caminho: 't/1', p_dados: { a: 3 }, p_versao: 1 }); ok('versão antiga é recusada e devolve a atual', r.data?.[0]?.ok === false && r.data[0].dados.a === 2, r);
r = await A.from('historico').select('conteudo').eq('chave', 't/1'); ok('histórico guarda a versão anterior', r.data?.[0]?.conteudo.dados.a === 1, r);
await A.from('documentos').delete().eq('caminho', 't/1');
r = await A.rpc('gerar_chave_backup'); const chave = r.data;
r = await anon.rpc('backup_com_chave', { p_chave: chave }); ok('chave de backup lê o backup', r.data?.documentos.length === 12, r.error || r.data.documentos.map(d => d.caminho));
ok('chave errada é recusada', !!(await anon.rpc('backup_com_chave', { p_chave: 'ping' })).error, 0);
const { data: ps } = await A.from('perfis').select('*'); const idL = ps.find(p => p.papel === 'leitor').user_id, idA = ps.find(p => p.papel === 'admin').user_id;
ok('último admin não pode ser rebaixado', !!(await A.from('perfis').update({ papel: 'leitor' }).eq('user_id', idA)).error, 0);
await A.from('perfis').update({ ativo: false }).eq('user_id', idL);
ok('bloqueado perde acesso na hora', (await L.from('documentos').select('caminho')).data.length === 0, 0);
await A.from('perfis').update({ ativo: true }).eq('user_id', idL);
console.log(falhas ? falhas + ' falha(s)' : 'tudo ok'); process.exit(falhas ? 1 : 0);
