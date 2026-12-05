"""MediCuida Grupo 1: prototipo académico, no usar con datos personales reales."""
from __future__ import annotations
import hashlib
import hmac
import json
import os
import re
import secrets
import sqlite3
import time
import webbrowser
from pathlib import Path
from threading import Lock
from http import HTTPStatus
from http.cookies import SimpleCookie
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlsplit
import seguimiento
import persistencia
import excel_export
import chat
import demo
from datetime import datetime

ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = Path(__file__).resolve().parent / "datos"
DATA_DIR.mkdir(exist_ok=True)
DB = DATA_DIR / "medicuida.sqlite3"
PORT = int(os.environ.get("PORT") or os.environ.get("MEDICUIDA_PORT", "8765"))
HOST = os.environ.get("MEDICUIDA_HOST", "127.0.0.1")
SESSIONS = {}
LOCK = Lock()
SESSION_AGE = 8 * 3600
COOKIE = "medicuida_session"
LOGIN_ATTEMPTS = {}
LOGIN_WINDOW = 300
LOGIN_LIMIT = 8
STATIC = {"/": "index.html", "/index.html": "index.html", "/styles.css": "styles.css", "/app.js": "app.js", "/estadisticas-demo": "estadisticas-demo.html", "/analytics-demo.js": "analytics-demo.js"}
MIMES = {".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "application/javascript; charset=utf-8"}
MED_PATH = re.compile(r"^/api/medicamentos/MED-(\d{1,9})$")
DNI = re.compile(r"^[0-9]{8}$")
EMAIL = re.compile(r"^[^\s@]+@[^\s@]+\.[^\s@]+$")

def connect():
    return persistencia.open_connection(DB)

def init_db():
    with connect() as c:
        c.executescript("""
            CREATE TABLE IF NOT EXISTS usuarios(
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                nombres TEXT NOT NULL, apellidos TEXT NOT NULL, dni TEXT NOT NULL UNIQUE,
                correo TEXT NOT NULL UNIQUE, salt TEXT NOT NULL, hash TEXT NOT NULL,
                rol TEXT NOT NULL DEFAULT 'paciente',
                dni_paciente TEXT,
                ruc TEXT,
                puesto TEXT,
                telefono TEXT NOT NULL DEFAULT ''
            );
            CREATE TABLE IF NOT EXISTS medicamentos(
                codigo INTEGER PRIMARY KEY AUTOINCREMENT,
                nombre TEXT NOT NULL, categoria TEXT NOT NULL, establecimiento TEXT NOT NULL,
                stock INTEGER NOT NULL CHECK(stock>=0)
            );
            CREATE TABLE IF NOT EXISTS configuracion(clave TEXT PRIMARY KEY, valor TEXT);
            CREATE TABLE IF NOT EXISTS visitas_pestanas(
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                dni TEXT NOT NULL,
                rol TEXT NOT NULL,
                vista TEXT NOT NULL,
                visitado_en TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
            );
            CREATE INDEX IF NOT EXISTS idx_visitas_vista ON visitas_pestanas(vista);
            CREATE INDEX IF NOT EXISTS idx_visitas_dni ON visitas_pestanas(dni);
        """)
        # Migración compatible con usuarios registrados en versiones anteriores.
        existing = {row["name"] for row in c.execute("PRAGMA table_info(usuarios)")}
        for name, ddl in (
            ("rol", "TEXT NOT NULL DEFAULT 'paciente'"),
            ("dni_paciente", "TEXT"),
            ("ruc", "TEXT"),
            ("puesto", "TEXT"),
            ("telefono", "TEXT NOT NULL DEFAULT ''"),
        ):
            if name not in existing:
                c.execute(f"ALTER TABLE usuarios ADD COLUMN {name} {ddl}")
        # Si la base ya contiene datos, conserva cambios anteriores.
        # La ampliación a 150 registros se ejecuta una sola vez por base.
        catalogo = json.loads((ROOT / "backend" / "medicamentos_iniciales.json").read_text(encoding="utf-8"))
        if not c.execute("SELECT 1 FROM configuracion WHERE clave='seeded'").fetchone():
            c.executemany("INSERT INTO medicamentos(codigo,nombre,categoria,establecimiento,stock) VALUES (:codigo,:nombre,:categoria,:establecimiento,:stock)",catalogo)
            c.execute("INSERT INTO configuracion(clave,valor) VALUES('seeded','1')")
        if not c.execute("SELECT 1 FROM configuracion WHERE clave='catalogo150_v2'").fetchone():
            c.executemany("INSERT OR IGNORE INTO medicamentos(codigo,nombre,categoria,establecimiento,stock) VALUES (:codigo,:nombre,:categoria,:establecimiento,:stock)",catalogo)
            c.execute("INSERT INTO configuracion(clave,valor) VALUES('catalogo150_v2','1')")
        # Se registra actividad posterior a la instalación, no se inventan fechas históricas.
        c.executescript("""
            CREATE TABLE IF NOT EXISTS movimientos_stock(
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                codigo INTEGER NOT NULL, nombre TEXT NOT NULL,
                accion TEXT NOT NULL, antes INTEGER, despues INTEGER,
                fecha TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
            );
            CREATE TRIGGER IF NOT EXISTS stock_registro_alta AFTER INSERT ON medicamentos
            BEGIN
                INSERT INTO movimientos_stock(codigo,nombre,accion,antes,despues)
                VALUES(NEW.codigo,NEW.nombre,'Alta',NULL,NEW.stock);
            END;
            CREATE TRIGGER IF NOT EXISTS stock_registro_edicion AFTER UPDATE ON medicamentos
            WHEN OLD.stock<>NEW.stock OR OLD.nombre<>NEW.nombre OR OLD.categoria<>NEW.categoria OR OLD.establecimiento<>NEW.establecimiento
            BEGIN
                INSERT INTO movimientos_stock(codigo,nombre,accion,antes,despues)
                VALUES(NEW.codigo,NEW.nombre,'Edición',OLD.stock,NEW.stock);
            END;
            CREATE TRIGGER IF NOT EXISTS stock_registro_baja AFTER DELETE ON medicamentos
            BEGIN
                INSERT INTO movimientos_stock(codigo,nombre,accion,antes,despues)
                VALUES(OLD.codigo,OLD.nombre,'Baja',OLD.stock,NULL);
            END;
        """)


def med(row):
    return {"id": f"MED-{row['codigo']:03d}", "nombre": row["nombre"],
            "categoria": row["categoria"], "establecimiento": row["establecimiento"],
            "stock": row["stock"]}

def user(row):
    return {k: row[k] for k in ("nombres", "apellidos", "dni", "correo", "rol", "dni_paciente", "ruc", "puesto", "telefono")}

def clean(value, field, minimum=2, maximum=90):
    if not isinstance(value, str):
        raise ValueError(f"El campo {field} es obligatorio.")
    value = " ".join(value.split())
    if not minimum <= len(value) <= maximum or any(ord(c)<32 for c in value):
        raise ValueError(f"El campo {field} no es válido.")
    return value

def validate_phone(value):
    if not isinstance(value, str):
        raise ValueError("Ingresa un número de celular de contacto.")
    digits = re.sub(r"\D", "", value)
    if len(digits) == 11 and digits.startswith("51"):
        digits = digits[2:]
    if not re.fullmatch(r"9[0-9]{8}", digits):
        raise ValueError("El celular debe tener 9 dígitos y empezar por 9. También puedes escribir +51.")
    return digits

def validate_med(data):
    result = {k: clean(data.get(k), k, 2, size) for k,size in
              (("nombre",90),("categoria",65),("establecimiento",110))}
    stock = data.get("stock")
    if type(stock) is not int or not 0 <= stock <= 1000000:
        raise ValueError("El stock debe ser un número entero no negativo.")
    result["stock"] = stock
    return result

def validate_user(data):
    if not isinstance(data, dict):
        raise ValueError("Los datos de registro deben enviarse como un objeto JSON.")
    rol = data.get("rol")
    if rol not in ("paciente", "cuidador", "medico"):
        raise ValueError("Selecciona un rol válido: Paciente, Cuidador o Médico.")
    result = {"rol": rol,
              "nombres": clean(data.get("nombres"),"nombres",2,80),
              "apellidos": clean(data.get("apellidos"),"apellidos",2,100)}
    dni = data.get("dni")
    if not isinstance(dni,str) or not DNI.fullmatch(dni):
        raise ValueError("El DNI debe contener exactamente ocho números.")
    correo = data.get("correo")
    if not isinstance(correo,str) or len(correo)>120 or not EMAIL.fullmatch(correo.strip()):
        raise ValueError("El correo electrónico no es válido.")
    telefono = validate_phone(data.get("telefono"))
    password = data.get("contrasena")
    if not isinstance(password,str) or not 8 <= len(password) <= 72 or password != password.strip():
        raise ValueError("La contraseña debe tener entre 8 y 72 caracteres, sin espacios al inicio o final.")
    datos_rol = {"dni_paciente": None, "ruc": None, "puesto": None}
    if rol == "cuidador":
        dni_paciente = data.get("dni_paciente")
        if not isinstance(dni_paciente, str) or not DNI.fullmatch(dni_paciente):
            raise ValueError("Ingresa el DNI de ocho dígitos del paciente.")
        if dni_paciente == dni:
            raise ValueError("El DNI del paciente debe ser diferente de tu DNI.")
        datos_rol["dni_paciente"] = dni_paciente
    if rol == "medico":
        ruc = data.get("ruc")
        if not isinstance(ruc, str) or not re.fullmatch(r"[0-9]{11}", ruc):
            raise ValueError("El RUC del establecimiento debe tener exactamente 11 dígitos.")
        datos_rol["ruc"] = ruc
        datos_rol["puesto"] = clean(data.get("puesto"), "puesto", 2, 100)
    return {**result, **datos_rol, "dni": dni, "correo": correo.strip().lower(), "telefono": telefono, "contrasena":password}

def reserve_login(dni, now=None):
    now=time.monotonic() if now is None else now
    with LOCK:
        for key in list(LOGIN_ATTEMPTS):
            if LOGIN_ATTEMPTS[key][0]+LOGIN_WINDOW <= now: del LOGIN_ATTEMPTS[key]
        start,count=LOGIN_ATTEMPTS.get(dni,(now,0))
        if count>=LOGIN_LIMIT: return False
        if len(LOGIN_ATTEMPTS)>=10000 and dni not in LOGIN_ATTEMPTS: return False
        LOGIN_ATTEMPTS[dni]=(start,count+1)
        return True

def clear_login(dni):
    with LOCK: LOGIN_ATTEMPTS.pop(dni,None)

class Handler(BaseHTTPRequestHandler):
    server_version = "MediCuidaDemo/3"
    def log_request(self,code="-",size="-"):
        # Excluir query strings: pueden contener DNI en rutas heredadas.
        self.log_message("%s %s %s",self.command,urlsplit(self.path).path,code)
    def headers_common(self):
        self.send_header("Cache-Control","no-store")
        self.send_header("X-Content-Type-Options","nosniff")
        self.send_header("X-Frame-Options","DENY")
        self.send_header("Referrer-Policy","no-referrer")
        self.send_header("Permissions-Policy","camera=(), microphone=(), geolocation=()")
    def json_out(self, status, obj, cookie=None):
        raw = json.dumps(obj,ensure_ascii=False).encode()
        self.send_response(status); self.headers_common()
        self.send_header("Content-Type","application/json; charset=utf-8")
        self.send_header("Content-Length",str(len(raw)))
        if cookie: self.send_header("Set-Cookie",cookie)
        self.end_headers(); self.wfile.write(raw)
    def new_cookie(self, value, age):
        secure = "; Secure" if self.headers.get("X-Forwarded-Proto","").lower()=="https" else ""
        return f"{COOKIE}={value}; Path=/; HttpOnly; SameSite=Strict; Max-Age={age}{secure}"
    def read_data(self):
        if self.headers.get("Content-Type","").split(";")[0].strip()!="application/json":
            raise ValueError("Se requiere application/json.")
        try: length = int(self.headers.get("Content-Length","-1"))
        except ValueError: raise ValueError("Solicitud inválida.") from None
        if not 1 <= length <= 16384: raise ValueError("Solicitud demasiado grande o vacía.")
        try: data = json.loads(self.rfile.read(length).decode("utf-8"))
        except (UnicodeError,ValueError): raise ValueError("JSON inválido.") from None
        if not isinstance(data,dict): raise ValueError("Se esperaba un objeto JSON.")
        return data
    def valid_origin(self):
        origin = self.headers.get("Origin")
        if not origin: return True
        p = urlsplit(origin)
        scheme = self.headers.get("X-Forwarded-Proto") or "http"
        return p.scheme.lower()==scheme.lower() and p.netloc.lower()==self.headers.get("Host","").lower()
    def current_session(self):
        try:
            cookies=SimpleCookie(); cookies.load(self.headers.get("Cookie",""))
            token=cookies.get(COOKIE)
            if token is None: return None
            with LOCK:
                session=SESSIONS.get(token.value)
                if not session: return None
                if session["expiry"]<time.time():
                    SESSIONS.pop(token.value,None)
                    return None
            with connect() as c:
                row=c.execute("SELECT * FROM usuarios WHERE dni=?",(session["usuario"]["dni"],)).fetchone()
            if row is None: return None
            session["usuario"]=user(row)
            return session
        except Exception: return None
    def auth(self):
        if self.current_session(): return True
        self.json_out(HTTPStatus.UNAUTHORIZED,{"error":"Debes iniciar sesión."})
        return False
    def auth_medico(self):
        session = self.current_session()
        if not session:
            self.json_out(HTTPStatus.UNAUTHORIZED, {"error":"Debes iniciar sesión."})
            return False
        if session["usuario"].get("rol") != "medico":
            self.json_out(HTTPStatus.FORBIDDEN, {"error":"Solo los médicos tienen permiso para administrar el stock."})
            return False
        return True
    def do_HEAD(self):
        path=urlsplit(self.path).path
        if path not in STATIC and path!="/healthz":
            self.send_response(404);self.headers_common();self.end_headers();return
        self.send_response(200);self.headers_common()
        self.send_header("Content-Type",MIMES[(ROOT/STATIC[path]).suffix] if path in STATIC else "application/json")
        self.end_headers()
    def do_GET(self):
        path=urlsplit(self.path).path
        if path=="/healthz": return self.json_out(200,{"status":"ok"})
        if chat.dispatch(self,"GET",path,connect): return
        if seguimiento.dispatch(self,"GET",path,connect): return
        if path=="/api/sesion":
            session=self.current_session()
            return self.json_out(200,{"autenticado":bool(session),"usuario":session["usuario"] if session else None})
        if path in ("/api/dashboard/exportar-excel","/api/dashboard/exportar-usuarios"):
            if not self.auth_medico(): return
            try:
                with connect() as c:
                    report_data = excel_export.privacy_safe_report(c)
                solo_usuarios = path.endswith("exportar-usuarios")
                payload = excel_export.build_accounts_workbook(report_data) if solo_usuarios else excel_export.build_workbook(report_data)
                filename = ("MediCuida_Cuentas_" if solo_usuarios else "MediCuida_Reporte_") + datetime.now().strftime("%Y%m%d_%H%M%S") + ".xlsx"
                self.send_response(200)
                self.headers_common()
                self.send_header("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
                self.send_header("Content-Disposition", f'attachment; filename="{filename}"')
                self.send_header("Content-Length", str(len(payload)))
                self.end_headers()
                self.wfile.write(payload)
                return
            except Exception as exc:
                print("No se pudo generar el informe Excel:", type(exc).__name__, flush=True)
                return self.json_out(500, {"error":"No se pudo generar el Excel. Revisa que las estadísticas estén disponibles e inténtalo nuevamente."})
        if path=="/api/dashboard/estadisticas":
            if not self.auth_medico(): return
            with connect() as c:
                total_usuarios = c.execute("SELECT COUNT(*) FROM usuarios").fetchone()[0]
                pacientes = c.execute("SELECT COUNT(*) FROM usuarios WHERE rol IN ('paciente','ambos')").fetchone()[0]
                cuidadores = c.execute("SELECT COUNT(*) FROM usuarios WHERE rol IN ('cuidador','ambos')").fetchone()[0]
                medicos = c.execute("SELECT COUNT(*) FROM usuarios WHERE rol='medico'").fetchone()[0]
                usuarios_ingresaron = c.execute("SELECT COUNT(DISTINCT dni) FROM visitas_pestanas WHERE vista='acceso'").fetchone()[0]
                ingresos_totales = c.execute("SELECT COUNT(*) FROM visitas_pestanas WHERE vista='acceso'").fetchone()[0]
                visitas = [dict(r) for r in c.execute("""
                    SELECT vista, COUNT(*) AS visitas, COUNT(DISTINCT dni) AS usuarios
                    FROM visitas_pestanas WHERE vista <> 'acceso' GROUP BY vista ORDER BY visitas DESC, vista
                """).fetchall()]
                actividad_medicos = [dict(r) for r in c.execute("""
                    SELECT u.dni,
                        COALESCE(
                            (SELECT MAX(t.medico_nombre) FROM tratamientos t
                             WHERE t.autor_dni=u.dni AND t.medico_nombre <> ''
                               AND (t.medico_dni=u.dni OR (t.medico_dni='' AND u.rol='medico'))),
                            TRIM(COALESCE(u.nombres,'') || ' ' || COALESCE(u.apellidos,'')),
                            'Médico'
                        ) AS nombre,
                        (SELECT COUNT(*) FROM tratamientos t
                         WHERE t.autor_dni=u.dni AND t.medico_nombre <> ''
                           AND (t.medico_dni=u.dni OR (t.medico_dni='' AND u.rol='medico'))) AS registros,
                        (SELECT COUNT(*) FROM tratamientos t
                         WHERE t.autor_dni=u.dni AND t.medico_nombre <> ''
                           AND (t.medico_dni=u.dni OR (t.medico_dni='' AND u.rol='medico'))
                           AND t.titular_dni <> t.autor_dni) AS asignados,
                        (SELECT COUNT(DISTINCT t.titular_dni) FROM tratamientos t
                         WHERE t.autor_dni=u.dni AND t.medico_nombre <> ''
                           AND (t.medico_dni=u.dni OR (t.medico_dni='' AND u.rol='medico'))
                           AND t.titular_dni <> t.autor_dni) AS pacientes,
                        (SELECT COUNT(*) FROM avisos a WHERE a.medico_dni=u.dni) AS modificaciones
                    FROM usuarios u
                    WHERE u.rol='medico'
                       OR EXISTS (SELECT 1 FROM tratamientos t WHERE t.autor_dni=u.dni AND t.medico_nombre <> ''
                                  AND (t.medico_dni=u.dni OR (t.medico_dni='' AND u.rol='medico')))
                       OR EXISTS (SELECT 1 FROM avisos a WHERE a.medico_dni=u.dni)
                    ORDER BY registros DESC, nombre
                """).fetchall()]
                asignaciones = [dict(r) for r in c.execute("""
                    SELECT t.autor_dni AS medico_dni,
                        COALESCE(MAX(t.medico_nombre),'Médico') AS medico,
                        COALESCE(MAX(TRIM(COALESCE(p.nombres,'') || ' ' || COALESCE(p.apellidos,''))),'Paciente') AS paciente,
                        t.titular_dni AS titular_dni,
                        substr(t.titular_dni,-4) AS dni_final,
                        COUNT(*) AS registros
                    FROM tratamientos t
                    LEFT JOIN usuarios p ON p.dni=t.titular_dni
                    WHERE t.medico_nombre <> '' AND t.titular_dni <> t.autor_dni
                      AND (t.medico_dni=t.autor_dni OR (t.medico_dni='' AND EXISTS
                           (SELECT 1 FROM usuarios u WHERE u.dni=t.autor_dni AND u.rol='medico')))
                    GROUP BY t.autor_dni,t.titular_dni
                    ORDER BY registros DESC, medico, paciente
                """).fetchall()]
                movimientos=[dict(r) for r in c.execute("SELECT codigo,nombre,accion,antes,despues,fecha FROM movimientos_stock ORDER BY id DESC LIMIT 20")]
                datos_demo = demo.summary(c)
                demo_ids={r["dni"] for r in c.execute("SELECT DISTINCT u.dni FROM usuarios u JOIN visitas_demo v ON v.dni=u.dni WHERE u.correo=u.dni || '@medicuida.example' AND u.apellidos LIKE '% Demo %'")}
                top_registros = [dict(r) for r in c.execute("SELECT nombre, COUNT(*) AS registros FROM tratamientos WHERE nombre LIKE 'Medicamento ficticio %' AND titular_dni IN (SELECT dni FROM visitas_demo) GROUP BY nombre ORDER BY registros DESC,nombre LIMIT 8")]
                for i,row in enumerate(actividad_medicos):
                    if row["dni"] not in demo_ids: row["nombre"]="Médico registrado "+str(i+1)
                    row.pop("dni",None)
                asignaciones=[row for row in asignaciones if row["medico_dni"] in demo_ids and row["titular_dni"] in demo_ids]
                for row in asignaciones:
                    row.pop("medico_dni",None)
                    row.pop("titular_dni",None)
            return self.json_out(200, {
                "demo": datos_demo, "top_registros":top_registros,"movimientos_stock":movimientos,
                "usuarios": {"total": total_usuarios, "pacientes": pacientes, "cuidadores": cuidadores, "medicos": medicos,
                             "ingresaron": usuarios_ingresaron, "accesos": ingresos_totales},
                "visitas": visitas,
                "medicos": {
                    "con_registros": sum(1 for r in actividad_medicos if int(r["registros"] or 0) > 0),
                    "registros": sum(int(r["registros"] or 0) for r in actividad_medicos),
                    "asignados": sum(int(r["asignados"] or 0) for r in actividad_medicos),
                    "pacientes": sum(int(r["pacientes"] or 0) for r in actividad_medicos),
                    "detalle": actividad_medicos
                },
                "asignaciones": asignaciones
            })
        if path=="/api/medicamentos":
            if not self.auth(): return
            with connect() as c: rows=c.execute("SELECT * FROM medicamentos ORDER BY codigo").fetchall()
            return self.json_out(200,{"medicamentos":[med(r) for r in rows]})
        if path in STATIC:
            file=ROOT/STATIC[path]
            raw=file.read_bytes()
            self.send_response(200);self.headers_common()
            self.send_header("Content-Type",MIMES[file.suffix])
            self.send_header("Content-Length",str(len(raw)))
            self.end_headers();self.wfile.write(raw)
            return
        self.json_out(404,{"error":"Ruta no encontrada."})
    def do_POST(self):
        if not self.valid_origin(): return self.json_out(403,{"error":"Origen no autorizado."})
        path=urlsplit(self.path).path
        if chat.dispatch(self,"POST",path,connect): return
        if seguimiento.dispatch(self,"POST",path,connect): return
        if path in ("/api/dashboard/exportar-accesos-demo","/api/dashboard/exportar-cuentas-privado"):
            if not self.auth_medico(): return
            try:
                data=self.read_data()
            except ValueError as exc:
                return self.json_out(400,{"error":str(exc)})
            key=os.environ.get("MEDICUIDA_DEMO_ACCESS_KEY","")
            supplied=data.get("clave")
            if len(key)<32:
                return self.json_out(503,{"error":"El propietario debe configurar la clave privada de accesos demo."})
            if not isinstance(supplied,str) or not hmac.compare_digest(key.encode(),supplied.encode()):
                return self.json_out(403,{"error":"Clave de exportación incorrecta."})
            try:
                combined=path.endswith("exportar-cuentas-privado")
                with connect() as c:
                    rows=demo.combined_account_rows(c,key) if combined else demo.access_rows(c,key)
                payload=excel_export.build_combined_accounts_workbook(rows) if combined else excel_export.build_demo_access_workbook(rows)
                self.send_response(200)
                self.headers_common()
                self.send_header("Content-Type","application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
                filename="MediCuida_Cuentas_Privado.xlsx" if combined else "MediCuida_Accesos_Demo.xlsx"
                self.send_header("Content-Disposition",f'attachment; filename="{filename}"')
                self.send_header("Content-Length",str(len(payload)))
                self.end_headers()
                self.wfile.write(payload)
                return
            except ValueError as exc:
                return self.json_out(409,{"error":str(exc)})
            except Exception:
                return self.json_out(500,{"error":"No se pudo generar el archivo privado."})
        if path=="/api/logout":
            try:
                cookies=SimpleCookie();cookies.load(self.headers.get("Cookie",""))
                item=cookies.get(COOKIE)
                if item:
                    with LOCK: SESSIONS.pop(item.value,None)
            except Exception: pass
            return self.json_out(200,{"ok":True},self.new_cookie("",0))
        if path=="/api/contacto":
            if not self.auth(): return
            try:
                telefono = validate_phone(self.read_data().get("telefono"))
            except ValueError as e:
                return self.json_out(400, {"error": str(e)})
            session = self.current_session()
            with connect() as c:
                c.execute("UPDATE usuarios SET telefono=? WHERE dni=?", (telefono, session["usuario"]["dni"]))
                row = c.execute("SELECT * FROM usuarios WHERE dni=?", (session["usuario"]["dni"],)).fetchone()
            if not row: return self.json_out(404, {"error":"No se encontró tu cuenta."})
            session["usuario"] = user(row)
            return self.json_out(200, {"usuario":session["usuario"], "mensaje":"Número de contacto actualizado."})
        if path=="/api/visitas":
            if not self.auth(): return
            try:
                data = self.read_data()
            except ValueError as e:
                return self.json_out(400, {"error":str(e)})
            vista = data.get("vista")
            permitidas = {"inicio","consulta","dashboard","inventario","tratamientos","historial","ayuda","blog","perfil"}
            if vista not in permitidas:
                return self.json_out(400, {"error":"La pestaña indicada no es válida."})
            session = self.current_session()
            with connect() as c:
                c.execute("INSERT INTO visitas_pestanas(dni,rol,vista) VALUES(?,?,?)",
                          (session["usuario"]["dni"],session["usuario"]["rol"],vista))
            return self.json_out(201, {"ok":True})
        if path=="/api/register":
            try:
                raw=self.read_data()
                data=validate_user(raw)
            except ValueError as e: return self.json_out(400,{"error":str(e)})
            if data["rol"]=="medico":
                invite=os.environ.get("MEDICUIDA_MEDICO_INVITE","")
                supplied=raw.get("invitacion")
                if len(invite)<16 or not isinstance(supplied,str) or not hmac.compare_digest(invite.encode(),supplied.encode()):
                    return self.json_out(403,{"error":"Para crear una cuenta médica de prueba solicita una invitación al responsable del proyecto."})
            salt=secrets.token_bytes(16)
            digest=hashlib.pbkdf2_hmac("sha256",data["contrasena"].encode(),salt,200000).hex()
            try:
                with connect() as c:
                    c.execute("""INSERT INTO usuarios(nombres,apellidos,dni,correo,salt,hash,rol,dni_paciente,ruc,puesto,telefono)
                                 VALUES(?,?,?,?,?,?,?,?,?,?,?)""",
                              (data["nombres"],data["apellidos"],data["dni"],data["correo"],
                               salt.hex(),digest,data["rol"],data["dni_paciente"],data["ruc"],data["puesto"],data["telefono"]))
            except sqlite3.IntegrityError as e:
                error=str(e)
                msg="Ese DNI ya está registrado." if "usuarios.dni" in error else "Ese correo ya está registrado." if "usuarios.correo" in error else "Error al registrar el usuario."
                return self.json_out(409,{"error":msg})
            return self.json_out(201,{"ok":True,"mensaje":"Cuenta creada. Inicia sesión con DNI y contraseña."})
        if path=="/api/login":
            try: data=self.read_data()
            except ValueError as e: return self.json_out(400,{"error":str(e)})
            dni=data.get("dni"); pw=data.get("contrasena")
            if not isinstance(dni,str) or not DNI.fullmatch(dni) or not isinstance(pw,str) or not 1<=len(pw)<=256:
                return self.json_out(400,{"error":"Ingresa DNI y contraseña válidos."})
            if not reserve_login(dni):
                return self.json_out(429,{"error":"Demasiados intentos. Inténtalo después de cinco minutos."})
            with connect() as c: row=c.execute("SELECT * FROM usuarios WHERE dni=?",(dni,)).fetchone()
            salt=bytes.fromhex(row["salt"]) if row else b"\x00"*16
            digest=hashlib.pbkdf2_hmac("sha256",pw.encode(),salt,200000).hex()
            if row is None or not hmac.compare_digest(row["hash"],digest):
                return self.json_out(401,{"error":"DNI o contraseña incorrectos."})
            clear_login(dni)
            account=user(row); token=secrets.token_urlsafe(32)
            with LOCK:
                now=time.time()
                for old in list(SESSIONS):
                    if SESSIONS[old]["expiry"]<=now: del SESSIONS[old]
                SESSIONS[token]={"expiry":now+SESSION_AGE,"usuario":account}
            try:
                with connect() as c:
                    c.execute("INSERT INTO visitas_pestanas(dni,rol,vista) VALUES(?,?,?)",(account["dni"],account["rol"],"acceso"))
            except Exception:
                pass  # Un fallo del contador no debe impedir el inicio de sesión.
            return self.json_out(200,{"ok":True,"usuario":account},self.new_cookie(token,SESSION_AGE))
        if path=="/api/medicamentos":
            if not self.auth_medico(): return
            try: data=validate_med(self.read_data())
            except ValueError as e: return self.json_out(400,{"error":str(e)})
            with connect() as c:
                cur=c.execute("INSERT INTO medicamentos(nombre,categoria,establecimiento,stock) VALUES (:nombre,:categoria,:establecimiento,:stock)",data)
                row=c.execute("SELECT * FROM medicamentos WHERE codigo=?",(cur.lastrowid,)).fetchone()
            return self.json_out(201,{"medicamento":med(row),"mensaje":"Medicamento agregado."})
        return self.json_out(404,{"error":"Ruta no encontrada."})
    def do_PUT(self):
        if not self.valid_origin(): return self.json_out(403,{"error":"Origen no autorizado."})
        path=urlsplit(self.path).path
        if seguimiento.dispatch(self,"PUT",path,connect): return
        m=MED_PATH.fullmatch(path)
        if not m: return self.json_out(404,{"error":"Ruta no encontrada."})
        if not self.auth_medico(): return
        try: data=validate_med(self.read_data())
        except ValueError as e: return self.json_out(400,{"error":str(e)})
        with connect() as c:
            cur=c.execute("UPDATE medicamentos SET nombre=:nombre,categoria=:categoria,establecimiento=:establecimiento,stock=:stock WHERE codigo=:codigo",{**data,"codigo":int(m.group(1))})
            row=c.execute("SELECT * FROM medicamentos WHERE codigo=?",(int(m.group(1)),)).fetchone() if cur.rowcount else None
        if not row: return self.json_out(404,{"error":"Medicamento no encontrado."})
        return self.json_out(200,{"medicamento":med(row),"mensaje":"Medicamento actualizado."})
    def do_DELETE(self):
        if not self.valid_origin(): return self.json_out(403,{"error":"Origen no autorizado."})
        path=urlsplit(self.path).path
        if seguimiento.dispatch(self,"DELETE",path,connect): return
        m=MED_PATH.fullmatch(path)
        if not m: return self.json_out(404,{"error":"Ruta no encontrada."})
        if not self.auth_medico(): return
        with connect() as c: cur=c.execute("DELETE FROM medicamentos WHERE codigo=?",(int(m.group(1)),))
        if not cur.rowcount: return self.json_out(404,{"error":"Medicamento no encontrado."})
        return self.json_out(200,{"ok":True,"mensaje":"Medicamento eliminado."})

def main():
    # En Render, restaura primero la última copia desde el Postgres externo.
    # Si DATABASE_URL está configurada y Postgres falla, NO iniciar con datos vacíos.
    restored = persistencia.restore_database(DB)
    init_db()
    seguimiento.create_tables(connect)
    chat.create_tables(connect)
    demo.create_tables(connect)
    # Activar una vez en el servicio con copia restaurada; localmente solo por solicitud expresa.
    if os.environ.get("MEDICUIDA_SEED_DEMO", "1" if restored else "0") == "1":
        print("Cuentas demo nuevas:", demo.seed(connect), flush=True)
    demo.seed_permissions(connect)
    access_key=os.environ.get("MEDICUIDA_DEMO_ACCESS_KEY","")
    if access_key:
        try:
            print("Accesos demo habilitados o rotados:",demo.configure_access(connect,access_key),flush=True)
        except ValueError:
            # No interrumpir el servicio si el lote no coincide. No imprimir claves.
            print("Accesos demo no habilitados: revisar la configuración y el lote.",flush=True)
    server=ThreadingHTTPServer((HOST,PORT),Handler)
    url=f"http://127.0.0.1:{PORT}"
    print("MediCuida Grupo 1",url,flush=True)
    if os.environ.get("MEDICUIDA_NO_BROWSER")!="1": webbrowser.open(url)
    try: server.serve_forever()
    except KeyboardInterrupt: pass
    finally: server.server_close()

if __name__=="__main__": main()
