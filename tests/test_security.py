import unittest
from pathlib import Path
import sys
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"backend"))
import server

class LoginTest(unittest.TestCase):
    def setUp(self): server.LOGIN_ATTEMPTS.clear()
    def test_limite_y_expiracion(self):
        for i in range(server.LOGIN_LIMIT):
            self.assertTrue(server.reserve_login("00000001",now=10))
        self.assertFalse(server.reserve_login("00000001",now=11))
        self.assertTrue(server.reserve_login("00000002",now=11))
        self.assertTrue(server.reserve_login("00000001",now=310))
        server.clear_login("00000001")
        self.assertTrue(server.reserve_login("00000001",now=311))


    def test_stock_movements_no_fake_history(self):
        import tempfile
        from unittest.mock import patch
        with tempfile.TemporaryDirectory() as folder, patch.object(server,"DB",Path(folder)/"test.sqlite3"):
            server.init_db()
            with server.connect() as db:
                self.assertEqual(db.execute("SELECT COUNT(*) FROM movimientos_stock").fetchone()[0],0)
                cur=db.execute("INSERT INTO medicamentos(nombre,categoria,establecimiento,stock) VALUES('Ejemplo','Demo','Demo',15)")
                db.execute("UPDATE medicamentos SET stock=6 WHERE codigo=?",(cur.lastrowid,))
                db.execute("DELETE FROM medicamentos WHERE codigo=?",(cur.lastrowid,))
            with server.connect() as db:
                rows=[tuple(r) for r in db.execute("SELECT accion,antes,despues FROM movimientos_stock ORDER BY id")]
                self.assertEqual(rows,[("Alta",None,15),("Edición",15,6),("Baja",6,None)])
            server.init_db()
            with server.connect() as db:
                self.assertEqual(db.execute("SELECT COUNT(*) FROM movimientos_stock").fetchone()[0],3)
