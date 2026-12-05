"""Datos sintéticos optativos, sin datos de personas reales ni recomendaciones médicas."""
import hashlib
import hmac
import re
import random
import secrets
from datetime import date,timedelta
import chat
import seguimiento

def seed(connect):
    rng=random.Random(20261203)
    with connect() as db:
        if db.execute("SELECT 1 FROM configuracion WHERE clave='demo30_v1'").fetchone():
            return 0
        first=["Lucía","Mateo","Camila","Diego","Valeria","Daniel","Sofía","Gabriel","Elena","Andrés","Paula","Bruno","Julia","Mario","Clara"]
        last=["Ejemplo","Simulación","Prueba"]
        groups={"paciente":[], "cuidador":[], "medico":[]}
        for role,n in (("paciente",15),("cuidador",10),("medico",5)):
            for i in range(n):
                while True:
                    dni=f"00{rng.randrange(100000,999999)}"
                    if not db.execute("SELECT 1 FROM usuarios WHERE dni=?",(dni,)).fetchone():
                        break
                name=first[i%len(first)]
                surname=f"{last[i%len(last)]} Demo {role} {i+1:02d}"
                salt=secrets.token_bytes(16)
                password=secrets.token_urlsafe(24)
                digest=hashlib.pbkdf2_hmac("sha256",password.encode(),salt,200000).hex()
                linked=groups["paciente"][i][0] if role=="cuidador" else None
                email=f"{dni}@medicuida.example"
                db.execute("""INSERT INTO usuarios(nombres,apellidos,dni,correo,salt,hash,rol,dni_paciente,ruc,puesto,telefono)
                    VALUES(?,?,?,?,?,?,?,?,?,?,?)""",
                    (name,surname,dni,email,salt.hex(),digest,role,linked,None,
                     "Médico de demostración" if role=="medico" else None,""))
                groups[role].append((dni,name+" "+surname))
        # Actividad simulada separada de visitas reales; no genera accesos ficticios de login.
        db.execute("""CREATE TABLE IF NOT EXISTS visitas_demo (
            id INTEGER PRIMARY KEY AUTOINCREMENT,dni TEXT NOT NULL,
            rol TEXT NOT NULL,vista TEXT NOT NULL,visitado_en TEXT NOT NULL)""")
        today=date.today()
        for role,people in groups.items():
            views=["inicio","consulta","tratamientos","historial","ayuda","blog","perfil"]
            if role=="medico":
                views += ["dashboard","inventario"]
            for dni,_ in people:
                for _ in range(rng.randint(5,18)):
                    day=today-timedelta(days=rng.randint(0,29))
                    db.execute("INSERT INTO visitas_demo(dni,rol,vista,visitado_en) VALUES(?,?,?,?)",
                               (dni,role,rng.choice(views),day.isoformat()))
        for i,(dni,_) in enumerate(groups["paciente"]+groups["cuidador"]):
            doctor,doctor_name=groups["medico"][i%5]
            for j in range(rng.randint(1,3)):
                day=today-timedelta(days=rng.randint(0,20))
                info=dict(titular_dni=dni,autor_dni=doctor,medico_dni=doctor,
                    nombre="Medicamento ficticio "+chr(65+rng.randrange(5)),
                    forma="Simulación",dosis="No aplica: ejemplo académico",
                    inicio=day.isoformat(),fin=(day+timedelta(days=2)).isoformat(),
                    frecuencia=1,hora="09:00",medico_nombre=doctor_name,
                    medico_telefono="",motivo="Prueba de funcionalidad",
                    indicaciones="Sin indicación clínica; dato simulado")
                cursor=db.execute("""INSERT INTO tratamientos(titular_dni,autor_dni,medico_dni,
                    nombre,forma,dosis,inicio,fin,frecuencia,hora,medico_nombre,medico_telefono,motivo,indicaciones)
                    VALUES(:titular_dni,:autor_dni,:medico_dni,:nombre,:forma,:dosis,:inicio,:fin,
                    :frecuencia,:hora,:medico_nombre,:medico_telefono,:motivo,:indicaciones)""",info)
                db.executemany("INSERT INTO tomas(tratamiento_id,fecha) VALUES(?,?)",
                               [(cursor.lastrowid,t) for t in seguimiento.schedule(info)])
                chat.link(db,doctor,dni)
        db.execute("INSERT INTO configuracion(clave,valor) VALUES('demo30_v1','1')")
    return 30

def create_tables(connect):
    with connect() as db:
        db.execute("""CREATE TABLE IF NOT EXISTS visitas_demo (
        id INTEGER PRIMARY KEY AUTOINCREMENT,dni TEXT NOT NULL,
        rol TEXT NOT NULL,vista TEXT NOT NULL,visitado_en TEXT NOT NULL)""")

def summary(db):
    return {"usuarios":db.execute("SELECT COUNT(*) FROM usuarios WHERE correo LIKE '%@medicuida.example' AND apellidos LIKE '% Demo %'").fetchone()[0],
            "visitas":[dict(r) for r in db.execute("""SELECT vista,COUNT(*) AS visitas,
                        COUNT(DISTINCT dni) AS usuarios FROM visitas_demo GROUP BY vista ORDER BY visitas DESC""")]}


def access_password(key, dni):
    # Distinta por cuenta, no se guarda en texto plano ni se registra.
    return "Dm-" + hmac.new(key.encode(), ("MediCuida/demo-access/v1/" + dni).encode(), hashlib.sha256).hexdigest()[:24]

def access_fingerprint(key):
    return hashlib.sha256(("MediCuida/demo-key/v1/" + key).encode()).hexdigest()

def seeded_accounts(db):
    if not db.execute("SELECT 1 FROM configuracion WHERE clave='demo30_v1'").fetchone():
        raise ValueError("No se ha creado el lote de demostración.")
    rows = db.execute("""SELECT u.id,u.nombres,u.apellidos,u.dni,u.rol
        FROM usuarios u WHERE u.correo=u.dni || '@medicuida.example'
        AND EXISTS(SELECT 1 FROM visitas_demo v WHERE v.dni=u.dni AND v.rol=u.rol)
        ORDER BY u.id""").fetchall()
    expected = {("paciente",i) for i in range(1,16)} | {("cuidador",i) for i in range(1,11)} | {("medico",i) for i in range(1,6)}
    found = set()
    for row in rows:
        m = re.fullmatch(r"(Ejemplo|Simulación|Prueba) Demo (paciente|cuidador|medico) (\d{2})", row["apellidos"])
        if not m or m.group(2) != row["rol"]:
            raise ValueError("El lote de demostración no coincide con el original.")
        found.add((row["rol"],int(m.group(3))))
    if len(rows)!=30 or found!=expected:
        raise ValueError("El lote no contiene exactamente las 30 cuentas esperadas.")
    return rows

def configure_access(connect, key):
    if not isinstance(key,str) or len(key)<32:
        raise ValueError("Se requiere una clave privada de exportación de al menos 32 caracteres.")
    marker=access_fingerprint(key)
    with connect() as db:
        rows=seeded_accounts(db)
        old=db.execute("SELECT valor FROM configuracion WHERE clave='demo_access_v1'").fetchone()
        if old and hmac.compare_digest(old["valor"],marker):
            return 0
        for row in rows:
            salt=secrets.token_bytes(16)
            digest=hashlib.pbkdf2_hmac("sha256",access_password(key,row["dni"]).encode(),salt,200000).hex()
            db.execute("UPDATE usuarios SET salt=?,hash=? WHERE id=?",(salt.hex(),digest,row["id"]))
        db.execute("INSERT OR REPLACE INTO configuracion(clave,valor) VALUES('demo_access_v1',?)",(marker,))
    return 30

def access_rows(db, key):
    old=db.execute("SELECT valor FROM configuracion WHERE clave='demo_access_v1'").fetchone()
    if not old or not hmac.compare_digest(old["valor"],access_fingerprint(key)):
        raise ValueError("Los accesos de demostración no están configurados.")
    return [[r["nombres"],r["apellidos"],r["rol"],r["dni"],access_password(key,r["dni"])] for r in seeded_accounts(db)]


def combined_account_rows(db, key):
    """Inventario de todas las cuentas; accesos solo del lote sintético verificado."""
    accesses = {r[3]: r[4] for r in access_rows(db,key)}
    rows = []
    for u in db.execute("SELECT id,nombres,apellidos,dni,rol,puesto FROM usuarios ORDER BY id"):
        dni = u["dni"]
        synthetic = dni in accesses
        rows.append([u["id"],u["nombres"],u["apellidos"],dni if synthetic else "••••"+dni[-4:],
            u["rol"],accesses[dni] if synthetic else "No recuperable",
            "Simulado" if synthetic else "Cuenta existente",
            u["puesto"] or "", "Acceso de prueba" if synthetic else "Consultar al titular"])
    return rows


def seed_permissions(connect):
    """Solo vínculos del lote sintético original, nunca cuentas anteriores."""
    with connect() as db:
        if db.execute("SELECT 1 FROM configuracion WHERE clave='demo_permissions_v1'").fetchone():
            return
        if not db.execute("SELECT 1 FROM configuracion WHERE clave='demo30_v1'").fetchone():
            return
        try:
            ids={r["dni"] for r in seeded_accounts(db)}
        except ValueError:
            return
        for row in db.execute("SELECT medico_dni,titular_dni FROM conversaciones"):
            if row["medico_dni"] in ids and row["titular_dni"] in ids:
                db.execute("INSERT OR IGNORE INTO autorizaciones(titular_dni,autorizado_dni) VALUES(?,?)",(row["titular_dni"],row["medico_dni"]))
        for row in db.execute("SELECT dni,dni_paciente FROM usuarios WHERE rol='cuidador'"):
            if row["dni"] in ids and row["dni_paciente"] in ids:
                db.execute("INSERT OR IGNORE INTO autorizaciones(titular_dni,autorizado_dni) VALUES(?,?)",(row["dni_paciente"],row["dni"]))
        db.execute("INSERT INTO configuracion(clave,valor) VALUES('demo_permissions_v1','1')")
