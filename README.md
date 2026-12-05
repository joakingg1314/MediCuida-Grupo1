# MediCuida – Grupo 1

**Prototipo académico no oficial.** Sistema demostrativo de gestión inclusiva de medicamentos. No está afiliado al MINSA, no valida identidades profesionales ni consentimientos médicos. Usar únicamente DNIs y medicamentos ficticios.

## Funcionalidades

- Registro con **Paciente**, **Cuidador** o **Médico**, y campos específicos por rol.
- Inicio de sesión con DNI de prueba y contraseña.
- **Paciente:** puede consultar disponibilidad, crear tratamientos propios, confirmar tomas y consultar su historial.
- **Cuidador:** tiene las funciones de paciente y puede registrar, consultar y confirmar tomas del paciente cuyo DNI haya vinculado a su perfil.
- **Médico:** puede usar todas las opciones anteriores, además de Dashboard y Administrar stock. En tratamientos puede indicar DNI destino, su nombre, motivo e indicaciones; puede modificar registros con un motivo obligatorio.
- Si un médico modifica un tratamiento ajeno, el paciente recibe una **notificación dentro de «Mis medicamentos»**. No se envía correo, SMS ni alerta externa.
- **Historial:** permite consultar registros por DNI en los casos permitidos y exportar CSV.
- **Roles en Perfil:** Paciente ↔ Cuidador ↔ Paciente y Cuidador. Médico puede abandonar el rol con su contraseña, pero ninguna cuenta de paciente/cuidador puede elevarse a Médico desde Perfil.
- El inventario se consulta para todos los usuarios, pero solo Médico puede agregar, editar o eliminar stock. La API también valida esos permisos.

## Datos y pruebas

El inventario, los usuarios, los tratamientos, las tomas y las notificaciones se administran en **SQLite** dentro del servidor y se respaldan como una copia completa en **PostgreSQL externo** cuando `DATABASE_URL` está configurada. Al arrancar, MediCuida restaura la última copia. Los tratamientos antiguos de `localStorage` no se importan automáticamente.

Las autorizaciones por DNI y la autodeclaración de Médico son **solo demostrativas**. No usar con nombres, DNI, contactos, diagnósticos ni tratamientos médicos reales. Para un sistema real serían necesarios verificación de profesionales y establecimientos, consentimiento expreso del paciente, auditoría, políticas de acceso y protección de datos.

## Ejecución local

Necesitas Python 3.9+:

```bash
python backend/server.py
```

Luego abre http://127.0.0.1:8765.

## Render (publicación)

El archivo `render.yaml` incluye la configuración necesaria. El servidor usa `PORT`, `MEDICUIDA_HOST=0.0.0.0` y `MEDICUIDA_NO_BROWSER=1`.

**Almacenamiento en Render:** el disco del servicio web gratuito es efímero, pero MediCuida guarda una copia transaccional del archivo SQLite en **PostgreSQL externo** después de confirmar escrituras y la restaura al iniciar. Esto permite recuperar la base después de suspensiones y despliegues mientras PostgreSQL esté operativo. No es una migración a PostgreSQL nativo ni una solución de producción para uso simultáneo de múltiples instancias.

**Vencimiento:** la instancia gratuita de PostgreSQL utilizada aquí vence el **14 de diciembre de 2026**. Antes de entonces debe migrarse, renovarse o cambiar de plan para evitar perder los registros. Usar solo datos ficticios.

Los tests automatizados están en `tests/test_seguimiento.py` y su flujo de GitHub Actions en `.github/workflows/verificar.yml`.


## Funciones añadidas

- Asignación de tratamientos de demostración por parte del médico desde la consulta de disponibilidad, con aviso al paciente y datos de contacto.
- Dashboard con conteo de cuentas, visitas por pestaña y estadísticas de registros médicos.
- Perfil con celular de contacto editable, tamaño de texto mediano/grande/muy grande, temas de contraste y adaptación por tipo de daltonismo.
- Asistente virtual por voz que describe cada pestaña y confirma acciones.
- Blog de orientación y acceso al Observatorio de disponibilidad del SISMED (MINSA). Los enlaces oficiales son externos; el inventario del prototipo sigue siendo simulado.


## Chat y 30 cuentas sintéticas (mejora en revisión)
- En Blog, la conversación se habilita automáticamente al registrar una receta a un paciente o cuidador, también para registros históricos válidos. Cada participante puede buscar por nombre o DNI exacto dentro de sus propios vínculos. Los cuidadores no acceden al chat privado de un tercero por declarar su DNI.
- Mensajes guardados en SQLite, con respaldo por el mecanismo PostgreSQL existente. El chat es un prototipo: no usar para datos clínicos reales ni urgencias.
- Para una base de pruebas, configurar `MEDICUIDA_SEED_DEMO=1` al iniciar el servidor. Genera una única vez 15 pacientes, 10 cuidadores y 5 médicos sintéticos; no sobrescribe cuentas. Las contraseñas aleatorias no se publican ni exportan. Las visitas simuladas se registran por separado, sin fabricar accesos reales. Las asignaciones y tratamientos de ejemplo están identificados como Demo.
- La exportación Excel identifica el origen de las cuentas y mantiene las credenciales fuera del archivo.
- Google Analytics 4: pendiente de configurar una propiedad y revisar consentimiento/privacidad. No enviar DNI, nombre, correos, medicamentos, tratamientos, mensajes ni eventos clínicos a GA4. Los indicadores de tratamientos y visitas autenticadas permanecen en el dashboard propio.

### Integración de Google Analytics 4
El flujo G-SLN2PLK9JH se conecta solo a /estadisticas-demo, página pública independiente y sin datos de cuentas. El script se carga únicamente después de aceptar medición; se desactivan personalización y señales publicitarias. Mantener la medición mejorada apagada en la propiedad de GA4. Eventos: page_view y demo_click (demo_section con tres valores fijos). Los accesos, registros, visitas a secciones autenticadas, tratamientos y medicamentos permanecen en el dashboard propio; no se envían a Google. No usar el prototipo con información clínica real. Comprobar en Tiempo real de Analytics tras el despliegue; los bloqueadores pueden impedir recepción. Se requiere revisión de privacidad antes de cualquier uso fuera de la demostración académica.

### Cierre de mejoras
- Al restaurar la base persistente del servicio, se activa la generación idempotente de 30 cuentas sintéticas (puede deshabilitarse mediante MEDICUIDA_SEED_DEMO=0). No se modifican cuentas anteriores. Las cuentas sintéticas son registros de prueba para el dashboard, no cuentas de acceso distribuido: tienen claves aleatorias no recuperables. El acceso interactivo se prueba con las cuentas de prueba existentes.
- El dashboard separa las visitas simuladas y reales del prototipo, y muestra los medicamentos más registrados en la base académica. El botón Excel de cuentas genera una descarga independiente con ID interno, nombre, rol y origen, sin credenciales.
- Chat en Blog, búsqueda exacta por DNI sin transmitirlo en la URL, recarga automática cuando se mantiene la conversación abierta y verificación de acceso en servidor.

### Corrección de accesibilidad visual
Las tablas, tarjetas de tratamientos, horarios, estados vacíos, navegación activa, formularios, gráficos y mensajes utilizan fondos y texto coordinados para cada tema. La prueba de contraste en Chromium utiliza datos ficticios y verifica un mínimo de 4.5:1 en los componentes seleccionados de los temas de alto contraste.

### Navegación desde indicadores de stock
Los seis indicadores del Dashboard abren Disponibilidad con filtros de categoría y establecimiento conservados. Disponibles (>10), críticos (1–10) y agotados (0) son categorías excluyentes; el porcentaje de disponibilidad incluye todos los registros con existencias (>0). Los listados son ficticios y no determinan decisiones clínicas.

### Acceso privado a las 30 cuentas ficticias
Configurar en Render MEDICUIDA_DEMO_ACCESS_KEY con una clave aleatoria privada de al menos 32 caracteres. Al iniciar, únicamente el lote sintético exacto se habilita con contraseñas individuales derivadas de esa clave y almacenadas como hashes. Reiniciar con la misma clave no modifica las contraseñas. El propietario inicia sesión como médico, abre Dashboard > Accesos privados de las 30 cuentas de demostración, introduce la clave de exportación y descarga el Excel. No publicar la clave ni el archivo. El Excel general sigue sin contraseñas. Cambiar la clave de entorno rota únicamente las credenciales demo. No utilizar con información clínica real.

### Excel unificado de cuentas
El botón Excel de cuentas abre la exportación privada protegida. Incluye todas las cuentas, ID, nombres, apellidos, rol, origen, puesto y estado del acceso. Solo los 30 usuarios del lote sintético verificado incluyen DNI y contraseña completos; los DNI de las cuentas anteriores se enmascaran y sus contraseñas no se recuperan ni modifican. Se conserva una descarga sin credenciales para informes.

### Auditoría de calidad: seguridad y experiencia
- Los tratamientos e historial de otro titular requieren autorización explícita desde Perfil y accesibilidad. Los permisos del lote ficticio original se inicializan una sola vez; la revocación persiste. No se presume consentimiento de cuentas anteriores. Los chats existentes tienen su autorización independiente por pertenencia a conversación.
- Los médicos nuevos requieren MEDICUIDA_MEDICO_INVITE (secreto independiente de al menos 16 caracteres; sin configurar no se permite registrar médicos nuevos). Las cuentas existentes se mantienen.
- Límite de intentos por DNI, actualización del rol de sesión desde la base, limpieza de sesiones caducadas, HEAD/healthz y registros de solicitud sin consultas. El Excel general omite detalles de cuentas anteriores y mantiene totales; el privado conserva su protección. El sistema no está autorizado para uso clínico.


### Alcance académico
Se conserva el inventario, Dashboard, usuarios, tratamientos, historial, chat, accesibilidad, Analytics de demostración y Excel. No se agregan módulos empresariales ni bitácora de inventario. Las correcciones mínimas de seguridad y privacidad se mantienen para evitar accesos a datos de otras cuentas. Se conserva cualquier tabla de una versión anterior sin borrar sus registros.
