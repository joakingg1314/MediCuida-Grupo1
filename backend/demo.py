"""Datos sintéticos optativos, sin datos de personas reales ni recomendaciones médicas."""
import hashlib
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
