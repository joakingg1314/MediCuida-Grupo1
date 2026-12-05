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


    def test_private_access_only_for_seeded_accounts(self):
        import hashlib
        import io
        from zipfile import ZipFile
        from xml.etree import ElementTree as ET
        key="test-only-key-"*4
        with tempfile.TemporaryDirectory() as folder, patch.object(server,"DB",Path(folder)/"test.sqlite3"):
            server.init_db()
            seguimiento.create_tables(server.connect)
            chat.create_tables(server.connect)
            demo.create_tables(server.connect)
            with server.connect() as db:
                db.execute("INSERT INTO usuarios(nombres,apellidos,dni,correo,salt,hash,rol) VALUES('Previo','No demo','99999999','previo@example.test','00','00','paciente')")
            self.assertEqual(demo.seed(server.connect),30)
            self.assertEqual(demo.configure_access(server.connect,key),30)
            self.assertEqual(demo.configure_access(server.connect,key),0)
            with server.connect() as db:
                rows=demo.access_rows(db,key)
                self.assertEqual(len(rows),30)
                self.assertEqual(len({r[4] for r in rows}),30)
                self.assertNotIn("99999999",[r[3] for r in rows])
                self.assertEqual(db.execute("SELECT hash FROM usuarios WHERE dni='99999999'").fetchone()[0],"00")
                with self.assertRaises(ValueError):
                    demo.access_rows(db,"wrong-key")
                for r in rows:
                    u=db.execute("SELECT salt,hash FROM usuarios WHERE dni=?",(r[3],)).fetchone()
                    self.assertEqual(hashlib.pbkdf2_hmac("sha256",r[4].encode(),bytes.fromhex(u["salt"]),200000).hex(),u["hash"])
                with ZipFile(io.BytesIO(excel_export.build_demo_access_workbook(rows))) as z:
                    self.assertIsNone(z.testzip())
                    content=z.read("xl/worksheets/sheet1.xml").decode()
                    ET.fromstring(content)
                    self.assertIn(rows[0][4],content)
                    self.assertNotIn("99999999",content)
                public=excel_export.build_accounts_workbook(excel_export.collect_report_data(db))
                with ZipFile(io.BytesIO(public)) as z:
                    self.assertNotIn(rows[0][4],z.read("xl/worksheets/sheet1.xml").decode())
                combined=demo.combined_account_rows(db,key)
                self.assertEqual(len(combined),31)
                existing=[r for r in combined if r[6]=="Cuenta existente"]
                self.assertEqual(len(existing),1)
                self.assertEqual(existing[0][3],"••••9999")
                self.assertEqual(existing[0][5],"No recuperable")
                self.assertEqual(len([r for r in combined if r[6]=="Simulado"]),30)
                with ZipFile(io.BytesIO(excel_export.build_combined_accounts_workbook(combined))) as z:
                    self.assertIsNone(z.testzip())
                    content=z.read("xl/worksheets/sheet1.xml").decode()
                    ET.fromstring(content)
                    self.assertIn(rows[0][4],content)
                    self.assertIn(rows[0][3],content)
                    self.assertNotIn("99999999",content)
                    self.assertIn("No recuperable",content)

    def test_privacy_report_and_synthetic_permissions(self):
        import io
        from zipfile import ZipFile
        with tempfile.TemporaryDirectory() as folder, patch.object(server,"DB",Path(folder)/"test.sqlite3"):
            server.init_db()
            seguimiento.create_tables(server.connect)
            chat.create_tables(server.connect)
            demo.create_tables(server.connect)
            with server.connect() as db:
                db.execute("INSERT INTO usuarios(nombres,apellidos,dni,correo,salt,hash,rol) VALUES('DatoReservado','NoPublicar','99999999','private@example.test','00','00','paciente')")
            self.assertEqual(demo.seed(server.connect),30)
            demo.seed_permissions(server.connect)
            with server.connect() as db:
                self.assertEqual(db.execute("SELECT COUNT(*) FROM autorizaciones").fetchone()[0],35)
                self.assertEqual(db.execute("SELECT COUNT(*) FROM autorizaciones WHERE titular_dni='99999999'").fetchone()[0],0)
                db.execute("DELETE FROM autorizaciones WHERE id=(SELECT MIN(id) FROM autorizaciones)")
                report=excel_export.privacy_safe_report(db)
                self.assertEqual(report["kpis"]["total_users"],31)
                self.assertEqual(len(report["assignments"]),25)
                with ZipFile(io.BytesIO(excel_export.build_workbook(report))) as z:
                    self.assertNotIn("DatoReservado",z.read("xl/worksheets/sheet2.xml").decode())
            demo.seed_permissions(server.connect)
            with server.connect() as db:
                self.assertEqual(db.execute("SELECT COUNT(*) FROM autorizaciones").fetchone()[0],34)
