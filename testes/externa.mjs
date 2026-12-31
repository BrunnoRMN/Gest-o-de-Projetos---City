// Visão externa: gerada ao abrir o painel, refeita ao salvar, aberta sem login
import { createRequire } from 'module';
const req = createRequire('/home/user/tools/'); const { chromium } = req('playwright-core');
let falhas = 0; const ok = (n, c, x) => { console.log((c ? 'ok    ' : 'FALHA ') + n, c ? '' : JSON.stringify(x)); if (!c) falhas++; };
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const c = await b.newContext({ viewport: { width: 1400, height: 850 } }); const p = await c.newPage(); const erros = [];
p.on('pageerror', e => erros.push(e.message)); p.on('console', m => { if (/Visão externa/.test(m.text())) erros.push(m.text()); });
await c.route(/cdnjs/, r => r.fulfill({ path: '/home/user/tools/node_modules/' + (/xlsx/.test(r.request().url()) ? 'xlsx/dist/xlsx.full.min.js' : 'chart.js/dist/chart.umd.js'), contentType: 'text/javascript' }));
await c.route(/fonts\.g/, r => r.abort());
await p.goto('http://127.0.0.1:8099/'); await p.fill('#l-email', 'admin@teste.com'); await p.fill('#l-senha', 'senha-admin-123'); await p.click('#f-login button');
await p.waitForTimeout(1500);
const f = p.frames().find(x => x.parentFrame() === p.mainFrame());
let links = {}; for (let i = 0; i < 40; i++) { links = await f.evaluate(() => EXT_LINKS).catch(() => ({})); if (Object.keys(links).length === 3 && !Object.values(links).some(l => /claude/.test(l))) break; await p.waitForTimeout(500); }
ok('três páginas geradas e botões do painel apontam para o site', Object.keys(links).length === 3 && Object.values(links).every(l => /visao-externa\/\?obra=/.test(l)), links);
ok('painel aberto não foi afetado pelo gerador', await f.evaluate(() => isWriter && Object.keys(EMPS).length === 3));
const pub = await b.newContext({ viewport: { width: 1300, height: 850 } }); await pub.route(/fonts\.g/, r => r.abort());
const textos = {};
async function dentro(q) { for (let i = 0; i < 60; i++) { for (const z of q.frames()) if (z.parentFrame() === q.mainFrame() && await z.evaluate(() => !!document.getElementById('p-nom') && document.readyState === 'complete').catch(() => false)) return z; await q.waitForTimeout(100); } throw Error('página externa não abriu'); }
for (const [id, l] of Object.entries(links)) {
  const q = await pub.newPage(); const er = []; q.on('pageerror', e => er.push(e.message)); await q.goto(l); await q.waitForSelector('#quadro:not([hidden])'); await q.waitForTimeout(700);
  const x = await dentro(q); textos[id] = await x.evaluate(() => Object.fromEntries(['info', 'crono', 'ent', 'nom'].map(t => [t, document.getElementById('p-' + t).textContent.replace(/\s+/g, ' ').trim()])));
  await x.click('[data-t=crono]'); await q.waitForTimeout(1500); await q.screenshot({ path: '/tmp/fotos/ext-' + id + '.png' });
  ok(id + ': abre sem login, sem botão de edição nem link para o painel', !er.length && await x.evaluate(() => !document.querySelector('#p-info button, #p-ent button') && !document.querySelector('a[href]')), er);
  const g = q.frames().find(z => z.parentFrame() && z.parentFrame() !== q.mainFrame()); ok(id + ': Gantt ' + (g ? 'completo' : 'do painel'), id === 't3' ? !g : !!g && await g.evaluate(() => document.querySelectorAll('.g-inner *').length > 200)); await q.close();
}
// compara com as páginas atuais do Claude
const mapa = { emp_1791379507396: 'e39', emp_1792695912476: 'e19', t3: 'et3' };
for (const [id, arq] of Object.entries(mapa)) { const q = await pub.newPage(); await q.goto('file:///home/user/src/' + arq + '.html'); const t = await q.evaluate(() => Object.fromEntries(['info', 'ent', 'nom'].map(t => [t, document.getElementById('p-' + t).textContent.replace(/\s+/g, ' ').trim()]))); for (const k in t) if (t[k] !== textos[id][k]) { let i = 0; while (t[k][i] === textos[id][k][i]) i++; console.log('difere', id, k, '| hoje:', t[k].slice(i - 30, i + 60), '| novo:', textos[id][k].slice(i - 30, i + 60)); } else console.log('igual ', id, k); }
await f.evaluate(() => { const r = EMPS.t3[Object.keys(EMPS.t3).find(k => k === 'PPE')] || Object.values(EMPS.t3).find(v => v && v.PPE).PPE; r[0].resp = 'EMPRESA TESTE X'; return persist(); }).catch(e => ok('editar', false, e.message));
await p.waitForTimeout(7000); const q = await pub.newPage(); await q.goto(links.t3); 
ok('salvar no painel atualiza a página externa, mesmo link', /EMPRESA TESTE X/.test(await (await dentro(q)).evaluate(() => document.body.textContent)));
// Faixa com TAG, nome e imagem da aba Informações; muda quando elas mudam
const faixa = async (larg, foto) => { const q = await pub.newPage(); await q.setViewportSize({ width: larg, height: 900 }); await q.goto(links.t3); const z = await dentro(q); await q.waitForTimeout(400); if (foto) await q.screenshot({ path: '/tmp/fotos/' + foto });
  const r = await z.evaluate(() => { const b = document.querySelector('.xb'); return { nome: b.textContent.trim(), foto: b.classList.contains('foto') && /data:image/.test(b.firstElementChild.style.backgroundImage), estreito: ['info', 'crono', 'ent', 'nom'].filter(t => { const p = document.getElementById('p-' + t), h = p.hidden; p.hidden = false; const w = p.clientWidth, m = Math.max(...[...p.children].map(e => e.getBoundingClientRect().width)); p.hidden = h; return m < w - 60; }), rolagem: document.documentElement.scrollWidth - innerWidth }; }); await q.close(); return r; };
const imagem = 'data:image/jpeg;base64,' + (await import('fs')).readFileSync(process.argv[2] || '/tmp/fachada.jpg').toString('base64');
await f.evaluate(async img => { await db.doc('emp-info/t3').set({ ...EMPS.t3.info, tag: 'VB9', nomeComercial: 'Royal Teste' }); await db.doc('emp-img/t3').set({ img, savedAt: 'x' }); }, imagem); await p.waitForTimeout(8000);
let v = await faixa(1900, 'ext-faixa.png'); ok('nome e imagem alterados chegam à Visão externa, na largura toda', v.nome === 'VB9 - Royal Teste' && v.foto && !v.estreito.length && v.rolagem <= 0, v);
v = await faixa(390, 'ext-faixa-cel.png'); ok('faixa no celular sem rolagem lateral', v.foto && v.rolagem <= 0, v);
await f.evaluate(() => db.doc('emp-img/t3').delete()); await p.waitForTimeout(8000); v = await faixa(1400); ok('imagem removida sai da Visão externa', !v.foto, v);
const n = await pub.newPage(); await n.goto('http://127.0.0.1:8099/visao-externa/?obra=city-39'); await n.waitForTimeout(800); ok('link inválido avisa', /não encontrada/.test(await n.textContent('#aviso')));
ok('sem erros', !erros.length, erros); await b.close(); console.log(falhas ? falhas + ' falha(s)' : 'tudo ok'); process.exit(falhas ? 1 : 0);
