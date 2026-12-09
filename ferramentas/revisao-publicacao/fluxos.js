const { chromium } = require('playwright');const http=require('http'),fs=require('fs'),path=require('path');
const root=process.env.APP_DIR||require('path').join(__dirname,'../../app');const port=8801;
const types={'.html':'text/html','.js':'text/javascript','.json':'application/json','.jpg':'image/jpeg','.webp':'image/webp','.svg':'image/svg+xml','.pdf':'application/pdf'};
const srv=http.createServer((q,r)=>{let p=decodeURIComponent(q.url.split('?')[0]);if(p.endsWith('/'))p+='index.html';const f=path.join(root,p);fs.readFile(f,(e,d)=>{if(e){r.writeHead(404);return r.end()}r.writeHead(200,{'Content-Type':types[path.extname(f)]||'application/octet-stream'});r.end(d)})}).listen(port);
let ok=0,fail=0;const chk=(c,m)=>{if(c){ok++;console.log('ok  ',m)}else{fail++;console.log('FALHA',m)}};
async function ctx(b,init){const c=await b.newContext({viewport:{width:390,height:844}});if(init)await c.addInitScript(init);const pg=await c.newPage();const errs=[];pg.on('pageerror',e=>errs.push(e.message));return {c,pg,errs}}
const dlgT=pg=>pg.evaluate(()=>document.querySelector('#plDlg').classList.contains('hide')?null:document.querySelector('#plDlgT').textContent);
const fechar=pg=>pg.evaluate(()=>document.querySelector('#plDlg').classList.add('hide'));
(async()=>{const b=await chromium.launch();
 // 1) sem Claude e sem servidor = plano grátis
 {const {c,pg,errs}=await ctx(b);await pg.goto(`http://localhost:${port}/`);await pg.waitForTimeout(800);
  chk(await pg.evaluate(()=>location.hash===''&&!document.querySelector('#v-planos').classList.contains('hide')),'1ª visita abre a página de venda');
  await pg.evaluate(()=>location.hash='trilha');await pg.waitForTimeout(400);
  chk(await pg.locator('#v-trilha .tr-lock').count()===5,'trilha: 5 etapas com selo Essencial');
  await pg.evaluate(()=>JP_TRILHA.abrir('cheio'));await pg.waitForTimeout(300);
  chk((await dlgT(pg)||'').includes('etapa'),'etapa paga abre a oferta');await fechar(pg);
  await pg.evaluate(()=>JP_TRILHA.abrir('no'));await pg.waitForTimeout(500);
  chk(await dlgT(pg)===null&&(await pg.locator('#trDet').innerText()).includes('Nó francês'),'etapa grátis (nó francês) abre');
  chk(await pg.evaluate(()=>PLANO.aula('aula1')&&!PLANO.aula('aula5')&&PLANO.ponto('no_frances')&&!PLANO.ponto('haste')),'vídeo-aulas e pontos: grátis x pago');
  let r=[];for(let i=0;i<6;i++)r.push(await pg.evaluate(i=>PLANO.gate('risco','r'+i),i));
  chk(r.slice(0,5).every(Boolean)&&r[5]===false,'5 moldes grátis, o 6º abre a oferta');await fechar(pg);
  chk(await pg.evaluate(()=>PLANO.gate('risco','r0')),'baixar de novo o mesmo molde não conta');
  chk(await pg.evaluate(async()=>(await PLANO.gate('passo','a'))&&!(await PLANO.gate('passo','b'))),'1 passo a passo grátis');await fechar(pg);
  await pg.evaluate(()=>location.hash='planos');await pg.waitForTimeout(300);
  await pg.click('[data-lista="gerador-foto"]');await pg.waitForTimeout(200);
  chk((await dlgT(pg)||'').includes('foto'),'lista de espera do gerador abre');
  await pg.fill('#plDlg input[type=email]','teste@exemplo.com');await pg.click('#plDlg [type=submit]');await pg.waitForTimeout(200);
  chk((await pg.locator('#plDlg .err').innerText()).includes('Marque'),'pede consentimento antes de salvar');
  await fechar(pg);
  await pg.evaluate(()=>location.hash='legal');await pg.waitForTimeout(300);
  const t=await pg.locator('#v-legal').innerText();chk(t.includes('Política de privacidade')&&t.includes('art. 49'),'termos e privacidade renderizam');
  await pg.evaluate(()=>location.hash='prompt');await pg.waitForTimeout(300);chk(await pg.evaluate(()=>location.hash==='#inicio'),'prompt da Flora fechado para alunas');
  chk(await pg.evaluate(()=>![...document.querySelectorAll('#subnav a')].some(a=>a.hash==='#prompt')),'subnav sem prompt');
  chk(errs.length===0,'sem erros de página: '+errs.join(' | '));await c.close()}
 // 2) site com aluna Essencial
 const site=(eu)=>`window.FLORA_PLATAFORMA={eu:async()=>(${JSON.stringify(eu)})};`;
 {const {c,pg,errs}=await ctx(b,site({plano:'essencial',expira:'2027-12-09T00:00:00Z',email:'a@b.com',admin:false}));
  await pg.route('**/api/checkout',r=>r.fulfill({status:200,contentType:'application/json',body:JSON.stringify({url:'about:blank#checkout'})}));
  await pg.goto(`http://localhost:${port}/#inicio`);await pg.waitForTimeout(800);
  chk(await pg.evaluate(()=>PLANO.completo()&&PLANO.etapa('cheio')&&PLANO.aula('aula12')),'site: Essencial libera tudo');
  await pg.evaluate(()=>location.hash='risco');await pg.waitForTimeout(400);
  chk(await pg.evaluate(()=>location.hash==='#planos')&&(await dlgT(pg)||'').includes('foto'),'site: Criar meu risco vira lista de espera');await fechar(pg);
  await pg.evaluate(()=>location.hash='cores');await pg.waitForTimeout(300);
  chk(await pg.evaluate(()=>![...document.querySelectorAll('#subnav a')].some(a=>a.hash==='#risco')),'site: subnav sem Criar meu risco');
  await pg.evaluate(()=>location.hash='ateli');await pg.waitForTimeout(300);chk((await pg.locator('#atPlano').innerText()).includes('Flora Essencial'),'Meu Ateliê mostra o acesso e a validade');
  chk(errs.length===0,'sem erros: '+errs.join('|'));await c.close()}
 // 3) site com aluna grátis compra o Essencial
 {const {c,pg,errs}=await ctx(b,site({plano:'gratis',email:'a@b.com'}));let corpo=null;
  await pg.route('**/api/checkout',r=>{corpo=r.request().postDataJSON();r.fulfill({status:200,contentType:'application/json',body:JSON.stringify({url:'/#pago'})})});
  await pg.goto(`http://localhost:${port}/#planos`);await pg.waitForTimeout(800);
  await pg.click('[data-oferta="essencial"]');await pg.waitForTimeout(800);
  chk(corpo&&corpo.oferta==='essencial','botão Quero o Essencial chama o checkout com a oferta');
  chk(await pg.evaluate(()=>location.hash==='#pago'),'redireciona para o pagamento');
  await pg.goto(`http://localhost:${port}/#planos`);await pg.reload();await pg.waitForTimeout(600);
  await pg.route('**/api/ativar',r=>r.fulfill({status:400,contentType:'application/json',body:JSON.stringify({erro:'Código não encontrado.'})}));
  await pg.fill('#plCod','FLORA-AAAA-BBBB');await pg.click('#plAtiva [type=submit]');await pg.waitForTimeout(400);
  chk((await pg.locator('#plAtivaMsg').innerText()).includes('não encontrado'),'código inválido mostra o erro do servidor');
  chk(errs.length===0,'sem erros: '+errs.join('|'));await c.close()}
 // 4) dona no site vê pendências e simula
 {const {c,pg,errs}=await ctx(b,site({plano:'gratis',email:'r@x.com',admin:true}));await pg.goto(`http://localhost:${port}/#planos`);await pg.waitForTimeout(800);
  chk(await pg.locator('#plDona').isVisible(),'dona vê o quadro de pendências');
  await pg.click('#plDona [data-sim="completo"]');await pg.waitForTimeout(200);chk(await pg.evaluate(()=>PLANO.completo()),'dona simula acesso completo');
  chk(errs.length===0,'sem erros');await c.close()}
 console.log(`\n${ok} ok, ${fail} falhas`);await b.close();srv.close();process.exit(fail?1:0)})();
