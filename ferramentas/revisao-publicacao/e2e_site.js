const { chromium } = require('playwright');
const B='http://localhost:3999';let ok=0,f=0;const chk=(c,m)=>{c?ok++:f++;console.log(c?'ok  ':'FALHA',m)};
(async()=>{const b=await chromium.launch();
for(const vp of [{width:390,height:844},{width:1280,height:900}]){
const pg=await (await b.newContext({viewport:vp})).newPage();const errs=[];pg.on('pageerror',e=>errs.push(e.message));
const em=`aluna${vp.width}@exemplo.com`;
await pg.goto(B+'/');chk((await pg.title()).includes('primeiro bordado'),'página de venda pública abre');
chk(await pg.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'venda sem rolagem lateral '+vp.width);
await pg.click('#gratis [data-acao=gratis]');await pg.fill('#dlgE',em);await pg.click('#dlgB');
chk((await pg.locator('#dlgMsg').innerText()).includes('aceite'),'cadastro exige aceite');
await pg.check('#dlgOk');await pg.click('#dlgB');await pg.waitForSelector('#devLink');
await pg.click('#devLink');await pg.waitForURL(/\/app\//);await pg.waitForTimeout(1500);
chk(await pg.evaluate(()=>window.PLANO&&PLANO.atual()==='gratis'),'aluna grátis entra no app com plano grátis');
chk(await pg.evaluate(()=>PLANO.etapa('no')&&!PLANO.etapa('cheio')),'grátis: nó francês aberto, ponto cheio fechado');
await pg.evaluate(()=>location.hash='planos');await pg.waitForTimeout(400);
await pg.click('#plCardsEl [data-oferta=essencial]');await pg.waitForURL(/compra\/teste/);
chk(true,'Quero o Essencial leva ao checkout (modo teste)');
await pg.getByText('Simular pagamento aprovado').click();await pg.waitForTimeout(800);
await pg.goto(B+'/app/#ateli');await pg.waitForTimeout(1500);
chk(await pg.evaluate(()=>PLANO.atual()==='completo'),'depois do pagamento: acesso completo');
chk((await pg.locator('#atPlano').innerText()).includes('Flora Essencial'),'Meu Ateliê mostra Flora Essencial e validade');
await pg.evaluate(()=>location.hash='risco');await pg.waitForTimeout(500);chk(await pg.evaluate(()=>location.hash==='#planos'),'no site, Criar meu risco vira em breve');
chk(errs.length===0,'sem erros de página '+errs.join('|'));}
console.log(`${ok} ok, ${f} falhas`);await b.close();process.exit(f?1:0)})();
