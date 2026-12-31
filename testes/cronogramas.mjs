// Painel Cronogramas: abas por obra, criar para obra nova, carregar arquivo, coordenador só lê
import { createRequire } from 'module';
const { chromium } = createRequire('/home/user/tools/')('playwright-core'); const fs = await import('fs');
const F = '/tmp/fotos'; let falhas = 0;
const ok = (n, c, x) => { console.log((c ? 'ok    ' : 'FALHA ') + n, c ? '' : JSON.stringify(x)); if (!c) falhas++; };
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
async function pessoa(email, senha, larg = 1500) {
  const c = await b.newContext({ viewport: { width: larg, height: 850 } }), p = await c.newPage(); p.erros = []; p.on('pageerror', e => p.erros.push(e.message)); p.on('dialog', d => d.accept());
  await c.route(/cdnjs/, r => r.fulfill({ path: '/home/user/tools/node_modules/chart.js/dist/chart.umd.js', contentType: 'text/javascript' })); await c.route(/fonts\.g/, r => r.abort());
  await p.goto('http://127.0.0.1:8099/'); await p.fill('#l-email', email); await p.fill('#l-senha', senha); await p.click('#f-login button'); await p.waitForSelector('#quadro:not([hidden])', { timeout: 15000 }); await p.waitForTimeout(1200); return p;
}
const menu = p => p.locator('#menu a').allTextContents(), abas = p => p.locator('#abas a').allTextContents();
const crono = async p => { for (let i = 0; i < 40; i++) { const f = p.frames()[1]; const t = f && await f.evaluate(() => typeof D !== 'undefined' && D.tasks.length > 100 && document.querySelector('.title h1').textContent).catch(() => 0); if (t) return t; await p.waitForTimeout(150); } return null; };
const A = await pessoa('admin@teste.com', 'senha-admin-123');
await A.click('#menu a:has-text("Cronogramas")'); await A.waitForSelector('#abas a'); 
ok('uma aba por obra com cronograma', (await abas(A)).join() === 'City 39,City 19,+ Novo cronograma', await abas(A)); ok('abre o primeiro', /39/.test(await crono(A)), 0); await A.screenshot({ path: F + '/cr-39.png' });
await A.click('#abas a:has-text("City 19")'); await A.waitForTimeout(1200); ok('troca de aba', /19/.test(await crono(A)) && await A.textContent('#abas a[aria-current]') === 'City 19', 0);
ok('menu marca Cronogramas', await A.textContent('#menu a[aria-current]') === 'Cronogramas', 0);
await A.evaluate(() => { location.hash = 'cronograma-city-39'; }); await A.waitForTimeout(1200); ok('link antigo direto continua', /39/.test(await crono(A)), 0);
await A.click('#abas a.nova'); await A.waitForSelector('#admin form');
ok('só oferece obra sem cronograma', (await A.locator('#admin select option').allTextContents()).join() === 'City Park — Torre 3 Royal', await A.locator('#admin select option').allTextContents()); await A.screenshot({ path: F + '/cr-novo.png' });
await A.locator('#admin input[type=date]').nth(1).fill('2027-03-01'); await A.click('text=Criar cronograma'); await A.waitForSelector('text=em preparação'); await A.waitForTimeout(600); await A.screenshot({ path: F + '/cr-prep.png' });
ok('cria aba em preparação', (await abas(A)).some(t => /Royal \(em preparação\)/.test(t)), await abas(A));
// coordenador
const N = await pessoa('nayda@teste.com', 'senha-nayda-11'); ok('coordenador: Controle de Entregas e Cronogramas', (await menu(N)).join() === 'Controle de Entregas,Cronogramas', await menu(N));
await N.click('#menu a:has-text("Cronogramas")'); await N.waitForSelector('#abas a'); await N.waitForTimeout(1000);
ok('coordenador vê todas as obras, sem criar nem trocar', (await abas(N)).length === 3 && !(await N.locator('#abas button, #abas .nova').count()) && /39/.test(await crono(N)), await abas(N)); await N.screenshot({ path: F + '/cr-coord.png' });
await N.click('#abas a:has-text("Royal")'); await N.waitForSelector('#admin h2'); ok('em preparação sem botões', !await N.locator('#admin button').count(), 0);
for (const h of ['administracao', 'visao-externa', 'cronograma-novo']) { await N.evaluate(x => { location.hash = x; }, h); await N.waitForTimeout(800); ok('coordenador não abre #' + h, !await N.locator('#admin form, #admin table').count(), 0); }
for (const [e, s] of [['leitor@teste.com', 'senha-leitor-1'], ['editor@teste.com', 'senha-editor-1']]) { const L = await pessoa(e, s); ok(e + ' sem menu extra', !(await menu(L)).length, await menu(L));
  for (const h of ['cronogramas', 'cronograma-city-39', 'administracao']) { await L.evaluate(x => { location.hash = x; }, h); await L.waitForTimeout(700); } ok(e + ' não abre pelo endereço', await L.isHidden('#abas') && await L.isHidden('#admin') && !await L.frames()[1].evaluate(() => typeof D !== 'undefined' && !!D.tasks), 0); ok('sem erros ' + e, !L.erros.length, L.erros); }
{ const G = await pessoa('gerente@teste.com', 'senha-gerente-1'), g = G.frames()[1]; ok('gerente: menu sem Administração', (await menu(G)).join() === 'Controle de Entregas,Cronogramas,Visão Externa', await menu(G));
  ok('gerente vê as 3 obras, só leitura', await g.evaluate(() => Object.keys(EMPS).length === 3 && !isWriter && document.getElementById('emp-add-btn').style.display === 'none'), 0);
  await G.click('#menu a:has-text("Visão Externa")'); await G.waitForFunction(() => document.querySelectorAll('#admin tbody tr').length === 3, null, { timeout: 8000 }); ok('gerente lista a Visão Externa', true); await G.screenshot({ path: F + '/ger-ve.png' });
  await G.click('#menu a:has-text("Cronogramas")'); await G.waitForSelector('#abas a'); ok('gerente vê cronogramas', !(await G.locator('#abas .nova, #abas button').count()), 0);
  await G.evaluate(() => { location.hash = 'administracao'; }); await G.waitForTimeout(800); ok('gerente não abre Administração', !await G.locator('#admin form').count() && !G.erros.length, G.erros); }
// carrega o arquivo e confere a ligação com a obra
await A.setInputFiles('#admin input[type=file]', '/home/user/src/c19.html'); await A.waitForFunction(() => !document.querySelector('#quadro').hidden, null, { timeout: 8000 }); await A.waitForTimeout(1000);
ok('arquivo carregado vira a aba da obra', (await abas(A)).includes('City Park — Torre 3 Royal') && /19/.test(await crono(A)) && /#cronograma-city-park-torre-3-royal$/.test(A.url()), [await abas(A), A.url()]);
await A.click('#menu a:has-text("Controle")'); await A.waitForTimeout(2500); const f = A.frames()[1]; await f.evaluate(() => setEmp('t3')); await f.evaluate(async () => { const d = (await db.doc('crono/t3').get()).data(); window.__c = d; });
ok('ficha da obra fica publicada', await f.evaluate(() => __c.status === 'publicado' && __c.url === '#cronograma-city-park-torre-3-royal' && __c.kickoff === '2027-03-01'), 0);
const slug = await A.evaluate(async () => { for (const k in sessionStorage) { try { const t = JSON.parse(sessionStorage[k]).access_token; if (t) { const r = await fetch(CITY_CONFIG.url + '/rest/v1/externas?emp_id=eq.t3&select=slug', { headers: { apikey: CITY_CONFIG.chave, authorization: 'Bearer ' + t } }); return (await r.json())[0]?.slug; } } catch (e) {} } });
const P = await (await b.newContext()).newPage(); await P.goto('http://127.0.0.1:8099/visao-externa/?obra=' + slug); await P.waitForSelector('#quadro:not([hidden])'); await P.waitForTimeout(2000); ok('Visão externa da obra mostra o cronograma novo', P.frames().length === 3, [slug, P.frames().length]);
ok('sem erros', !A.erros.length && !N.erros.length, [A.erros, N.erros]); await b.close(); console.log(falhas ? falhas + ' falha(s)' : 'tudo ok');
