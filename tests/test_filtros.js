// Tests de filtros de disponibilidad e inventario con Node.js (sin paquetes externos).
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.resolve(__dirname, "..");
const js = fs.readFileSync(path.join(root, "app.js"), "utf8");
const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
const css = fs.readFileSync(path.join(root, "styles.css"), "utf8");

// Evita que un error de sintaxis desactive silenciosamente todos los eventos del frontend.
new vm.Script(js, {filename: "app.js"});
assert.ok(html.includes('<form id="form-login" method="post"'), "El login no debe enviar credenciales por GET");
assert.ok(html.includes('<form id="form-registro" method="post"'), "El registro no debe enviar credenciales por GET");

function between(start, end) {
  const a = js.indexOf(start), b = js.indexOf(end, a);
  assert.ok(a >= 0 && b > a, "No se encontró el código: " + start);
  return js.slice(a, b);
}
const records = [
  {id:"MED-001", nombre:"Paracetamol", categoria:"Analgésicos", establecimiento:"Centro Norte", stock:0},
  {id:"MED-002", nombre:"Ibuprofeno", categoria:"Analgésicos", establecimiento:"Centro Sur", stock:2},
  {id:"MED-003", nombre:"Vitamina C", categoria:"Suplementos", establecimiento:"Centro Norte", stock:11},
  {id:"MED-004", nombre:"Calcio", categoria:"Suplementos", establecimiento:"Centro Sur", stock:45}
];
const context = {inventario:records, module:{exports:{}}};
const snippets =
  between("  function determinarEstado(stock)", "  function llenarSelect") + "\n" +
  between("  function registrosFiltrados(", "  function badgeEstado") + "\n" +
  between("  function resumenStock(", "  function abrirDetalleStock") +
  "\nmodule.exports={determinarEstado,cumpleFiltroStock,registrosFiltrados,resumenStock};";
vm.runInNewContext(snippets, context, {timeout:1000});
const {determinarEstado,cumpleFiltroStock,registrosFiltrados,resumenStock} = context.module.exports;

assert.equal(determinarEstado(0),"agotado");
assert.equal(determinarEstado(1),"critico");
assert.equal(determinarEstado(10),"critico");
assert.equal(determinarEstado(11),"disponible");
assert.equal(registrosFiltrados("","","","").length,4);
assert.equal(registrosFiltrados("","","","disponible").length,2);
assert.equal(registrosFiltrados("","","","critico").length,1);
assert.equal(registrosFiltrados("","","","agotado").length,1);
assert.equal(registrosFiltrados("Analgésicos","","","critico")[0].id,"MED-002");
assert.equal(registrosFiltrados("","Centro Norte","","agotado")[0].id,"MED-001");
assert.equal(registrosFiltrados("","","paracetamol","agotado")[0].id,"MED-001");
assert.equal(registrosFiltrados("Suplementos","Centro Sur","cal","disponible")[0].id,"MED-004");
assert.equal(registrosFiltrados("Analgésicos","Centro Sur","","agotado").length,0);
assert.equal(cumpleFiltroStock(records[0],""),true);
assert.equal(cumpleFiltroStock(records[0],"agotado"),true);
assert.equal(cumpleFiltroStock(records[0],"disponible"),false);

for (const id of ["estado-consulta","estado-inventario","buscar-inventario","limpiar-inventario","opcion-daltonismo","opcion-texto","opcion-contraste","opcion-voz","reg-telefono","perfil-telefono","form-contacto","tabla-visitas-dashboard","tabla-medicos-dashboard","tabla-asignaciones-dashboard","metric-usuarios-ingresaron","metric-ingresos","trat-contacto-persona"]) {
  assert.ok(html.includes('id="'+id+'"'),"Falta el control "+id);
}
for (const value of ["disponible","critico","agotado"]) {
  assert.equal((html.match(new RegExp('value="'+value+'"',"g"))||[]).length,2,"El estado debe estar en los dos filtros: "+value);
}
assert.ok(js.includes("hablar(texto)"),"Las notificaciones deben activar las confirmaciones habladas");
assert.ok(js.includes("colorblind-safe"),"Falta activar la paleta apta para daltonismo");
assert.ok(css.includes("body.high-contrast"),"Faltan estilos de alto contraste");
assert.ok(css.includes("body.colorblind-safe"),"Faltan estilos para daltonismo");
assert.ok(css.includes("body.theme-negro") && css.includes("body.theme-verde") && css.includes("body.theme-rojo") && css.includes("body.theme-azul") && css.includes("body.theme-blanco"),"Faltan temas de alto contraste");
assert.ok(html.includes('data-view="blog"'),"Falta la pestaña Blog");
assert.ok(html.includes("appsalud.minsa.gob.pe/portal_sismed/"),"Falta el enlace al Observatorio SISMED");
assert.ok(js.includes("Asistente virtual activado"),"Falta el anuncio inicial del asistente virtual");
assert.ok(js.includes("/api/visitas"),"Falta el registro de visitas por pestaña");

console.log("✓ Filtros de stock, accesibilidad visual y confirmaciones habladas verificados");

assert.equal((html.match(/id="chat-title"/g)||[]).length,1);
assert.ok(html.indexOf('id="chat-title"')>html.indexOf('id="vista-blog"'));
assert.ok(html.indexOf('id="chat-title"')<html.indexOf('id="vista-perfil"'));
assert.ok(html.includes('id="exportar-usuarios-excel"'));

assert.equal(registrosFiltrados("","","","con-stock").length,3);
const resumen=resumenStock(records);
assert.equal(resumen.total,4);
assert.equal(resumen.disponibles,2);
assert.equal(resumen.criticos,1);
assert.equal(resumen.agotados,1);
assert.equal(resumen.porcentaje,"75.0");
assert.equal(resumen.disponibles+resumen.criticos+resumen.agotados,resumen.total);
assert.equal(resumenStock([]).porcentaje,"0.0");
for(const state of ["todos","disponible","critico","agotado","con-stock"])assert.ok(html.includes('data-stock-detail="'+state+'"'));
const fakeControls=Object.fromEntries(["#aplicacion","#categoria-consulta","#establecimiento-consulta","#buscar-stock","#estado-consulta","#categoria-dashboard","#establecimiento-dashboard","#volver-dashboard-stock","#titulo-resultados-stock"].map(id=>[id,{value:"",hidden:false,focus(){},scrollIntoView(){}}]));
fakeControls["#categoria-dashboard"].value="Analgésicos";
fakeControls["#establecimiento-dashboard"].value="Centro Sur";
fakeControls["#buscar-stock"].value="búsqueda anterior";
let destino="";
const navContext={$:id=>fakeControls[id],rolActual:"medico",mostrarVista:n=>destino=n};
vm.runInNewContext(between("  function abrirDetalleStock(", "  $$('[data-stock-detail]')")+"\nabrirDetalleStock('critico');",navContext);
assert.equal(destino,"consulta");
assert.equal(fakeControls["#categoria-consulta"].value,"Analgésicos");
assert.equal(fakeControls["#establecimiento-consulta"].value,"Centro Sur");
assert.equal(fakeControls["#estado-consulta"].value,"critico");
assert.equal(fakeControls["#buscar-stock"].value,"");
assert.equal(registrosFiltrados(fakeControls["#categoria-consulta"].value,fakeControls["#establecimiento-consulta"].value,"",fakeControls["#estado-consulta"].value).length,1);

assert.match(html, /id="trat-medico-nombre"[^>]*\breadonly\b/);
assert.match(html, /id="edit-trat-medico"[^>]*\breadonly\b/);
const nameField={value:"Médico anterior"}, editField={value:"Médico anterior"};
const formControls=new Map([["#trat-medico-nombre",nameField],["#edit-trat-medico",editField]]);
const syncName=js.split("\n").filter(line=>line.includes(".value = medico ? nombreCompleto() : ''")).join("\n");
assert.equal(syncName.split("\n").length,2);
const sessionContext={$:id=>formControls.get(id),medico:true,nombreCompleto:()=>"María Ejemplo"};
vm.runInNewContext(syncName,sessionContext);
assert.equal(nameField.value,"María Ejemplo");
sessionContext.nombreCompleto=()=>"Luis Prueba";
vm.runInNewContext(syncName,sessionContext);
assert.equal(nameField.value,"Luis Prueba");
assert.equal(editField.value,"Luis Prueba");
sessionContext.medico=false;
vm.runInNewContext(syncName,sessionContext);
assert.equal(nameField.value,"");
assert.equal(editField.value,"");
