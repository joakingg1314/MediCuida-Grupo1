import sqlite3
import tempfile
import unittest
from pathlib import Path
import sys
from unittest.mock import patch
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"backend"))
import server, demo, chat, seguimiento, excel_export

class DemoTest(unittest.TestCase):
    def test_seed_once_and_preserve_existing(self):
        with tempfile.TemporaryDirectory() as folder, patch.object(server,"DB",Path(folder)/"test.sqlite3"):
            server.init_db()
            seguimiento.create_tables(server.connect)
            chat.create_tables(server.connect)
            demo.create_tables(server.connect)
            with server.connect() as db:
                db.execute("INSERT INTO usuarios(nombres,apellidos,dni,correo,salt,hash,rol) VALUES('Previo','Demo','99999999','previo@example.test','00','00','paciente')")
            self.assertEqual(demo.seed(server.connect),30)
            self.assertEqual(demo.seed(server.connect),0)
            with server.connect() as db:
                self.assertEqual(db.execute("SELECT COUNT(*) FROM usuarios").fetchone()[0],31)
                self.assertEqual(db.execute("SELECT COUNT(*) FROM usuarios WHERE dni='99999999'").fetchone()[0],1)
                self.assertEqual(dict(db.execute("SELECT rol,COUNT(*) FROM usuarios WHERE correo LIKE '%@medicuida.example' GROUP BY rol").fetchall()),{"paciente":15,"cuidador":10,"medico":5})
                self.assertEqual(db.execute("SELECT COUNT(*) FROM visitas_pestanas").fetchone()[0],0)
                self.assertEqual(db.execute("SELECT COUNT(*) FROM conversaciones").fetchone()[0],25)
                self.assertGreater(db.execute("SELECT COUNT(*) FROM visitas_demo").fetchone()[0],100)
                self.assertEqual(len(excel_export.collect_report_data(db)["users"]),31)
                self.assertTrue(excel_export.build_workbook(excel_export.collect_report_data(db)).startswith(b"PK"))
