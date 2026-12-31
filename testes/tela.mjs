import { createRequire } from 'module';
const req = createRequire('/home/user/tools/');
const { chromium } = req('playwright-core'); const fs = await import('fs');
const F = process.argv[2] || '/tmp/fotos'; fs.mkdirSync(F, { recursive: true });
let falhas = 0; const ok = (n, c, x) => { console.log((c ? 'ok    ' : 'FALHA ') + n, c ? '' : JSON.stringify(x)); if (!c) falhas++; };
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
async function pessoa(email, senha, larg = 1400) {
  const c = await b.newContext({ viewport: { width: larg, height: 850 }, acceptDownloads: true }); const p = await c.newPage(); p.erros = [];
  p.on('pageerror', e => p.erros.push(e.message)); p.on('console', m => { if (m.type() === 'error' && !/fonts|ERR_|Failed to load/.test(m.text())) p.erros.push(m.text()); });
  await c.route(/cdnjs/, r => r.fulfill({ path: '/home/user/tools/node_modules/' + (/xlsx/.test(r.request().url()) ? 'xlsx/dist/xlsx.full.min.js' : 'chart.js/dist/chart.umd.js'), contentType: 'text/javascript' }));
  await c.route(/fonts\.g/, r => r.abort());
  await p.goto('http://127.0.0.1:8099/'); await p.fill('#l-email', email); await p.fill('#l-senha', senha); await p.click('#f-login button'); return p;
}
const painel = async p => { for (let i = 0; i < 40; i++) { const f = p.frames()[1]; if (f && await f.evaluate(() => typeof EMPS !== 'undefined' && db && Object.keys(EMPS).length > 0).catch(() => 0)) return f; await p.waitForTimeout(200); } throw Error('painel não abriu'); };

let p = await pessoa('admin@teste.com', 'errada'); await p.waitForTimeout(800);
ok('senha errada não entra', /incorretos/.test(await p.textContent('#l-msg')) && await p.isHidden('#sistema')); await p.context().close();

const A = await pessoa('admin@teste.com', 'senha-admin-123'), fa = await painel(A);
const carga = JSON.parse(fs.readFileSync('/home/user/carga/carga-inicial.json')), st = carga.documentos.find(d => d.caminho === 'v2/state').dados;
ok('painel mostra todas as obras', await fa.evaluate(() => Object.values(EMPS).map(e => e.nome).join()) === Object.values(st.emps).map(e => e.nome).join(), await fa.evaluate(() => Object.values(EMPS).map(e => e.nome)));
await A.waitForTimeout(1000); await A.screenshot({ path: F + '/painel.png' });
ok('menu do administrador', (await A.locator('#menu a').allTextContents()).join() === 'Controle de Entregas,Cronogramas,Visão Externa,Administração');

// Dois editando obras/campos diferentes ao mesmo tempo
const E = await pessoa('editor@teste.com', 'senha-editor-1'), fe = await painel(E);
ok('editor pode editar', await fe.evaluate(() => isWriter));
const alvo = await fa.evaluate(() => { for (const id in EMPS) for (const k in EMPS[id]) if (Array.isArray(EMPS[id][k]) && EMPS[id][k].length > 2) return [id, k]; for (const id in EMPS) for (const k in EMPS[id]) { const o = EMPS[id][k]; if (o && typeof o === 'object') for (const j in o) if (Array.isArray(o[j]) && o[j].length > 2) return [id, k, j]; } });
const muda = (f, i, v) => f.evaluate(([a, i, v]) => { let o = EMPS; a.forEach(k => o = o[k]); o[i].empresa = v; return persist(); }, [alvo, i, v]);
await muda(fa, 0, 'EMPRESA A'); await muda(fe, 1, 'EMPRESA B'); await A.waitForTimeout(1500);
const le = f => f.evaluate(async a => { let o = (await (await parent.__cityClaude.use('db')).doc('v2/state').get()).data().emps; a.forEach(k => o = o[k]); return [o[0].empresa, o[1].empresa]; }, alvo);
const leMem = f => f.evaluate(a => { let o = EMPS; a.forEach(k => o = o[k]); return [o[0].empresa, o[1].empresa]; }, alvo);
const L = await pessoa('leitor@teste.com', 'senha-leitor-1'), fl = await painel(L);
ok('duas pessoas salvando juntas: nada se perde', (await le(fl)).join() === 'EMPRESA A,EMPRESA B', await le(fl));
ok('leitor é somente leitura', await fl.evaluate(() => !isWriter) && await L.locator('#menu a').count() === 0);
ok('indicador diz salvo', /Salvo/.test(await A.textContent('#estado')), await A.textContent('#estado'));

// Equipes: a Nayda só tem o City 19
const Y = await pessoa('nayda@teste.com', 'senha-nayda-11'), fy = await painel(Y); await Y.waitForTimeout(800); await Y.screenshot({ path: F + '/nayda.png' });
ok('equipe da Nayda só vê o City 19 na tela', await fy.evaluate(() => Object.values(EMPS).map(e => e.nome).join()) === 'City 19' && !/City 39|Royal/.test(await fy.evaluate(() => document.body.innerText)));
for (const t of await fy.evaluate(() => [...document.querySelectorAll('.tab')].map(x => x.id))) { await fy.evaluate(i => document.getElementById(i).click(), t); await Y.waitForTimeout(150); if (/City 39"|Royal/.test(await fy.evaluate(() => document.getElementById('main-content').innerText))) ok('aba ' + t + ' cita outra obra', false); }

// Links e cronogramas (só administrador)
await L.evaluate(() => { location.hash = 'cronograma-city-39'; }); await L.waitForTimeout(1200);
ok('leitor não abre cronograma pelo endereço', await L.frames()[1].evaluate(() => typeof EMPS !== 'undefined'));
await A.click('#menu a:has-text("Cronogramas")'); await A.waitForTimeout(1500);
const fc = A.frames().find(f => f !== A.mainFrame() && f.parentFrame() === A.mainFrame()); ok('cronograma abre para o administrador', await fc.evaluate(() => D.tasks.length > 100 && document.getElementById('regua').children.length > 0));
await fc.click('a[href*="MfzCohLHkP6MCQNVG1oi3j"]'); await A.waitForTimeout(1200); ok('link do cronograma volta ao painel aqui dentro', A.url().endsWith('#controle-de-entregas') && A.context().pages().length === 1, A.url());

// Administração
await A.click('#menu a:has-text("Administração")'); await A.waitForTimeout(1200);
await A.getByLabel('Nome', { exact: true }).fill('Fulana Teste'); await A.locator('#admin input[type=email]').fill('nova' + Date.now() + '@teste.com'); await A.click('text=Criar convite');
await A.waitForSelector('#admin code'); const convite = await A.textContent('#admin code'), mail = await A.getAttribute('a.botao', 'href'), email = decodeURIComponent(mail.match(/mailto:([^?]+)/)[1]); ok('e-mail do convite traz o link', decodeURIComponent(mail).includes(convite));
await A.waitForTimeout(500); await A.screenshot({ path: F + '/admin.png' });
await A.click('#menu a:has-text("Visão Externa")'); await A.waitForFunction(() => document.querySelectorAll('#admin tbody tr').length === 3, null, { timeout: 25000 }); await A.screenshot({ path: F + '/visao.png' }); ok('menu Visão Externa lista as 3 obras', true); await A.click('#menu a:has-text("Administração")'); await A.waitForTimeout(800);
const [dl] = await Promise.all([A.waitForEvent('download'), A.click('text=Baixar backup agora')]); const bk = JSON.parse(fs.readFileSync(await dl.path())); ok('baixa backup', bk.documentos.length === 14 && bk.paginas.length === 3);
const N = await pessoa('x@x.com', 'nada', 390); await N.goto('about:blank'); await N.goto(convite); await N.waitForSelector('#f-senha:not([hidden])'); await N.screenshot({ path: F + '/convite.png' });
ok('convite mostra o e-mail da pessoa', (await N.textContent('#s-quem')).includes(email)); await N.fill('#s-1', 'minha-senha-nova'); await N.fill('#s-2', 'minha-senha-nova'); await N.click('#f-senha button'); await N.waitForFunction(() => /Nenhuma obra liberada/.test(document.getElementById('vazio').textContent)); ok('pessoa cria a senha pelo convite e entra; sem equipe, nenhuma obra', true);
await N.click('#sair'); await N.waitForTimeout(1500); await N.waitForSelector('#f-login:not([hidden])'); ok('convite usado não abre de novo', await N.goto('about:blank').then(() => N.goto(convite)).then(() => N.waitForFunction(() => /não vale mais/.test(document.getElementById('l-msg').textContent))).then(() => true)); ok('sair limpa a cópia local', await N.evaluate(() => localStorage.getItem('city_dash_v2') === null));

// O editor recebe a alteração do outro depois da janela de 60 s do painel
await E.waitForTimeout(Math.max(0, 52000)); for (let i = 0; i < 25 && (await leMem(fe)).join() !== 'EMPRESA A,EMPRESA B'; i++) await E.waitForTimeout(1000);
ok('tela do editor recebe a alteração do outro', (await leMem(fe)).join() === 'EMPRESA A,EMPRESA B', await leMem(fe));
await muda(fe, 1, 'EMPRESA C'); await E.waitForTimeout(1000); ok('novo salvamento mantém os dois', (await le(fl)).join() === 'EMPRESA A,EMPRESA C', await le(fl));
for (const [n, q] of [['admin', A], ['editor', E], ['leitor', L], ['nayda', Y], ['novo', N]]) ok('sem erros na tela: ' + n, !q.erros.length, q.erros.slice(0, 4));
await b.close(); console.log(falhas ? falhas + ' falha(s)' : 'tudo ok');
