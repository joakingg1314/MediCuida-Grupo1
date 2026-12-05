/* GA4: únicamente página pública, consentimiento por visita, eventos predefinidos. */
'use strict';
(() => {
  const ID = 'G-SLN2PLK9JH';
  const disableKey = 'ga-disable-' + ID;
  window[disableKey] = true;
  const status = document.getElementById('analytics-status');
  let enabled = false, loaded = false, tag = null;
  const cleanURL = location.origin + '/estadisticas-demo';
  const allowed = new Set(['presentation','features','accessibility']);
  function gtag(){window.dataLayer.push(arguments);}
  function accept(){
    if (enabled) return;
    enabled = true;
    window[disableKey] = false;
    if (!loaded) {
      window.dataLayer = [];
      window.gtag = gtag;
      gtag('consent','default',{analytics_storage:'denied',ad_storage:'denied',ad_user_data:'denied',ad_personalization:'denied'});
      gtag('consent','update',{analytics_storage:'granted'});
      gtag('js',new Date());
      gtag('config',ID,{send_page_view:false,allow_google_signals:false,allow_ad_personalization_signals:false,page_location:cleanURL,page_referrer:'',page_title:'Demostración académica'});
      tag=document.createElement('script');
      tag.async=true;tag.src='https://www.googletagmanager.com/gtag/js?id='+ID;
      tag.referrerPolicy='no-referrer';
      tag.onerror=()=>{
        if(!enabled) return;
        enabled=false;
        loaded=false;
        window[disableKey]=true;
        tag.remove();
        status.textContent='No se pudo cargar Analytics. Puede estar bloqueado por el navegador. La medición está desactivada.';
      };
      loaded=true;
      document.head.append(tag);
    } else {
      gtag('consent','update',{analytics_storage:'granted'});
    }
    gtag('event','page_view',{page_location:cleanURL,page_referrer:'',page_title:'Demostración académica'});
    if(enabled) status.textContent='Medición autorizada para esta visita; la recepción de eventos se comprueba en Analytics.';
  }
  function deny(){
    enabled=false;
    window[disableKey]=true;
    if(loaded) gtag('consent','update',{analytics_storage:'denied',ad_storage:'denied',ad_user_data:'denied',ad_personalization:'denied'});
    // Eliminar las cookies de GA del origen cuando sean accesibles.
    document.cookie.split(';').map(x=>x.split('=')[0].trim()).filter(x=>/^_ga(?:_|$)/.test(x)).forEach(name=>{
      document.cookie=name+'=; Max-Age=0; Path=/; SameSite=Lax';
      document.cookie=name+'=; Max-Age=0; Path=/; Domain='+location.hostname+'; SameSite=Lax';
    });
    status.textContent='Medición desactivada.';
  }
  document.getElementById('analytics-accept').addEventListener('click',accept);
  document.getElementById('analytics-deny').addEventListener('click',deny);
  document.querySelectorAll('[data-demo-action]').forEach(button=>{
    button.addEventListener('click',()=>{
      const action=button.dataset.demoAction;
      if(!allowed.has(action)) return;
      document.getElementById('demo-result').textContent='Ejemplo seleccionado: '+button.textContent;
      if(enabled) gtag('event','demo_click',{demo_section:action,page_location:cleanURL,page_referrer:''});
    });
  });
  document.getElementById('demo-return').addEventListener('click',()=>{window[disableKey]=true;enabled=false;});
})();
