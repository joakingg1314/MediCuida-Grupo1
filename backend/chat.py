"""Mensajería privada para el prototipo académico; nunca introducir datos reales."""
import re
import sqlite3

CHAT = re.compile(r"^/api/chat/(\d{1,12})$")

def create_tables(connect):
    with connect() as db:
        db.executescript("""
        CREATE TABLE IF NOT EXISTS conversaciones (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            medico_dni TEXT NOT NULL,
            titular_dni TEXT NOT NULL,
            creado_en TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
            UNIQUE(medico_dni,titular_dni)
        );
        CREATE TABLE IF NOT EXISTS mensajes_chat (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            conversacion_id INTEGER NOT NULL REFERENCES conversaciones(id),
            autor_dni TEXT NOT NULL,
            texto TEXT NOT NULL,
            fecha TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
        );
        CREATE INDEX IF NOT EXISTS idx_chat_mensajes ON mensajes_chat(conversacion_id,id);
        """)
        # Registros históricos: solo médicos y titulares de cuentas existentes.
        db.execute("""
            INSERT OR IGNORE INTO conversaciones(medico_dni,titular_dni)
            SELECT DISTINCT t.autor_dni,t.titular_dni
            FROM tratamientos t JOIN usuarios m ON m.dni=t.autor_dni
            JOIN usuarios p ON p.dni=t.titular_dni
            WHERE m.rol='medico' AND p.rol IN ('paciente','cuidador','ambos')
              AND t.medico_nombre<>'' AND t.autor_dni<>t.titular_dni
              AND (t.medico_dni=t.autor_dni OR t.medico_dni='')
        """)

def link(db, medico, titular):
    if medico == titular:
        return
    # Compatible con pruebas anteriores que inicializan solo seguimiento.
    db.execute("""CREATE TABLE IF NOT EXISTS conversaciones (
        id INTEGER PRIMARY KEY AUTOINCREMENT, medico_dni TEXT NOT NULL,
        titular_dni TEXT NOT NULL, creado_en TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(medico_dni,titular_dni))""")
    db.execute("""INSERT OR IGNORE INTO conversaciones(medico_dni,titular_dni)
        SELECT m.dni,p.dni FROM usuarios m,usuarios p
        WHERE m.dni=? AND m.rol='medico' AND p.dni=?
          AND p.rol IN ('paciente','cuidador','ambos')""",(medico,titular))

def members(db, dni, role):
    return db.execute("""
        SELECT c.id,c.medico_dni,c.titular_dni,c.creado_en,
               m.nombres || ' ' || m.apellidos AS medico,
               p.nombres || ' ' || p.apellidos AS titular,
               (SELECT MAX(id) FROM mensajes_chat WHERE conversacion_id=c.id) AS ultimo
        FROM conversaciones c JOIN usuarios m ON m.dni=c.medico_dni
        JOIN usuarios p ON p.dni=c.titular_dni
        WHERE m.rol='medico' AND p.rol IN ('paciente','cuidador','ambos')
        AND ((?='medico' AND c.medico_dni=?) OR
             (? IN ('paciente','cuidador','ambos') AND c.titular_dni=?))
        ORDER BY COALESCE(ultimo,0) DESC,c.id DESC
    """,(role,dni,role,dni)).fetchall()

def dispatch(handler, method, path, connect):
    if path not in ("/api/chat","/api/chat/buscar") and not CHAT.fullmatch(path):
        return False
    session=handler.current_session()
    if not session:
        handler.json_out(401,{"error":"Inicia sesión."})
        return True
    dni=session["usuario"]["dni"]
    try:
        with connect() as db:
            current=db.execute("SELECT rol FROM usuarios WHERE dni=?",(dni,)).fetchone()
            if not current:
                handler.json_out(403,{"error":"Cuenta no disponible."})
                return True
            role=current["rol"]
            rows=members(db,dni,role)
            if (method=="GET" and path=="/api/chat") or (method=="POST" and path=="/api/chat/buscar"):
                query=handler.read_data().get("q","") if method=="POST" else ""
                if not isinstance(query,str) or len(query)>120:
                    raise ValueError("Búsqueda inválida.")
                q=query.strip().casefold()
                records=[]
                for r in rows:
                    other=r["titular"] if role=="medico" else r["medico"]
                    other_dni=r["titular_dni"] if role=="medico" else r["medico_dni"]
                    # No mostrar DNI completo; aceptar búsqueda exacta solo en vínculos autorizados.
                    if not q or (q.isdecimal() and q==other_dni) or (not q.isdecimal() and q in other.casefold()):
                        records.append({"id":r["id"],"nombre":other,"dni_final":other_dni[-4:]})
                handler.json_out(200,{"conversaciones":records})
                return True
            match=CHAT.fullmatch(path)
            if match:
                cid=int(match.group(1))
                if not any(r["id"]==cid for r in rows):
                    handler.json_out(404,{"error":"Conversación no disponible."})
                    return True
                if method=="GET":
                    messages=db.execute("""SELECT id,autor_dni,texto,fecha FROM mensajes_chat
                        WHERE conversacion_id=? ORDER BY id DESC LIMIT 100""",(cid,)).fetchall()
                    handler.json_out(200,{"mensajes":[{"id":m["id"],"propio":m["autor_dni"]==dni,
                        "texto":m["texto"],"fecha":m["fecha"]} for m in reversed(messages)]})
                    return True
                if method=="POST":
                    raw=handler.read_data().get("texto")
                    if not isinstance(raw,str) or not 1<=len(raw.strip())<=1000:
                        raise ValueError("Escribe un mensaje de 1 a 1000 caracteres.")
                    db.execute("INSERT INTO mensajes_chat(conversacion_id,autor_dni,texto) VALUES(?,?,?)",
                               (cid,dni,raw.strip()))
                    # Responder después de guardar los mensajes.
                else:
                    handler.json_out(405,{"error":"Método no permitido."})
                    return True
            else:
                handler.json_out(405,{"error":"Método no permitido."})
                return True
        handler.json_out(201,{"ok":True})
    except ValueError as exc:
        handler.json_out(400,{"error":str(exc)})
    except sqlite3.Error:
        handler.json_out(500,{"error":"No se pudo completar la operación."})
    return True
