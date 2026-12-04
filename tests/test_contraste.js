// Prueba de navegador con datos ficticios: contraste de colores calculados.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const css=fs.readFileSync(path.join(__dirname,'..','styles.css'),'utf8');
(async()=>{
 const browser=await chromium.launch({headless:true});
 try{
  const page=await browser.newPage();
  await page.setContent('<style>'+css+'</style><main><nav><button class="nav-link active">Historial</button></nav><div class="table-scroll"><table class="data-table"><thead><tr><th>Medicamento</th></tr></thead><tbody><tr><td>Dato ficticio</td></tr><tr><td>Otro dato ficticio</td></tr></tbody></table></div><article class="treatment-card"><h3>Tratamiento ficticio</h3><p>Detalle</p><span class="schedule-chip">08:00</span><span class="muted">Tomas</span></article><div class="empty-state">Sin datos</div><div class="metric-card"><strong>30</strong><p>Usuarios</p><small>Total</small></div><div class="tips-card"><ol class="steps"><li>Ejemplo</li></ol></div><input placeholder="Ejemplo"><button class="btn btn-primary">Guardar</button><button class="btn btn-soft">Ver</button><button class="btn btn-danger">Eliminar</button><div class="chat-burbuja propia"><p>Mensaje ficticio</p></div><div class="status-badge available">Confirmada</div><div class="chart-card"><svg><text class="chart-label">Gráfico</text></svg></div></main>');
  const selectors=['.nav-link.active','.data-table th','.data-table tr:nth-child(1) td','.data-table tbody tr:nth-child(2) td','.treatment-card h3','.treatment-card p','.schedule-chip','.muted','.empty-state','.metric-card strong','.metric-card p','.metric-card small','.steps li','input','input::placeholder','.btn-primary','.btn-soft','.btn-danger','.chat-burbuja p','.status-badge','.chart-label'];
  for(const theme of ['normal','negro','verde','rojo','azul','blanco']){
   await page.evaluate(theme=>document.body.className=theme==='normal'?'':'high-contrast theme-'+theme,theme);
   await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
   for(const selector of selectors){
    const result=await page.evaluate(selector=>{
     const placeholder=selector.endsWith('::placeholder');
     const el=document.querySelector(selector.replace('::placeholder',''));
     const fg=getComputedStyle(el,placeholder?'::placeholder':null)[el instanceof SVGElement?'fill':'color'];
     let bg='rgb(255, 255, 255)';
     for(let p=el;p;p=p.parentElement){const color=getComputedStyle(p).backgroundColor;if(color!=='rgba(0, 0, 0, 0)'&&color!=='transparent'){bg=color;break;}}
     function lum(s){const rgb=s.match(/[\d.]+/g).slice(0,3).map(Number).map(x=>{x/=255;return x<=0.04045?x/12.92:((x+0.055)/1.055)**2.4;});return rgb[0]*.2126+rgb[1]*.7152+rgb[2]*.0722;}
     const a=lum(fg),b=lum(bg);return {fg,bg,ratio:(Math.max(a,b)+.05)/(Math.min(a,b)+.05)};
    },selector);
    if(theme!=='normal')assert.ok(result.ratio>=4.5,theme+' '+selector+' '+JSON.stringify(result));
    // En el tema base no se cambia su diseño; verificar los dos casos reportados.
    else if(['.data-table th','.data-table tr:nth-child(1) td','.treatment-card h3'].includes(selector))assert.ok(result.ratio>=4.5,theme+' '+selector+' '+JSON.stringify(result));
   }
   console.log('Tema '+theme+' verificado');
  }
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exit(1);});
