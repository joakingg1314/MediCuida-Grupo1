/* MediCuida · Grupo 1 · Frontend conectado a API Python con SQLite y copia de respaldo en PostgreSQL.
   Inventario FICTICIO. NO es un sistema clínico ni oficial del MINSA. */
'use strict';

(() => {
  const TREAT_KEY = 'medicuida_tratamientos_demo_v1';
  const PREF_KEY = 'medicuida_preferencias_demo_v1';
  const VISTAS = ['inicio','consulta','dashboard','inventario','tratamientos','historial','ayuda','blog','perfil'];
  const VISTAS_NO_MEDICO = ['inicio','consulta','tratamientos','historial','ayuda','blog','perfil'];
  let rolActual = null;
  const puedeAbrirVista = nombre => VISTAS.includes(nombre) && (rolActual === 'medico' || VISTAS_NO_MEDICO.includes(nombre));
  function actualizarNavegacionPorRol() {
    const medico = rolActual === 'medico';
    $$('[data-medico-only]').forEach(control => {
      control.hidden = !medico;
      control.disabled = !medico;
      if (!medico) control.setAttribute('aria-hidden', 'true');
      else control.removeAttribute('aria-hidden');
    });
    $$('[data-paciente-cuidador]').forEach(control => {
      control.hidden = medico;
      control.disabled = medico;
    });
    if (!$('#aplicacion').hidden) {
      const visible = $$('.view').find(view => !view.hidden);
      const nombre = visible?.id.replace('vista-', '');
      if (nombre && !puedeAbrirVista(nombre)) mostrarVista('inicio');
    }
  }
  const ESTADOS = {
    disponible: { texto: 'Disponible', clase: 'available', color: '#199769', colorDaltonismo: '#0072B2', colorContraste: '#004B87', icono: '✓' },
    critico: { texto: 'Stock crítico', clase: 'critical', color: '#e0a12f', colorDaltonismo: '#E69F00', colorContraste: '#7A4300', icono: '!' },
    agotado: { texto: 'Sin stock', clase: 'unavailable', color: '#ca5c62', colorDaltonismo: '#CC79A7', colorContraste: '#761D37', icono: '×' }
  };

  const $ = selector => document.querySelector(selector);
  const $$ = selector => [...document.querySelectorAll(selector)];
  const create = (tag, className, text) => {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = String(text);
    return element;
  };
  const storageRead = (key, fallback) => {
    try { const content = localStorage.getItem(key); return content ? JSON.parse(content) : fallback; }
    catch { return fallback; }
  };
  const storageWrite = (key, value) => {
    try { localStorage.setItem(key, JSON.stringify(value)); return true; }
    catch { aviso('El navegador no permitió guardar los datos locales.'); return false; }
  };
  let inventario = [];
  async function api(path, options = {}) {
    let response;
    try {
      response = await fetch(path, {
        ...options,
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', ...(options.headers || {}) }
      });
    } catch {
      throw new Error('No hay conexión con MediCuida. Comprueba tu conexión e intenta nuevamente.');
    }
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || `Error del servidor (${response.status}).`);
    return result;
  }
  const fechaLocal = date => new Intl.DateTimeFormat('es-PE', { day: '2-digit', month: 'short', year: 'numeric', hour:'2-digit', minute:'2-digit' }).format(new Date(date));
  const identificador = () => `${Date.now()}-${Math.random().toString(36).slice(2,9)}`;
  let tratamientos = storageRead(TREAT_KEY, []);
  if (!Array.isArray(tratamientos)) tratamientos = [];
  let preferencias = storageRead(PREF_KEY, { texto:'mediano', contraste:'normal', daltonismo:'ninguno', voz:false });
  if (!preferencias || typeof preferencias !== 'object') preferencias = { texto:'mediano', contraste:'normal', daltonismo:'ninguno', voz:false };
  if (typeof preferencias.texto === 'boolean') preferencias.texto = preferencias.texto ? 'grande' : 'mediano';
  if (!['mediano','grande','muy-grande'].includes(preferencias.texto)) preferencias.texto = 'mediano';
  if (typeof preferencias.contraste === 'boolean') preferencias.contraste = preferencias.contraste ? 'negro' : 'normal';
  if (!['normal','negro','verde','rojo','azul','blanco'].includes(preferencias.contraste)) preferencias.contraste = 'normal';
  if (typeof preferencias.daltonismo === 'boolean') preferencias.daltonismo = preferencias.daltonismo ? 'deuteranopia' : 'ninguno';
  if (!['ninguno','protanopia','deuteranopia','tritanopia'].includes(preferencias.daltonismo)) preferencias.daltonismo = 'ninguno';
  function colorEstado(tipo) {
    const estado = ESTADOS[tipo];
    if (!estado) return '#64748b';
    if (['negro','verde','rojo','azul'].includes(preferencias.contraste)) {
      return preferencias.daltonismo !== 'ninguno'
        ? ({disponible:'#90d5ff',critico:'#ffd580',agotado:'#f8b0e3'})[tipo]
        : ({disponible:'#86efac',critico:'#fcd34d',agotado:'#fda4af'})[tipo];
    }
    if (preferencias.contraste !== 'normal') return estado.colorContraste;
    if (preferencias.daltonismo !== 'ninguno') return estado.colorDaltonismo;
    return estado.color;
  }
  let toastTimer;

  function aviso(texto) {
    const toast = $('#toast');
    toast.textContent = texto;
    toast.hidden = false;
    hablar(texto);
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toast.hidden = true; }, 4300);
  }
  function hablar(texto) {
    if (!preferencias.voz || !('speechSynthesis' in window)) return;
    try {
      window.speechSynthesis.cancel();
      const frase = new SpeechSynthesisUtterance(texto);
      frase.lang = 'es-PE'; frase.rate = 0.92;
      window.speechSynthesis.speak(frase);
    } catch { /* Síntesis no soportada: se mantiene el aviso visual. */ }
  }

  // ------------------------ REGISTRO E INICIO DE SESIÓN ------------------------
  function actualizarDatosUsuario(usuario) {
    usuarioActual = usuario || null;
    rolActual = usuario && ['paciente','cuidador','ambos','medico'].includes(usuario.rol) ? usuario.rol : null;
    actualizarNavegacionPorRol();
    const nombreCompleto = usuario ? `${usuario.nombres} ${usuario.apellidos}`.trim() : 'Usuario';
    $('#usuario-chip').textContent = nombreCompleto || 'Usuario';
    $('#perfil-nombres').textContent = usuario?.nombres || '-';
    $('#perfil-apellidos').textContent = usuario?.apellidos || '-';
    $('#perfil-dni').textContent = usuario?.dni || '-';
    $('#perfil-correo').textContent = usuario?.correo || '-';
    $('#perfil-telefono-texto').textContent = usuario?.telefono || 'No registrado';
    $('#perfil-telefono').value = usuario?.telefono || '';
    const nombresRoles = { paciente:'Paciente', cuidador:'Cuidador', ambos:'Paciente y Cuidador', medico:'Médico' };
    $('#perfil-rol').textContent = nombresRoles[usuario?.rol] || '-';
    $('#perfil-cuidador').hidden = usuario?.rol !== 'cuidador';
    $('#perfil-medico').hidden = usuario?.rol !== 'medico';
    $('#perfil-dni-paciente').textContent = usuario?.dni_paciente || '-';
    $('#perfil-ruc').textContent = usuario?.ruc || '-';
    $('#perfil-puesto').textContent = usuario?.puesto || '-';
    $('#perfil-cuidador').hidden = !['cuidador','ambos'].includes(usuario?.rol);
    actualizarFormulariosPorRol();
  }
  function alternarAuth(modo) {
    const esLogin = modo === 'login';
    $('#panel-login').hidden = !esLogin;
    $('#panel-registro').hidden = esLogin;
    $('#tab-login').classList.toggle('active', esLogin);
    $('#tab-registro').classList.toggle('active', !esLogin);
    $('#tab-login').setAttribute('aria-selected', String(esLogin));
    $('#tab-registro').setAttribute('aria-selected', String(!esLogin));
    (esLogin ? $('#dni-login') : $('#reg-nombres')).focus();
  }
  function actualizarCamposRol() {
    const rol = $('#reg-rol').value;
    const cuidador = rol === 'cuidador';
    const medico = rol === 'medico';
    $('#reg-campos-cuidador').hidden = !cuidador;
    $('#reg-campos-medico').hidden = !medico;
    ['#reg-dni-paciente'].forEach(id => {
      $(id).disabled = !cuidador;
      $(id).required = cuidador;
    });
    ['#reg-ruc','#reg-puesto','#reg-invitacion'].forEach(id => {
      $(id).disabled = !medico;
      $(id).required = medico;
    });
  }
  $('#reg-rol').addEventListener('change', actualizarCamposRol);
  function mostrarAplicacion() {
    $('#pantalla-login').hidden = true;
    $('#aplicacion').hidden = false;
    mostrarVista('inicio');
  }
  function mostrarLogin() {
    $('#aplicacion').hidden = true;
    $('#pantalla-login').hidden = false;
    $('#form-login').reset();
    $('#form-registro').reset();
    actualizarCamposRol();
    $('#error-login').hidden = true;
    $('#error-registro').hidden = true;
    $('#ok-registro').textContent = '';
    alternarAuth('login');
    window.scrollTo(0,0);
  }
  $$('.auth-tab').forEach(btn => btn.addEventListener('click', () => alternarAuth(btn.dataset.auth)));
  $('#form-login').addEventListener('submit', async event => {
    event.preventDefault();
    const error = $('#error-login');
    const boton = $('#form-login button[type="submit"]');
    boton.disabled = true;
    error.hidden = true;
    try {
      const respuesta = await api('/api/login', {
        method: 'POST',
        body: JSON.stringify({ dni: $('#dni-login').value.trim(), contrasena: $('#contrasena-login').value })
      });
      actualizarDatosUsuario(respuesta.usuario);
      await cargarInventario();
      $('#contrasena-login').value = '';
      mostrarAplicacion();
      aviso('Bienvenido a MediCuida. Inventario cargado correctamente.');
    } catch (err) {
      error.textContent = err.message;
      error.hidden = false;
      hablar(err.message);
      $('#contrasena-login').value = '';
      $('#contrasena-login').focus();
    } finally {
      boton.disabled = false;
    }
  });
  $('#form-registro').addEventListener('submit', async event => {
    event.preventDefault();
    const error = $('#error-registro');
    const boton = $('#form-registro button[type="submit"]');
    boton.disabled = true;
    error.hidden = true;
    try {
      const respuesta = await api('/api/register', {
        method: 'POST',
        body: JSON.stringify({
          rol: $('#reg-rol').value,
          nombres: $('#reg-nombres').value.trim(),
          apellidos: $('#reg-apellidos').value.trim(),
          dni: $('#reg-dni').value.trim(),
          correo: $('#reg-email').value.trim(),
          telefono: $('#reg-telefono').value.trim(),
          dni_paciente: $('#reg-rol').value === 'cuidador' ? $('#reg-dni-paciente').value.trim() : null,
          ruc: $('#reg-rol').value === 'medico' ? $('#reg-ruc').value.trim() : null,
          puesto: $('#reg-rol').value === 'medico' ? $('#reg-puesto').value.trim() : null,
          invitacion: $('#reg-rol').value === 'medico' ? $('#reg-invitacion').value : '',
          contrasena: $('#reg-clave').value
        })
      });
      $('#dni-login').value = $('#reg-dni').value.trim();
      $('#contrasena-login').value = '';
      $('#form-registro').reset();
      actualizarCamposRol();
      alternarAuth('login');
      aviso(respuesta.mensaje || 'Registro completado. Ahora inicia sesión.');
    } catch (err) {
      error.textContent = err.message;
      error.hidden = false;
      hablar(err.message);
    } finally {
      boton.disabled = false;
    }
  });
  [['#ver-clave','#contrasena-login'],['#ver-clave-reg','#reg-clave']].forEach(([botonId,inputId]) => {
    $(botonId).addEventListener('click', () => {
      const input = $(inputId);
      const mostrar = input.type === 'password';
      input.type = mostrar ? 'text' : 'password';
      $(botonId).textContent = mostrar ? 'Ocultar' : 'Ver';
      $(botonId).setAttribute('aria-label', mostrar ? 'Ocultar contraseña' : 'Mostrar contraseña');
      hablar(mostrar ? 'Contraseña visible.' : 'Contraseña oculta.');
    });
  });
  $('#cerrar-sesion').addEventListener('click', async () => {
    try { await api('/api/logout', { method: 'POST' }); }
    catch { aviso('No se pudo contactar el servidor; reinicia la página si es necesario.'); }
    inventario = [];
    versionTratamientos++;versionHistorial++;versionAutorizaciones++;
    servidorTratamientos=[];historialActual=[];dniVistaTratamientos='';dniVistaHistorial='';
    $('#lista-tratamientos').replaceChildren();$('#tabla-historial').replaceChildren();$('#lista-autorizaciones').replaceChildren();
    $('#trat-contacto-persona').hidden=true;$('#exportar-csv').disabled=true;
    $('#clave-accesos-demo').value='';$('#autorizar-dni').value='';
    limpiarChat();
    actualizarDatosUsuario(null);
    mostrarLogin();
    aviso('Sesión cerrada correctamente.');
  });

  // ------------------------ CHAT DE DEMOSTRACIÓN ------------------------
  let chatActivo = null;
  let chatVersion = 0;
  function limpiarChat() {
    chatVersion++;
    chatActivo = null;
    $('#chat-persona').textContent = 'Selecciona una conversación';
    $('#chat-mensajes').replaceChildren(); delete $('#chat-mensajes').dataset.signature;
    $('#chat-contactos').replaceChildren();
    $('#chat-form').hidden = true;
    $('#chat-texto').value = '';
    $('#chat-estado').textContent = '';
    $('#chat-busqueda').value = '';
  }
  async function cargarChats() {
    const version = chatVersion;
    const status = $('#chat-estado');
    try {
      const q = $('#chat-busqueda').value.trim();
      const data = await api('/api/chat/buscar',{method:'POST',body:JSON.stringify({q})});
      if (version !== chatVersion) return;
      const list = $('#chat-contactos');
      list.replaceChildren();
      (data.conversaciones || []).forEach(item => {
        const button=create('button','btn btn-soft chat-contacto',item.nombre+' · DNI ••••'+item.dni_final);
        button.type='button';
        button.addEventListener('click',()=>{chatActivo=item.id;$('#chat-persona').textContent=item.nombre;$('#chat-form').hidden=false;$('#chat-texto').value='';$('#chat-mensajes').replaceChildren(); delete $('#chat-mensajes').dataset.signature;cargarMensajes();});
        list.append(button);
      });
      status.textContent = list.children.length ? '' : 'No hay conversaciones que coincidan. Se habilitan al registrar una receta.';
    } catch(e) { if(version===chatVersion) status.textContent=e.message; }
  }
  async function cargarMensajes() {
    const id=chatActivo, version=chatVersion;
    if(!id) return;
    try {
      const data=await api('/api/chat/'+id);
      if(id!==chatActivo || version!==chatVersion) return;
      const list=$('#chat-mensajes');
      const signature=JSON.stringify(data.mensajes || []);
      if(list.dataset.signature===signature) return;
      list.dataset.signature=signature;
      list.replaceChildren();
      (data.mensajes || []).forEach(m=>{
        const item=create('div',m.propio?'chat-burbuja propia':'chat-burbuja');
        item.append(create('strong','',m.propio?'Tú':'Contacto'),create('p','',m.texto),create('small','',m.fecha+' UTC'));
        list.append(item);
      });
      if(!list.children.length) list.append(create('p','','Aún no hay mensajes.'));
      list.scrollTop=list.scrollHeight;
    } catch(e) {if(version===chatVersion) $('#chat-estado').textContent=e.message;}
  }
  $('#chat-actualizar').addEventListener('click',cargarChats);
  $('#chat-busqueda').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();cargarChats();}});
  $('#chat-recargar').addEventListener('click',cargarMensajes);
  setInterval(()=>{if(chatActivo && usuarioActual && !$('#vista-blog').hidden && !$('#aplicacion').hidden && document.visibilityState==='visible') cargarMensajes();},8000);
  $('#chat-form').addEventListener('submit',async e=>{
    e.preventDefault();
    const id=chatActivo, version=chatVersion;
    if(!id) return;
    const button=e.currentTarget.querySelector('[type=submit]');
    button.disabled=true;
    try {
      await api('/api/chat/'+id,{method:'POST',body:JSON.stringify({texto:$('#chat-texto').value})});
      if(version===chatVersion && id===chatActivo){$('#chat-texto').value='';await cargarMensajes();}
    } catch(err){if(version===chatVersion) $('#chat-estado').textContent=err.message;}
    finally{button.disabled=false;}
  });
  // ------------------------ NAVEGACIÓN ------------------------
  async function registrarVisita(vista) {
    if (!usuarioActual) return;
    try { await api('/api/visitas', {method:'POST', body:JSON.stringify({vista})}); }
    catch { /* La navegación debe seguir funcionando aunque falle el contador. */ }
  }
  function anunciarVista(nombre) {
    if (!preferencias.voz) return;
    const descripciones = {
      inicio:'Aquí puedes conocer el objetivo de MediCuida y acceder rápidamente a las principales funciones.',
      consulta:'Aquí puedes buscar medicamentos, filtrar por categoría, establecimiento y estado del stock. Si eres médico, también puedes iniciar la asignación de un medicamento a un paciente.',
      dashboard:'Aquí puedes revisar el inventario, los usuarios registrados, las visitas de cada pestaña y las estadísticas de los médicos.',
      inventario:'Aquí puedes registrar medicamentos, indicar unidades en stock, editar o eliminar registros y separarlos por disponibilidad.',
      tratamientos:'Aquí puedes registrar tratamientos de demostración, consultar los medicamentos de un paciente, confirmar tomas y revisar avisos de cambios.',
      historial:'Aquí puedes consultar las tomas confirmadas y, si tienes permisos, revisar el historial de un paciente por DNI.',
      ayuda:'Aquí encontrarás instrucciones para utilizar las funciones principales y entender los estados de disponibilidad.',
      blog:'Aquí encontrarás novedades, orientación sobre el uso del sistema y enlaces a fuentes oficiales del Ministerio de Salud.',
      perfil:'Aquí puedes cambiar el tamaño del texto, el color y contraste de la interfaz, la adaptación para daltonismo, activar el asistente de voz y actualizar tu celular.'
    };
    const titulo = $('#vista-'+nombre)?.querySelector('h1')?.textContent || nombre;
    hablar('Acabas de ingresar a la pestaña '+titulo+'. '+(descripciones[nombre] || 'Puedes explorar las opciones disponibles en esta sección.'));
  }

  function mostrarVista(nombre) {
    if ($('#aplicacion').hidden || !VISTAS.includes(nombre)) return;
    if (!puedeAbrirVista(nombre)) {
      aviso('Tu rol no tiene acceso a esta sección.');
      return;
    }
    $$('.view').forEach(section => { section.hidden = section.id !== `vista-${nombre}`; });
    $$('.nav-link').forEach(button => {
      const activo = !button.hidden && button.dataset.view === nombre;
      button.classList.toggle('active', activo);
      if (activo) button.setAttribute('aria-current','page');
      else button.removeAttribute('aria-current');
    });
    if (nombre !== 'consulta') $('#volver-dashboard-stock').hidden=true;
    if (nombre === 'consulta') mostrarResultados();
    if (nombre === 'dashboard' && rolActual === 'medico') mostrarDashboard();
    if (nombre === 'inventario' && rolActual === 'medico') mostrarInventario();
    if (nombre === 'tratamientos') mostrarTratamientos();
    if (nombre === 'historial') mostrarHistorial();
    if (nombre === 'blog') { limpiarChat(); cargarChats(); }
    if (nombre === 'perfil') cargarAutorizaciones();
    registrarVisita(nombre);
    anunciarVista(nombre);
    window.scrollTo({top:0, behavior:'instant'});
    const heading = $(`#vista-${nombre} h1`);
    if (heading) { heading.tabIndex = -1; heading.focus({preventScroll:true}); }
  }
  document.addEventListener('click', event => {
    const button = event.target.closest('[data-view]');
    if (!button) return;
    mostrarVista(button.dataset.view);
  });
  document.addEventListener('click', event => {
    if (!preferencias.voz) return;
    const control = event.target.closest('button, a');
    if (!control || control.disabled || control.hasAttribute('data-view')) return;
    const accion = (control.getAttribute('aria-label') || control.textContent || '').trim().replace(/\s+/g,' ');
    if (accion) hablar('Acción seleccionada: '+accion+'.');
  }, true);

  // ------------------------ INVENTARIO FICTICIO ------------------------
  function determinarEstado(stock) {
    if (stock === 0) return 'agotado';
    if (stock <= 10) return 'critico';
    return 'disponible';
  }
  function cumpleFiltroStock(item, filtro = '') {
    return !filtro || (filtro === 'con-stock' ? Number(item.stock)>0 : determinarEstado(item.stock) === filtro);
  }
  function llenarSelect(id, valores) {
    const select = $(id);
    const seleccionado = select.value;
    select.querySelectorAll('option:not([value=""])').forEach(opt => opt.remove());
    [...new Set(valores)].sort((a,b) => a.localeCompare(b,'es')).forEach(text => {
      const option = document.createElement('option'); option.value = text; option.textContent = text;
      select.append(option);
    });
    select.value = [...select.options].some(opt => opt.value === seleccionado) ? seleccionado : '';
  }
  function actualizarOpcionesInventario() {
    ['#categoria-consulta','#categoria-dashboard'].forEach(id => llenarSelect(id,inventario.map(r => r.categoria)));
    ['#establecimiento-consulta','#establecimiento-dashboard'].forEach(id => llenarSelect(id,inventario.map(r => r.establecimiento)));
    [['#lista-categorias', inventario.map(r => r.categoria)],
     ['#lista-establecimientos', inventario.map(r => r.establecimiento)]].forEach(([id, valores]) => {
       const datalist = $(id);
       datalist.replaceChildren();
       [...new Set(valores)].sort((a,b) => a.localeCompare(b,'es')).forEach(value => {
         const option = document.createElement('option'); option.value = value; datalist.append(option);
       });
     });
  }
  async function cargarInventario() {
    const datos = await api('/api/medicamentos');
    inventario = datos.medicamentos;
    actualizarOpcionesInventario();
    mostrarResultados();
    if (rolActual === 'medico') {
      mostrarDashboard();
      mostrarInventario();
    }
  }
  function registrosFiltrados(categoria, establecimiento, busqueda = '', estado = '') {
    const term = busqueda.trim().toLocaleLowerCase('es');
    return inventario.filter(item =>
      (!categoria || item.categoria === categoria) &&
      (!establecimiento || item.establecimiento === establecimiento) &&
      (!term || (item.id + ' ' + item.nombre + ' ' + item.categoria + ' ' + item.establecimiento).toLocaleLowerCase('es').includes(term)) &&
      cumpleFiltroStock(item, estado)
    );
  }
  function badgeEstado(estado) {
    const badge = create('span', 'status-badge ' + ESTADOS[estado].clase, ESTADOS[estado].icono + ' ' + ESTADOS[estado].texto);
    badge.setAttribute('aria-label', ESTADOS[estado].texto);
    return badge;
  }
  function mostrarResultados(anunciar = false) {
    const estado = $('#estado-consulta').value;
    const datos = registrosFiltrados($('#categoria-consulta').value,$('#establecimiento-consulta').value,$('#buscar-stock').value,estado);
    const labels={'':'Resultados de la consulta',disponible:'Medicamentos disponibles',critico:'Medicamentos con stock crítico',agotado:'Medicamentos sin stock','con-stock':'Medicamentos con stock'};
    $('#titulo-resultados-stock').textContent=labels[estado] || labels[''];
    $('#total-resultados').textContent = datos.length + ' ' + (datos.length === 1 ? 'registro encontrado' : 'registros encontrados') + ' · datos simulados';
    const grid = $('#resultados-stock');
    grid.replaceChildren();
    if (!datos.length) {
      grid.append(create('p','empty-state','No se encontraron medicamentos con esos filtros.'));
      if (anunciar) hablar('No se encontraron medicamentos con los filtros seleccionados.');
      return;
    }
    const fragmento = document.createDocumentFragment();
    datos.forEach(item => {
      const estadoItem = determinarEstado(item.stock);
      const tarjeta = create('article','stock-card');
      const top = create('div','stock-card-top');
      top.append(create('span','stock-symbol','✚'), badgeEstado(estadoItem));
      tarjeta.append(top, create('h3','',item.nombre),create('p','code','Código: ' + item.id),create('p','category',item.categoria));
      const datosTarjeta = create('div','stock-meta');
      [['Establecimiento',item.establecimiento],['Stock de ejemplo',item.stock + ' unidades']].forEach(([nombre,valor]) => {
        const fila = create('div');fila.append(create('span','',nombre),create('strong','',valor));datosTarjeta.append(fila);
      });
      tarjeta.append(datosTarjeta);
      if (rolActual === 'medico') {
        const asignar = create('button','btn btn-soft btn-sm',item.stock === 0 ? 'Sin stock para asignar' : 'Asignar a paciente');
        asignar.type = 'button';
        asignar.disabled = item.stock === 0;
        asignar.addEventListener('click',()=>prepararAsignacion(item));
        tarjeta.append(asignar);
      }
      fragmento.append(tarjeta);
    });
    grid.append(fragmento);
    if (anunciar) {
      const detalle = estado ? ' con estado ' + ESTADOS[estado].texto : '';
      hablar('Se encontraron ' + datos.length + ' ' + (datos.length === 1 ? 'medicamento' : 'medicamentos') + detalle + '.');
    }
  }
  function prepararAsignacion(item) {
    if (rolActual !== 'medico') return;
    if (item.stock <= 0) {
      aviso('No se puede asignar desde un registro que figura sin stock.');
      return;
    }
    if (item.stock <= 10 && !window.confirm('Este medicamento figura con stock crítico ('+item.stock+' unidades de ejemplo). ¿Deseas continuar con el registro para el paciente?')) return;
    $('#trat-nombre').value = item.nombre;
    $('#trat-dosis').value = '';
    $('#trat-forma').value = '';
    $('#trat-dni-paciente').value = '';
    dniVistaTratamientos = '';
    $('#trat-volver-mios').hidden = true;
    $('#trat-medico-nombre').value = nombreCompleto();
    $('#trat-motivo').value = '';
    $('#trat-indicaciones').value = '';
    $('#trat-stock-context').textContent = item.nombre+' · '+item.stock+' unidades · '+ESTADOS[determinarEstado(item.stock)].texto+'. Introduce el DNI de un paciente registrado y completa los datos del tratamiento de demostración.';
    $('#trat-stock-context').hidden = false;
    $('#trat-feedback').textContent = 'Medicamento seleccionado desde Disponibilidad.';
    mostrarVista('tratamientos');
    $('#trat-dni-paciente').focus();
    hablar('Has seleccionado '+item.nombre+'. El stock de ejemplo es '+item.stock+' unidades. Ahora ingresa el DNI del paciente y completa los datos del registro.');
  }
  $('#form-consulta').addEventListener('submit', event => {event.preventDefault();mostrarResultados(true);});
  ['#categoria-consulta','#establecimiento-consulta','#estado-consulta'].forEach(id => $(id).addEventListener('change',()=>mostrarResultados(true)));
  $('#buscar-stock').addEventListener('input',()=>mostrarResultados(false));
  $('#limpiar-consulta').addEventListener('click', () => {
    $('#buscar-stock').value = '';
    $('#categoria-consulta').value = '';
    $('#establecimiento-consulta').value = '';
    $('#estado-consulta').value = '';
    mostrarResultados(true);
  });

  // ------------------------ INDICADORES Y GRÁFICOS ------------------------
  function resumenStock(registros) {
    const total = registros.length;
    const disponibles = registros.filter(item => cumpleFiltroStock(item,'disponible')).length;
    const criticos = registros.filter(item => cumpleFiltroStock(item,'critico')).length;
    const agotados = registros.filter(item => cumpleFiltroStock(item,'agotado')).length;
    const unidades = registros.reduce((sum,item)=>sum+Number(item.stock||0),0);
    const porcentaje = total ? ((disponibles+criticos) / total * 100).toFixed(1) : '0.0';
    return {total,disponibles,criticos,agotados,unidades,porcentaje};
  }
  function abrirDetalleStock(estado) {
    if (rolActual !== 'medico' || $('#aplicacion').hidden || !['todos','disponible','critico','agotado','con-stock'].includes(estado)) return;
    $('#categoria-consulta').value=$('#categoria-dashboard').value;
    $('#establecimiento-consulta').value=$('#establecimiento-dashboard').value;
    $('#buscar-stock').value='';
    $('#estado-consulta').value=estado==='todos'?'':estado;
    $('#volver-dashboard-stock').hidden=false;
    mostrarVista('consulta');
    const heading=$('#titulo-resultados-stock');
    heading.focus({preventScroll:true});
    heading.scrollIntoView({block:'start',behavior:'instant'});
  }
  $$('[data-stock-detail]').forEach(button=>button.addEventListener('click',()=>abrirDetalleStock(button.dataset.stockDetail)));
  $('#volver-dashboard-stock').addEventListener('click',()=>mostrarVista('dashboard'));
  function mostrarDashboard() {
    const registros = registrosFiltrados($('#categoria-dashboard').value,$('#establecimiento-dashboard').value);
    const {total,disponibles,criticos,agotados,unidades,porcentaje}=resumenStock(registros);
    $('#metric-total').textContent = String(total);
    $('#metric-disponibles').textContent = String(disponibles);
    $('#metric-criticos').textContent = String(criticos);
    $('#metric-agotados').textContent = String(agotados);
    $('#metric-unidades').textContent = unidades.toLocaleString('es-PE');
    $('#metric-porcentaje').textContent = `${porcentaje}%`;
    const detailValues=[total,disponibles,criticos,agotados,porcentaje+'%',unidades];
    $$('[data-stock-detail]').forEach((button,i)=>button.setAttribute('aria-label',button.querySelector('p').textContent+': '+detailValues[i]+'. Ver detalle de medicamentos'));
    $('#total-dona').textContent = String(total);
    graficoCategorias(registros);
    graficoDistribucion(registros);
    graficoEvolucion(registros);
    cargarEstadisticasDashboard();
  }
  async function cargarEstadisticasDashboard() {
    const visitasBody = $('#tabla-visitas-dashboard');
    const medicosBody = $('#tabla-medicos-dashboard');
    try {
      const data = await api('/api/dashboard/estadisticas');
      const movimientos=$('#tabla-movimientos-stock');
      movimientos.replaceChildren();
      for(const item of (data.movimientos_stock||[])){
        const row=create('tr');
        [item.fecha,'MED-'+String(item.codigo).padStart(3,'0'),item.nombre,item.accion,item.antes??'—',item.despues??'—'].forEach(v=>row.append(create('td','',String(v))));
        movimientos.append(row);
      }
      if(!movimientos.children.length){const row=create('tr'),cell=create('td','','Aún no hay movimientos registrados.');cell.colSpan=6;row.append(cell);movimientos.append(row);}
      const u = data.usuarios || {};
      $('#metric-usuarios-total').textContent = String(u.total || 0);
      $('#metric-usuarios-pacientes').textContent = String(u.pacientes || 0);
      $('#metric-usuarios-cuidadores').textContent = String(u.cuidadores || 0);
      $('#metric-usuarios-medicos').textContent = String(u.medicos || 0);
      $('#metric-usuarios-ingresaron').textContent = String(u.ingresaron || 0);
      $('#metric-ingresos').textContent = String(u.accesos || 0);
      const demo=data.demo || {};
      const demoResumen=$('#demo-resumen'), demoVisitas=$('#demo-visitas');
      if(demoResumen && demoVisitas){
        demoResumen.textContent='Cuentas sintéticas adicionales: '+(demo.usuarios || 0)+'.';
        demoVisitas.replaceChildren();
        if((demo.visitas || []).length){
          const details=create('details'); details.append(create('summary','','Actividad simulada (no se suma a las visitas reales)'));
          const list=create('ul');
          demo.visitas.forEach(item=>list.append(create('li','',item.vista+': '+item.visitas+' visitas simuladas / '+item.usuarios+' usuarios demo')));
          details.append(list);demoVisitas.append(details);
        }
      }
      const top=$('#top-registros');
      if(top){top.replaceChildren();top.append(create('h3','','Medicamentos más registrados (datos de demostración)'));const ul=create('ul');(data.top_registros||[]).forEach(x=>ul.append(create('li','',x.nombre+' · '+x.registros+' registros')));top.append(ul);}
      const actividad = data.medicos || {};
      $('#metric-medicos-activos').textContent = String(actividad.con_registros || 0);
      $('#metric-registros-asignados').textContent = String(actividad.asignados || 0);
      const nombres = {inicio:'Inicio',consulta:'Disponibilidad',dashboard:'Dashboard',inventario:'Administrar stock',tratamientos:'Mis medicamentos',historial:'Historial',ayuda:'Ayuda',blog:'Blog',perfil:'Accesibilidad'};
      visitasBody.replaceChildren();
      (data.visitas || []).forEach(item => {
        const row = create('tr');
        [nombres[item.vista] || item.vista, String(item.visitas), String(item.usuarios)].forEach(value=>row.append(create('td','',value)));
        visitasBody.append(row);
      });
      if (!visitasBody.children.length) {
        const row=create('tr'); const cell=create('td','','Aún no hay visitas registradas.');
        cell.colSpan=3; row.append(cell); visitasBody.append(row);
      }
      medicosBody.replaceChildren();
      (actividad.detalle || []).forEach(item => {
        const row=create('tr');
        [item.nombre, String(item.registros), String(item.asignados), String(item.pacientes), String(item.modificaciones)].forEach(value=>row.append(create('td','',value)));
        medicosBody.append(row);
      });
      if (!medicosBody.children.length) {
        const row=create('tr'); const cell=create('td','','Todavía no hay registros médicos.');
        cell.colSpan=5; row.append(cell); medicosBody.append(row);
      }
      const asignacionesBody=$('#tabla-asignaciones-dashboard');
      asignacionesBody.replaceChildren();
      (data.asignaciones || []).forEach(item=>{
        const row=create('tr');
        [item.medico,item.paciente,item.dni_final,String(item.registros)].forEach(value=>row.append(create('td','',value)));
        asignacionesBody.append(row);
      });
      if (!asignacionesBody.children.length) {
        const row=create('tr'); const cell=create('td','','Aún no hay asignaciones a pacientes.');
        cell.colSpan=4; row.append(cell); asignacionesBody.append(row);
      }
    } catch (err) {
      visitasBody.replaceChildren();
      medicosBody.replaceChildren();
      const movements=$('#tabla-movimientos-stock');movements.replaceChildren();
      const moveRow=create('tr'),moveCell=create('td','','No se pudo cargar la bitácora.');moveCell.colSpan=6;moveRow.append(moveCell);movements.append(moveRow);
      const visitRow=create('tr'); const visitCell=create('td','',mensajeError(err)); visitCell.colSpan=3; visitRow.append(visitCell); visitasBody.append(visitRow);
      const doctorRow=create('tr'); const doctorCell=create('td','', 'No se pudieron cargar las estadísticas.'); doctorCell.colSpan=5; doctorRow.append(doctorCell); medicosBody.append(doctorRow);
      const asignacionesBody=$('#tabla-asignaciones-dashboard');
      const assignmentRow=create('tr'); const assignmentCell=create('td','','No se pudieron cargar las asignaciones.'); assignmentCell.colSpan=4; assignmentRow.append(assignmentCell); asignacionesBody.replaceChildren(assignmentRow);
    }
  }
  function graficoCategorias(datos) {
    const destino = $('#grafico-categorias'); destino.replaceChildren();
    const counts = new Map();
    datos.forEach(item => counts.set(item.categoria,(counts.get(item.categoria)||0)+1));
    const grupos = [...counts.entries()].sort((a,b) => b[1]-a[1]);
    if (!grupos.length) {destino.append(create('p','muted','Sin datos en esta selección.'));return;}
    const max = Math.max(...grupos.map(p => p[1]));
    grupos.forEach(([categoria,numero]) => {
      const fila = create('div','bar-row');
      const carril = create('div','bar-track');
      const barra = create('div','bar-fill'); barra.style.width = `${numero/max * 100}%`;
      carril.append(barra);
      fila.append(create('span','bar-label',categoria),carril,create('span','bar-value',numero));
      destino.append(fila);
    });
    destino.setAttribute('aria-label',grupos.map(([n,c])=>`${n}: ${c}`).join('; '));
  }
  function graficoDistribucion(datos) {
    const cantidad = {
      disponible: datos.filter(r => determinarEstado(r.stock) === 'disponible').length,
      critico: datos.filter(r => determinarEstado(r.stock) === 'critico').length,
      agotado: datos.filter(r => determinarEstado(r.stock) === 'agotado').length
    };
    const total = datos.length;
    const grupos = ['disponible','critico','agotado'];
    let posicion = 0;
    const segmentos = grupos.map(tipo => {
      const desde = posicion;
      posicion += total ? cantidad[tipo]/total*100 : 0;
      return `${colorEstado(tipo)} ${desde}% ${posicion}%`;
    });
    $('#grafico-dona').style.background = total ? `conic-gradient(${segmentos.join(',')})` : '#e7eef4';
    const leyenda = $('#leyenda-dona');leyenda.replaceChildren();
    grupos.forEach(tipo => {
      const fila = create('div','legend-row');
      const punto = create('span','legend-dot'); punto.style.backgroundColor = colorEstado(tipo);
      fila.append(punto,create('span','',`${ESTADOS[tipo].texto}: ${cantidad[tipo]}`));leyenda.append(fila);
    });
    $('#grafico-dona').setAttribute('aria-label',grupos.map(t => `${ESTADOS[t].texto}: ${cantidad[t]}`).join('; '));
  }
  function datoFicticioHistorico(item, indice, periodo) {
    // Período 5 es el stock ficticio actual; otros períodos son variaciones simuladas.
    const desplazamiento = [-9,5,-3,8,-5,0][periodo];
    const multiplicador = 1 + (indice % 3);
    return Math.max(0,item.stock + desplazamiento*multiplicador);
  }
  function graficoEvolucion(datos) {
    const meses = ['Jun','Jul','Ago','Sep','Oct','Nov'];
    const totales = meses.map((_,periodo) => datos.reduce((sum,item) =>
      sum+datoFicticioHistorico(item,inventario.indexOf(item),periodo),0));
    const svg = $('#grafico-evolucion');svg.replaceChildren();
    const NS = 'http://www.w3.org/2000/svg';
    function svgEl(tag, atributos={}, texto) {
      const el = document.createElementNS(NS,tag);
      for(const [k,v] of Object.entries(atributos)) el.setAttribute(k,String(v));
      if(texto !== undefined) el.textContent=String(texto);
      svg.append(el); return el;
    }
    const izq=62,der=735,arriba=18,abajo=213,ancho=der-izq,alto=abajo-arriba;
    const ymax = Math.max(10,Math.ceil(Math.max(...totales)*1.15/10)*10);
    const x=i=>izq+i*ancho/(meses.length-1);
    const y=n=>abajo-n/ymax*alto;
    [0,.25,.5,.75,1].forEach(fraccion=>{
      const yy=y(ymax*fraccion);
      svgEl('line',{x1:izq,x2:der,y1:yy,y2:yy,class:'chart-gridline'});
      svgEl('text',{x:izq-12,y:yy+5,'text-anchor':'end',class:'chart-label'},Math.round(ymax*fraccion));
    });
    meses.forEach((mes,i)=> svgEl('text',{x:x(i),y:244,'text-anchor':'middle',class:'chart-label'},mes));
    const pts = totales.map((n,i)=>`${x(i)},${y(n)}`);
    svgEl('polygon',{points:`${izq},${abajo} ${pts.join(' ')} ${der},${abajo}`,class:'chart-area'});
    svgEl('polyline',{points:pts.join(' '),class:'chart-line'});
    totales.forEach((n,i)=>svgEl('circle',{cx:x(i),cy:y(n),r:5,class:'chart-point'}));
    const titulo = document.createElementNS(NS,'title');
    titulo.textContent = meses.map((m,i)=>`${m}: ${totales[i]} unidades ficticias`).join('; ');
    svg.prepend(titulo);
    $('#resumen-evolucion').textContent = meses.map((m,i)=>`${m}: ${totales[i]}`).join('  ·  ')+' unidades simuladas';
  }
  ['#categoria-dashboard','#establecimiento-dashboard'].forEach(id => $(id).addEventListener('change',mostrarDashboard));
  $('#reiniciar-dashboard').addEventListener('click', () => {
    $('#categoria-dashboard').value='';$('#establecimiento-dashboard').value='';mostrarDashboard();
  });

  async function descargarExcel(boton, ruta, opciones = {}) {
    const textoOriginal = boton.textContent;
    boton.disabled = true;
    boton.textContent = 'Generando Excel...';
    try {
      const response = await fetch(ruta, { credentials: 'same-origin', ...opciones });
      if (!response.ok) {
        const error = await response.json().catch(() => ({}));
        throw new Error(error.error || 'No se pudo generar el archivo Excel.');
      }
      const blob = await response.blob();
      if (!blob.size) throw new Error('El servidor devolvió un archivo vacío.');
      const disposition = response.headers.get('Content-Disposition') || '';
      const match = disposition.match(/filename="?([^";]+)"?/i);
      const filename = match ? match[1] : 'MediCuida_Reporte.xlsx';
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      aviso('El informe Excel actualizado se descargó correctamente.');
    } catch (error) {
      aviso(error.message || 'No se pudo generar el informe Excel.');
    } finally {
      boton.disabled = false;
      boton.textContent = textoOriginal;
    }
  }
  $('#exportar-dashboard-excel').addEventListener('click',()=>descargarExcel($('#exportar-dashboard-excel'),'/api/dashboard/exportar-excel'));
  $('#exportar-usuarios-excel').addEventListener('click',()=>{
    $('#panel-accesos-demo').open=true;
    $('#clave-accesos-demo').focus();
  });
  $('#exportar-cuentas-sin-accesos').addEventListener('click',()=>descargarExcel($('#exportar-cuentas-sin-accesos'),'/api/dashboard/exportar-usuarios'));

  $('#form-accesos-demo').addEventListener('submit',event=>{
    event.preventDefault();
    const input=$('#clave-accesos-demo'), clave=input.value;
    input.value='';
    descargarExcel($('#exportar-accesos-demo'),'/api/dashboard/exportar-cuentas-privado',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({clave})});
  });

  // ------------------------ CRUD DE INVENTARIO · API con respaldo PostgreSQL ------------------------
  function actualizarVistaPreviaStock() {
    const campo = $('#med-stock');
    const destino = $('#med-stock-preview');
    if (!campo.value) {
      destino.textContent = 'El estado del inventario aparecerá al introducir la cantidad.';
      return;
    }
    const cantidad = Number(campo.value);
    if (!Number.isInteger(cantidad) || cantidad < 0) {
      destino.textContent = 'Ingresa una cantidad válida.';
      return;
    }
    const estado = determinarEstado(cantidad);
    destino.textContent = 'Estado que se registrará: '+ESTADOS[estado].texto+' · '+cantidad+' unidades.';
  }
  function resetFormularioInventario() {
    $('#form-inventario').reset();
    actualizarVistaPreviaStock();
    $('#med-id').value = '';
    $('#med-form-title').textContent = 'Agregar medicamento';
    $('#med-guardar').textContent = 'Agregar medicamento';
    $('#med-cancelar').hidden = true;
    $('#med-feedback').textContent = '';
  }
  function mostrarInventario(anunciar = false) {
    const tbody = $('#tabla-inventario');
    const busqueda = $('#buscar-inventario').value;
    const estadoFiltro = $('#estado-inventario').value;
    const datos = registrosFiltrados('', '', busqueda, estadoFiltro);
    tbody.replaceChildren();
    $('#inventario-total').textContent = datos.length + ' de ' + inventario.length + ' medicamentos mostrados (con respaldo en PostgreSQL)';
    if (!datos.length) {
      const fila = document.createElement('tr');
      const mensaje = inventario.length ? 'No hay medicamentos que coincidan con los filtros.' : 'No hay medicamentos. Agrega uno con el formulario.';
      const celda = create('td', '', mensaje);
      celda.colSpan = 7;
      fila.append(celda); tbody.append(fila);
      if (anunciar) hablar('No hay medicamentos que coincidan con los filtros del inventario.');
      return;
    }
    datos.forEach(med => {
      const fila = document.createElement('tr');
      [med.id, med.nombre, med.categoria, med.establecimiento, String(med.stock)].forEach(value => fila.append(create('td','',value)));
      const estado = create('td');
      estado.append(badgeEstado(determinarEstado(med.stock)));
      fila.append(estado);
      const acciones = create('td', 'inventory-actions');
      const editar = create('button', 'btn btn-soft btn-sm', 'Editar');
      editar.type = 'button';
      editar.setAttribute('aria-label', 'Editar ' + med.nombre + ' (' + med.id + ')');
      editar.addEventListener('click', () => {
        $('#med-id').value = med.id;
        $('#med-nombre').value = med.nombre;
        $('#med-categoria').value = med.categoria;
        $('#med-establecimiento').value = med.establecimiento;
        $('#med-stock').value = String(med.stock);
        actualizarVistaPreviaStock();
        $('#med-form-title').textContent = 'Editar ' + med.id;
        $('#med-guardar').textContent = 'Guardar cambios';
        $('#med-cancelar').hidden = false;
        $('#med-feedback').textContent = 'Editando ' + med.id + '.';
        $('#med-nombre').focus();
        $('#med-nombre').scrollIntoView({behavior:'smooth',block:'center'});
        hablar('Formulario de edición abierto para ' + med.nombre + '.');
      });
      const eliminar = create('button', 'btn btn-danger btn-sm', 'Eliminar');
      eliminar.type = 'button';
      eliminar.setAttribute('aria-label', 'Eliminar ' + med.nombre + ' (' + med.id + ')');
      eliminar.addEventListener('click', async () => {
        if (!window.confirm('¿Eliminar permanentemente ' + med.nombre + ' (' + med.id + ') del inventario?')) return;
        eliminar.disabled = true;
        try {
          await api('/api/medicamentos/' + encodeURIComponent(med.id), {method:'DELETE'});
          if ($('#med-id').value === med.id) resetFormularioInventario();
          await cargarInventario();
          aviso('Medicamento ' + med.id + ' eliminado del inventario.');
        } catch(err) {
          aviso('No se pudo eliminar: ' + err.message);
          eliminar.disabled = false;
        }
      });
      acciones.append(editar, eliminar); fila.append(acciones);
      tbody.append(fila);
    });
    if (anunciar) {
      const detalle = estadoFiltro ? ' Estado: ' + ESTADOS[estadoFiltro].texto + '.' : ' Todos los estados.';
      hablar('Se muestran ' + datos.length + ' de ' + inventario.length + ' medicamentos.' + detalle);
    }
  }
  $('#med-stock').addEventListener('input',actualizarVistaPreviaStock);
  $('#med-cancelar').addEventListener('click',() => {
    resetFormularioInventario();
    hablar('Edición cancelada. El formulario está listo para agregar un medicamento.');
  });
  $('#form-filtro-inventario').addEventListener('submit',event => {
    event.preventDefault();
    mostrarInventario(true);
  });
  $('#buscar-inventario').addEventListener('input',()=>mostrarInventario(false));
  $('#estado-inventario').addEventListener('change',()=>mostrarInventario(true));
  $('#limpiar-inventario').addEventListener('click',() => {
    $('#buscar-inventario').value='';
    $('#estado-inventario').value='';
    mostrarInventario(true);
  });
  $('#actualizar-inventario').addEventListener('click',async () => {
    try { await cargarInventario(); aviso('Inventario actualizado desde el servidor.'); }
    catch(err) { aviso(err.message); }
  });
  $('#form-inventario').addEventListener('submit',async event => {
    event.preventDefault();
    const id = $('#med-id').value;
    const data = {
      nombre: $('#med-nombre').value.trim(),
      categoria: $('#med-categoria').value.trim(),
      establecimiento: $('#med-establecimiento').value.trim(),
      stock: Number($('#med-stock').value)
    };
    const feedback = $('#med-feedback');
    const boton = $('#med-guardar');
    boton.disabled = true;
    feedback.textContent = 'Guardando en la base de datos…';
    try {
      await api(id ? `/api/medicamentos/${encodeURIComponent(id)}` : '/api/medicamentos', {
        method: id ? 'PUT' : 'POST',
        body: JSON.stringify(data)
      });
      await cargarInventario();
      resetFormularioInventario();
      aviso(id ? 'Medicamento actualizado correctamente.' : 'Medicamento agregado correctamente.');
    } catch(err) { feedback.textContent = err.message; hablar(err.message); }
    finally { boton.disabled = false; }
  });

  // ------------------------ TRATAMIENTOS COMPARTIDOS POR CUENTAS (DEMO) ------------------------
  let usuarioActual = null;
  let servidorTratamientos = [];
  let versionTratamientos=0,versionHistorial=0,versionAutorizaciones=0;
  let historialActual = [];
  let dniVistaTratamientos = '';
  let dniVistaHistorial = '';
  const puedeSupervisar = () => ['cuidador','ambos','medico'].includes(rolActual);
  const propioDNI = () => usuarioActual?.dni || '';
  const nombreCompleto = () => usuarioActual ? (usuarioActual.nombres + ' ' + usuarioActual.apellidos).trim() : '';
  const mensajeError = error => error?.message || 'No se pudo completar la operación.';
  const tratarValor = id => $(id).value.trim();

  function agregarAccesosContacto(destino, telefono) {
    const digits = String(telefono || '').replace(/\D/g,'').replace(/^51/,'');
    if (!/^9[0-9]{8}$/.test(digits)) return false;
    const llamar = create('a','btn btn-soft btn-sm','Llamar');
    llamar.href = 'tel:+51'+digits;
    const whatsapp = create('a','btn btn-soft btn-sm','WhatsApp');
    whatsapp.href = 'https://wa.me/51'+digits;
    whatsapp.target = '_blank';
    whatsapp.rel = 'noopener noreferrer';
    destino.append(llamar,whatsapp);
    return true;
  }

  function actualizarFormulariosPorRol() {
    const rol = rolActual;
    const supervisor = puedeSupervisar();
    const medico = rol === 'medico';
    $('#trat-destino-box').hidden = !supervisor;
    $('#historial-consulta').hidden = !supervisor;
    $('#trat-dni-paciente').placeholder = rol === 'medico' ? 'DNI del paciente (vacío = mis propios medicamentos)' : 'DNI del paciente vinculado';
    $('#trat-medico-extra').hidden = !medico;
    ['#trat-medico-nombre','#trat-motivo','#trat-indicaciones'].forEach(id => {
      $(id).disabled = !medico;
      $(id).required = medico;
    });
    if (medico && !$('#trat-medico-nombre').value) $('#trat-medico-nombre').value = nombreCompleto();
    if (!supervisor) {
      $('#trat-dni-paciente').value = '';
      $('#historial-dni').value = '';
      dniVistaTratamientos = '';
      dniVistaHistorial = '';
    }
    const options = $('#perfil-cambiar-rol');
    const optMed = options.querySelector('option[value="medico"]');
    optMed.hidden = !medico;
    optMed.disabled = !medico;
    options.value = rol || 'paciente';
    $('#perfil-vinculo-dni').value = usuarioActual?.dni_paciente || '';
    actualizarOpcionesRol();
  }
  function actualizarOpcionesRol() {
    const newRole = $('#perfil-cambiar-rol').value;
    const wantsCare = newRole === 'cuidador' || newRole === 'ambos';
    const leavingDoctor = rolActual === 'medico' && newRole !== 'medico';
    $('#perfil-vinculo-box').hidden = !wantsCare;
    $('#perfil-rol-clave-box').hidden = !leavingDoctor;
    $('#perfil-rol-clave').required = leavingDoctor;
  }
  $('#perfil-cambiar-rol').addEventListener('change', actualizarOpcionesRol);
  $('#form-cambiar-rol').addEventListener('submit', async event => {
    event.preventDefault();
    const message = $('#perfil-rol-feedback');
    message.textContent = '';
    const role = $('#perfil-cambiar-rol').value;
    if (rolActual === 'medico' && role !== 'medico' &&
        !window.confirm('Al dejar de ser Médico perderás el acceso al Dashboard y al stock, y no podrás volver a ser Médico desde el perfil. ¿Continuar?')) return;
    if (role === 'medico' && rolActual === 'medico') {
      message.textContent = 'Ya tienes el rol Médico, que incluye funciones de Paciente y Cuidador.';
      return;
    }
    try {
      const result = await api('/api/rol', {
        method:'POST',
        body:JSON.stringify({
          rol:role,
          dni_paciente:['cuidador','ambos'].includes(role) ? tratarValor('#perfil-vinculo-dni') : '',
          contrasena:$('#perfil-rol-clave').value
        })
      });
      actualizarDatosUsuario(result.usuario);
      dniVistaTratamientos = '';
      dniVistaHistorial = '';
      $('#trat-dni-paciente').value = '';
      $('#historial-dni').value = '';
      $('#perfil-rol-clave').value = '';
      message.textContent = result.mensaje;
      aviso(result.mensaje);
    } catch(error) {
      message.textContent = mensajeError(error);
      hablar(mensajeError(error));
    }
  });

  async function cargarAutorizaciones(){
    const version=++versionAutorizaciones,owner=propioDNI();
    const list=$('#lista-autorizaciones');
    list.replaceChildren(create('p','field-help','Cargando autorizaciones…'));
    try{
      const data=await api('/api/autorizaciones');
      if(version!==versionAutorizaciones || owner!==propioDNI()) return;
      list.replaceChildren();
      (data.autorizaciones||[]).forEach(item=>{
        const card=create('div','notice');
        card.append(create('p','',item.nombre+' · DNI ••••'+item.dni_final+' · '+item.rol));
        const button=create('button','btn btn-danger btn-sm','Retirar acceso');
        button.type='button';
        button.addEventListener('click',async()=>{
          if(!confirm('¿Retirar el permiso de consulta y gestión de registros?'))return;
          button.disabled=true;
          try{await api('/api/autorizaciones',{method:'POST',body:JSON.stringify({accion:'revocar',id:item.id})});await cargarAutorizaciones();aviso('Permiso retirado.');}
          catch(err){aviso(err.message);button.disabled=false;}
        });
        card.append(button);list.append(card);
      });
      if(!list.children.length)list.append(create('p','field-help','No hay autorizaciones activas.'));
    }catch(err){if(version===versionAutorizaciones && owner===propioDNI())list.replaceChildren(create('p','form-error',err.message));}
  }
  $('#form-autorizaciones').addEventListener('submit',async event=>{
    event.preventDefault();
    const field=$('#autorizar-dni'),button=event.target.querySelector('button[type="submit"]');
    button.disabled=true;
    try{await api('/api/autorizaciones',{method:'POST',body:JSON.stringify({accion:'autorizar',dni:field.value.trim()})});field.value='';$('#autorizaciones-feedback').textContent='Autorización guardada.';await cargarAutorizaciones();}
    catch(err){$('#autorizaciones-feedback').textContent=err.message;}
    finally{button.disabled=false;}
  });
  async function cargarAvisos() {
    const caja = $('#avisos-tratamientos');
    const lista = $('#lista-avisos');
    try {
      const result = await api('/api/avisos');
      const avisos = result.avisos || [];
      caja.hidden = avisos.length === 0;
      lista.replaceChildren();
      avisos.forEach(item => {
        const nota = create('article','medical-notice');
        nota.append(create('strong','', 'Actualización de ' + item.medico_nombre));
        nota.append(create('p','',item.detalle));
        nota.append(create('small','muted','Motivo: '+item.motivo+' · '+item.fecha));
        if (!item.leido) {
          const mark = create('button','btn btn-soft btn-sm','Marcar como leído');
          mark.type='button';
          mark.addEventListener('click',async()=>{
            try {
              await api('/api/avisos/'+item.id+'/leer',{method:'POST'});
              await cargarAvisos();
              aviso('Notificación marcada como leída.');
            } catch(err){ aviso(mensajeError(err)); }
          });
          nota.append(mark);
        } else {
          nota.append(create('span','status-badge available','Leído'));
        }
        lista.append(nota);
      });
    } catch {
      caja.hidden = true;
    }
  }

  function prepararTratamientoDatos(form) {
    return {
      nombre:String(form.get('nombre')||'').trim(),
      forma:String(form.get('forma')||'').trim(),
      dosis:String(form.get('dosis')||'').trim(),
      inicio:String(form.get('inicio')||''),
      fin:String(form.get('fin')||''),
      frecuencia:Number(form.get('frecuencia')),
      hora:String(form.get('hora')||'').slice(0,5),
      dni_paciente:puedeSupervisar() ? tratarValor('#trat-dni-paciente') : '',
      medico_nombre:rolActual === 'medico' ? tratarValor('#trat-medico-nombre') : '',
      motivo:rolActual === 'medico' ? tratarValor('#trat-motivo') : '',
      indicaciones:rolActual === 'medico' ? tratarValor('#trat-indicaciones') : ''
    };
  }
  $('#form-tratamiento').addEventListener('submit',async event=>{
    event.preventDefault();
    const feedback=$('#trat-feedback');
    const button=event.currentTarget.querySelector('button[type="submit"]');
    const data=prepararTratamientoDatos(new FormData(event.currentTarget));
    feedback.textContent='Guardando en el servidor…';
    button.disabled=true;
    try{
      const result=await api('/api/tratamientos',{method:'POST',body:JSON.stringify(data)});
      dniVistaTratamientos=data.dni_paciente;
      $('#form-tratamiento').reset();
      $('#trat-hora').value='08:00';
      $('#trat-stock-context').hidden=true;
      $('#trat-medico-nombre').value=rolActual === 'medico' ? nombreCompleto() : '';
      feedback.textContent='«'+data.nombre+'» se guardó para el DNI '+result.tratamiento.titular_dni+'.';
      await mostrarTratamientos();
      aviso('Tratamiento de demostración guardado.');
    }catch(err){feedback.textContent=mensajeError(err);hablar(mensajeError(err));}
    finally{button.disabled=false;}
  });

  async function mostrarTratamientos(){
    const version=++versionTratamientos, owner=propioDNI();
    servidorTratamientos=[];
    $('#trat-contacto-persona').hidden=true;
    const destino=$('#lista-tratamientos');
    destino.replaceChildren(create('div','empty-state','Cargando tratamientos desde el servidor…'));
    $('#trat-vista-persona').textContent='Consultando registros…';
    try{
      const target=puedeSupervisar() ? dniVistaTratamientos : '';
      const data=await api('/api/tratamientos?dni='+encodeURIComponent(target));
      if(version!==versionTratamientos || owner!==propioDNI()) return;
      servidorTratamientos=data.tratamientos || [];
      const panelContacto = $('#trat-contacto-persona');
      const accionesContacto = $('#trat-contacto-acciones');
      accionesContacto.replaceChildren();
      if (data.dni !== propioDNI() && data.titular) {
        panelContacto.hidden = false;
        $('#trat-contacto-nombre').textContent = data.titular.nombre || 'Paciente';
        $('#trat-contacto-numero').textContent = data.titular.telefono || 'No registrado';
        if (data.titular.telefono) agregarAccesosContacto(accionesContacto,data.titular.telefono);
        else accionesContacto.append(create('p','field-help','El paciente todavía no ha registrado un celular de contacto.'));
      } else {
        panelContacto.hidden = true;
      }
      $('#trat-vista-persona').textContent = data.dni === propioDNI()
        ? 'Estos son tus propios medicamentos registrados en el servidor.'
        : 'Registros de demostración del paciente con DNI '+data.dni+'.';
      $('#trat-volver-mios').hidden = data.dni === propioDNI();
      destino.replaceChildren();
      if(!servidorTratamientos.length){
        destino.append(create('div','empty-state','Este DNI aún no tiene tratamientos guardados.'));
      }
      servidorTratamientos.forEach(trat=>{
        const hechas=trat.tomas.filter(t=>t.confirmada).length;
        const pendientes=trat.tomas.filter(t=>!t.confirmada);
        const tarjeta=create('article','treatment-card');
        const encabezado=create('div','treatment-header');
        const caja=create('div');
        caja.append(create('h3','',trat.nombre),
          create('p','',trat.forma+' · '+trat.dosis+' · '+trat.inicio+' a '+trat.fin));
        if(trat.medico_nombre)caja.append(create('p','muted','Médico: '+trat.medico_nombre));
        if(trat.motivo)caja.append(create('p','muted','Motivo: '+trat.motivo));
        if(trat.indicaciones)caja.append(create('p','muted','Administración: '+trat.indicaciones));
        const telefonoProfesional = trat.medico_telefono || trat.autor_telefono;
        const nombreProfesional = trat.medico_nombre || trat.autor_nombre;
        if (telefonoProfesional) {
          const contacto=create('div','treatment-contact');
          contacto.append(create('p','muted','Contacto: '+(nombreProfesional || 'Responsable del registro')+' · '+telefonoProfesional));
          agregarAccesosContacto(contacto,telefonoProfesional);
          caja.append(contacto);
        }
        encabezado.append(caja);
        const acciones=create('div','treatment-actions');
        if (rolActual === 'medico') {
          const editar=create('button','btn btn-soft btn-sm','Modificar');
          editar.type='button';
          editar.addEventListener('click',()=>abrirEditorTratamiento(trat));
          acciones.append(editar);
        }
        if(trat.titular_dni === propioDNI() || trat.autor_dni === propioDNI()){
          const eliminar=create('button','btn btn-danger btn-sm','Eliminar');
          eliminar.type='button';
          eliminar.addEventListener('click',async()=>{
            if(!window.confirm('¿Eliminar el tratamiento ficticio «'+trat.nombre+'» y sus tomas?'))return;
            try {
              await api('/api/tratamientos/'+trat.id,{method:'DELETE'});
              await mostrarTratamientos();
              aviso('Tratamiento de ejemplo eliminado.');
            } catch(err){aviso(mensajeError(err));}
          });
          acciones.append(eliminar);
        }
        encabezado.append(acciones);tarjeta.append(encabezado);
        const chips=create('div','treatment-schedule');
        pendientes.slice(0,4).forEach(t=>chips.append(create('span','schedule-chip',fechaLocal(t.fecha))));
        if(pendientes.length>4)chips.append(create('span','schedule-chip','+ '+(pendientes.length-4)+' pendientes'));
        if(!pendientes.length)chips.append(create('span','status-badge available','Todas las tomas confirmadas'));
        tarjeta.append(chips);
        const pie=create('div','treatment-footer');
        pie.append(create('span','muted',hechas+' de '+trat.tomas.length+' tomas confirmadas'));
        const confirmar=create('button','btn btn-primary btn-sm','✓ Confirmar siguiente toma');
        confirmar.type='button';
        if(!pendientes.length)confirmar.disabled=true;
        confirmar.addEventListener('click',async()=>{
          confirmar.disabled=true;
          try{
            await api('/api/tratamientos/'+trat.id+'/confirmar',{method:'POST'});
            await mostrarTratamientos();
            aviso('Toma de demostración confirmada.');
          }catch(err){aviso(mensajeError(err));confirmar.disabled=false;}
        });
        pie.append(confirmar);tarjeta.append(pie);destino.append(tarjeta);
      });
      await cargarAvisos();
    }catch(err){
      destino.replaceChildren(create('div','empty-state',mensajeError(err)));
      if(version!==versionTratamientos || owner!==propioDNI()) return;
      $('#trat-vista-persona').textContent='No se pudieron cargar los registros.';
      $('#trat-contacto-persona').hidden=true;
      $('#trat-volver-mios').hidden=false;
      $('#avisos-tratamientos').hidden=true;
    }
  }

  $('#trat-consultar-dni').addEventListener('click',async()=>{
    dniVistaTratamientos=tratarValor('#trat-dni-paciente');
    await mostrarTratamientos();
    hablar('Lista de medicamentos actualizada.');
  });
  $('#trat-volver-mios').addEventListener('click',async()=>{
    dniVistaTratamientos='';
    $('#trat-dni-paciente').value='';
    await mostrarTratamientos();
    hablar('Mostrando tus propios medicamentos.');
  });

  function abrirEditorTratamiento(trat){
    if(rolActual!=='medico')return;
    const values={
      '#edit-trat-id':trat.id,'#edit-trat-nombre':trat.nombre,
      '#edit-trat-forma':trat.forma,'#edit-trat-dosis':trat.dosis,
      '#edit-trat-inicio':trat.inicio,'#edit-trat-fin':trat.fin,
      '#edit-trat-frecuencia':String(trat.frecuencia),
      '#edit-trat-hora':trat.hora,'#edit-trat-medico':trat.medico_nombre || nombreCompleto(),
      '#edit-trat-motivo':trat.motivo || 'Revisión de ejemplo por profesional',
      '#edit-trat-indicaciones':trat.indicaciones || 'Instrucciones ficticias de ejemplo'
    };
    Object.entries(values).forEach(([id,v])=>$(id).value=v);
    $('#edit-trat-razon').value='';
    $('#edit-trat-feedback').textContent='';
    $('#dialog-edicion-trat').showModal();
    hablar('Formulario de modificación abierto. Revisa los datos y explica el motivo del cambio para notificar al paciente.');
  }
  $('#cancelar-edicion-trat').addEventListener('click',()=>$('#dialog-edicion-trat').close());
  $('#form-editar-trat').addEventListener('submit',async event=>{
    event.preventDefault();
    const feedback=$('#edit-trat-feedback');
    const btn=event.currentTarget.querySelector('button[type="submit"]');
    const data={
      nombre:tratarValor('#edit-trat-nombre'),forma:tratarValor('#edit-trat-forma'),
      dosis:tratarValor('#edit-trat-dosis'),inicio:$('#edit-trat-inicio').value,
      fin:$('#edit-trat-fin').value,frecuencia:Number($('#edit-trat-frecuencia').value),
      hora:$('#edit-trat-hora').value.slice(0,5),
      medico_nombre:tratarValor('#edit-trat-medico'),
      motivo:tratarValor('#edit-trat-motivo'),
      indicaciones:tratarValor('#edit-trat-indicaciones'),
      motivo_modificacion:tratarValor('#edit-trat-razon')
    };
    if(!data.motivo_modificacion || data.motivo_modificacion.length<6){
      feedback.textContent='Describe el motivo del cambio (al menos 6 caracteres).';
      return;
    }
    btn.disabled=true;
    try{
      await api('/api/tratamientos/'+$('#edit-trat-id').value,{method:'PUT',body:JSON.stringify(data)});
      $('#dialog-edicion-trat').close();
      await mostrarTratamientos();
      aviso('Cambios guardados. Se notificará al paciente desde su cuenta.');
    }catch(err){feedback.textContent=mensajeError(err);hablar(mensajeError(err));}
    finally{btn.disabled=false;}
  });

  // ------------------------ HISTORIAL POR DNI Y EXPORTACIÓN CSV ------------------------
  async function mostrarHistorial(){
    const version=++versionHistorial, owner=propioDNI();
    historialActual=[]; $('#exportar-csv').disabled=true;
    $('#historial-total').textContent='Cargando historial…';
    const tbody=$('#tabla-historial');tbody.replaceChildren();
    try {
      const dni=puedeSupervisar() ? dniVistaHistorial : '';
      const response=await api('/api/historial?dni='+encodeURIComponent(dni));
      if(version!==versionHistorial || owner!==propioDNI()) return;
      historialActual=response.historial || [];
      $('#historial-total').textContent=historialActual.length+' registros · DNI '+response.dni;
      $('#historial-vacio').hidden=historialActual.length>0;
      $('#exportar-csv').disabled=historialActual.length===0;
      $('#historial-mensaje').textContent=response.dni===propioDNI()
        ? 'Mostrando tu propio historial.'
        : 'Mostrando historial ficticio del paciente con DNI '+response.dni+'.';
      historialActual.forEach(reg=>{
        const fila=create('tr');
        [reg.nombre,fechaLocal(reg.programada),fechaLocal(reg.confirmada)].forEach(txt=>fila.append(create('td','',txt)));
        const estado=create('td');estado.append(create('span','status-badge available','Confirmada'));
        fila.append(estado);tbody.append(fila);
      });
    }catch(err){
      if(version!==versionHistorial || owner!==propioDNI()) return;
      historialActual=[];
      $('#historial-total').textContent=mensajeError(err);
      $('#historial-mensaje').textContent=mensajeError(err);
      $('#historial-vacio').hidden=false;
      $('#exportar-csv').disabled=true;
    }
  }
  $('#form-contacto').addEventListener('submit',async event=>{
    event.preventDefault();
    const feedback=$('#perfil-contacto-feedback');
    const button=event.currentTarget.querySelector('button[type="submit"]');
    button.disabled=true;
    feedback.textContent='Guardando número de contacto…';
    try {
      const result=await api('/api/contacto',{method:'POST',body:JSON.stringify({telefono:tratarValor('#perfil-telefono')})});
      actualizarDatosUsuario(result.usuario);
      feedback.textContent=result.mensaje;
      aviso(result.mensaje);
    } catch(err) {
      feedback.textContent=mensajeError(err);
      hablar(mensajeError(err));
    } finally { button.disabled=false; }
  });

  $('#historial-buscar').addEventListener('click',async()=>{
    dniVistaHistorial=tratarValor('#historial-dni');
    await mostrarHistorial();
    hablar('Historial actualizado.');
  });
  function celdaCSV(text){
    let valor=String(text??'');
    if(/^[\s]*[=+\-@]/.test(valor))valor="'"+valor;
    return '"'+valor.replaceAll('"','""')+'"';
  }
  $('#exportar-csv').addEventListener('click',()=>{
    if(!historialActual.length)return;
    const filas=[['Medicamento','Horario programado','Confirmación','Estado'],
      ...historialActual.map(r=>[r.nombre,fechaLocal(r.programada),fechaLocal(r.confirmada),'Confirmada'])];
    const contenido='\uFEFF'+filas.map(row=>row.map(celdaCSV).join(';')).join('\r\n');
    const blob=new Blob([contenido],{type:'text/csv;charset=utf-8'});
    const url=URL.createObjectURL(blob);
    const a=document.createElement('a');a.href=url;a.download='MediCuida_historial_demo.csv';
    document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
    aviso('Historial de prueba exportado en formato CSV.');
  });

  // ------------------------ ACCESIBILIDAD ------------------------
  function aplicarPreferencias() {
    const body=document.body;
    body.classList.toggle('text-large',preferencias.texto==='grande');
    body.classList.toggle('text-xlarge',preferencias.texto==='muy-grande');
    body.classList.toggle('high-contrast',preferencias.contraste!=='normal');
    ['negro','verde','rojo','azul','blanco'].forEach(theme=>body.classList.toggle('theme-'+theme,preferencias.contraste===theme));
    body.classList.toggle('colorblind-safe',preferencias.daltonismo!=='ninguno');
    ['protanopia','deuteranopia','tritanopia'].forEach(mode=>body.classList.toggle('colorblind-'+mode,preferencias.daltonismo===mode));
    $('#opcion-texto').value=preferencias.texto;
    $('#opcion-contraste').value=preferencias.contraste;
    $('#opcion-daltonismo').value=preferencias.daltonismo;
    $('#opcion-voz').checked=Boolean(preferencias.voz);
  }
  [['#opcion-texto','texto'],['#opcion-contraste','contraste'],['#opcion-daltonismo','daltonismo']].forEach(([selector,clave])=>{
    $(selector).addEventListener('change',event=>{
      preferencias[clave]=event.target.value;
      storageWrite(PREF_KEY,preferencias);
      aplicarPreferencias();
      const mensajes={
        texto:'Tamaño de texto actualizado.',
        contraste:'Tema de color y contraste actualizado.',
        daltonismo:'Adaptación de colores actualizada.'
      };
      hablar(mensajes[clave]);
    });
  });
  $('#opcion-voz').addEventListener('change',event=>{
    preferencias.voz=event.target.checked;
    storageWrite(PREF_KEY,preferencias);
    aplicarPreferencias();
    if(preferencias.voz) aviso('Asistente virtual activado. A partir de ahora anunciaré las pestañas y las acciones que realices.');
    else aviso('Asistente virtual desactivado.');
  });
  $('#probar-voz').addEventListener('click',()=>{
    if(!('speechSynthesis' in window)){aviso('Este navegador no ofrece síntesis de voz.');return;}
    if(!preferencias.voz){aviso('Activa el asistente virtual para probarlo.');return;}
    aviso('Asistente virtual activo. Puedo anunciar las pestañas y describir las acciones disponibles.');
  });
  // Los filtros y el inventario siguen usando cantidades de ejemplo; esta vista previa
  // informa el estado que quedará guardado cuando se registre o edite un medicamento.
  actualizarVistaPreviaStock();

  $('#borrar-datos').addEventListener('click',()=>{
    if(!window.confirm('¿Borrar todos los tratamientos y el historial de esta demostración?'))return;
    tratamientos=[];storageWrite(TREAT_KEY,tratamientos);aviso('Datos de demostración restablecidos.');
  });

  // Inicio: comprobar la sesión del backend; las contraseñas nunca se guardan en el navegador.
  aplicarPreferencias();
  (async () => {
    try {
      const sesion = await api('/api/sesion');
      if (sesion.autenticado) {
        actualizarDatosUsuario(sesion.usuario);
        await cargarInventario();
        mostrarAplicacion();
        return;
      }
    } catch { /* Si el servidor falla, el login dará un error descriptivo. */ }
    mostrarLogin();
  })();
})();