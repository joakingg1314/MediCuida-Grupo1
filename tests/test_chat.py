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

    def test_no_vinculo_medico_a_medico(self):
        chat.link(self.db,"00000001","00000004")
        self.assertEqual(len(chat.members(self.db,"00000001","medico")),0)

if __name__=="__main__":
    unittest.main()
