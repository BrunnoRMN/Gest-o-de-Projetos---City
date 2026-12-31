// Topo do Controle de Entregas: troca de obra, nome e imagem salvos, outra pessoa vendo, celular
import { createRequire } from 'module';
const { chromium } = createRequire('/home/user/tools/')('playwright-core'); const fs = await import('fs');
const F = '/tmp/fotos', FACHADA = process.argv[2]; let falhas = 0;
const ok = (n, c, x) => { console.log((c ? 'ok    ' : 'FALHA ') + n, c ? '' : JSON.stringify(x)); if (!c) falhas++; };
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
async function pessoa(email, senha, larg = 1400) {
  const c = await b.newContext({ viewport: { width: larg, height: 760 } }), p = await c.newPage(); p.erros = []; p.on('pageerror', e => p.erros.push(e.message));
  await c.route(/cdnjs/, r => r.fulfill({ path: '/home/user/tools/node_modules/chart.js/dist/chart.umd.js', contentType: 'text/javascript' })); await c.route(/fonts\.g/, r => r.abort());
  await p.goto('http://127.0.0.1:8099/'); await p.fill('#l-email', email); await p.fill('#l-senha', senha); await p.click('#f-login button');
  for (let i = 0; i < 60; i++) { const f = p.frames()[1]; if (f && await f.evaluate(() => typeof EMPS !== 'undefined' && !!db && Object.keys(EMPS).length > 0 && !!document.querySelector('.topo-nome')?.textContent).catch(() => false)) return [p, f]; await p.waitForTimeout(250); }
  await p.screenshot({ path: F + '/topo-falha.png' }); throw Error('painel não abriu para ' + email + ' ' + p.erros);
}
const ver = f => f.evaluate(() => ({ nome: document.querySelector('.topo-nome').textContent, img: !!document.querySelector('.topo-img').style.backgroundImage, semImg: document.querySelector('.hdr').classList.contains('sem-img') }));
const [A, f] = await pessoa('admin@teste.com', 'senha-admin-123');
const ordem = await f.evaluate(() => ['emp-bar', 'btn-metas', 'tabs-bar'].map(i => document.getElementById(i).getBoundingClientRect().top));
ok('ordem: edificações, faixa, abas', ordem[0] < ordem[1] && ordem[1] < ordem[2], ordem);
ok('logo e título antigos não aparecem', !await f.locator('.hdr-logo').isVisible() && !await f.locator('.hdr-title').isVisible());
ok('botões da direita continuam', await f.locator('#btn-metas').isVisible() && await f.locator('.exp-menu').isVisible());
await f.click('.exp-menu .btn'); await A.waitForTimeout(150);
ok('menu Exportar abre inteiro e clicável', await f.evaluate(() => [...document.querySelectorAll('#exp-drop button')].every(x => { const r = x.getBoundingClientRect(), e = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return x.contains(e); })));
await A.screenshot({ path: F + '/topo-exportar.png' }); await f.click('.topo-nome');
await f.click('#emp-btns button:has-text("City 19")'); await A.waitForTimeout(500);
let v = await ver(f); ok('obra sem nome comercial e sem imagem', v.nome === 'C19 - City 19' && v.semImg, v); await A.screenshot({ path: F + '/topo-19.png' });
await f.click('#emp-btns button:has-text("City 39")'); await f.click('#tab-informacoes'); await A.waitForTimeout(500);
await f.evaluate(async d => { const id = activeEmp; await db.doc('emp-info/' + id).set({ ...EMPS[id].info, nomeComercial: 'City Code Ricardo Paranhos' }); }, 0);
v = await ver(f); ok('nome salvo aparece na hora', v.nome === 'C39 - City Code Ricardo Paranhos', v);
await f.setInputFiles('input[type=file][accept*=image]', FACHADA); await A.waitForTimeout(1500);
v = await ver(f); ok('imagem enviada aparece na hora', v.img && !v.semImg, v); await A.screenshot({ path: F + '/topo-39.png' });
const [E, fe] = await pessoa('editor@teste.com', 'senha-editor-1', 390); await fe.evaluate(() => setEmp(Object.keys(EMPS).find(i => EMPS[i].nome === 'City 39'))); await E.waitForTimeout(800);
v = await ver(fe); ok('outra pessoa vê nome e imagem', v.img && v.nome === 'C39 - City Code Ricardo Paranhos', v); await E.screenshot({ path: F + '/topo-cel.png' });
await f.evaluate(() => db.doc('emp-img/' + activeEmp).delete()); v = await ver(f); ok('imagem removida sai da faixa', !v.img && v.semImg, v);
ok('sem erros na tela', !A.erros.length && !E.erros.length, [A.erros, E.erros]);
await b.close(); console.log(falhas ? falhas + ' falha(s)' : 'tudo ok');
