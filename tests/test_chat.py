import sqlite3
import unittest
from pathlib import Path
import sys
from contextlib import contextmanager

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"backend"))
import chat
import seguimiento

class TestChat(unittest.TestCase):
    def setUp(self):
        self.db=sqlite3.connect(":memory:")
        self.db.row_factory=sqlite3.Row
        self.db.execute("CREATE TABLE usuarios(dni TEXT PRIMARY KEY,rol TEXT,nombres TEXT,apellidos TEXT)")
        self.db.executemany("INSERT INTO usuarios VALUES(?,?,?,?)",[
            ("00000001","medico","Médico","Demo"),("00000002","paciente","Paciente","Demo"),
            ("00000003","cuidador","Cuidador","Demo"),("00000004","medico","Otro","Demo")])
        @contextmanager
        def connect():
            with self.db:
                yield self.db
        self.connect=connect
        seguimiento.create_tables(connect)
        chat.create_tables(connect)

    def tearDown(self):
        self.db.close()

    def test_vinculos_unicos_y_privados(self):
        chat.link(self.db,"00000001","00000002")
        chat.link(self.db,"00000001","00000002")
        chat.link(self.db,"00000001","00000003")
        self.assertEqual(len(chat.members(self.db,"00000001","medico")),2)
        self.assertEqual(len(chat.members(self.db,"00000002","paciente")),1)
        self.assertEqual(len(chat.members(self.db,"00000003","cuidador")),1)
        self.assertEqual(len(chat.members(self.db,"00000004","medico")),0)
        self.assertEqual(len(chat.members(self.db,"00000002","medico")),0)

    def test_mensajes_y_busqueda(self):
        chat.link(self.db,"00000001","00000002")
        cid=chat.members(self.db,"00000001","medico")[0]["id"]
        class Handler:
            def __init__(self,dni,payload=None):
                self.dni=dni
                self.payload=payload or {}
            def current_session(self):
                return {"usuario":{"dni":self.dni}} if self.dni else None
            def read_data(self):
                return self.payload
            def json_out(self,status,data):
                self.status,self.data=status,data
        def request(dni,method,path,payload=None):
            handler=Handler(dni,payload)
            self.assertTrue(chat.dispatch(handler,method,path,self.connect))
            return handler
        path=f"/api/chat/{cid}"
        self.assertEqual(request("00000001","POST",path,{"texto":"Mensaje de prueba"}).status,201)
        self.assertEqual(request("00000002","GET",path).data["mensajes"][0]["texto"],"Mensaje de prueba")
        self.assertEqual(request("00000002","POST",path,{"texto":"Respuesta de prueba"}).status,201)
        self.assertEqual(len(request("00000001","GET",path).data["mensajes"]),2)
        self.assertEqual(request("00000003","GET",path).status,404)
        self.assertEqual(request("00000004","POST",path,{"texto":"No autorizado"}).status,404)
        self.assertEqual(request(None,"GET",path).status,401)
        self.assertEqual(len(request("00000002","POST","/api/chat/buscar",{"q":"00000001"}).data["conversaciones"]),1)
        self.assertEqual(len(request("00000002","POST","/api/chat/buscar",{"q":"0000"}).data["conversaciones"]),0)
        self.assertEqual(request("00000002","POST",path,{"texto":""}).status,400)

    def test_no_vinculo_medico_a_medico(self):
        chat.link(self.db,"00000001","00000004")
        self.assertEqual(len(chat.members(self.db,"00000001","medico")),0)

if __name__=="__main__":
    unittest.main()
