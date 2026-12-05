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


    def test_scope_preserves_inventory_without_extra_tracking(self):
        import tempfile
        from unittest.mock import patch
        with tempfile.TemporaryDirectory() as folder, patch.object(server,"DB",Path(folder)/"test.sqlite3"):
            server.init_db()
            with server.connect() as db:
                self.assertEqual(db.execute("SELECT COUNT(*) FROM medicamentos").fetchone()[0],150)
                self.assertIsNone(db.execute("SELECT 1 FROM sqlite_master WHERE name='movimientos_stock'").fetchone())
                db.execute("CREATE TABLE movimientos_stock(id INTEGER)")
                db.execute("INSERT INTO movimientos_stock VALUES(1)")
                db.execute("CREATE TRIGGER stock_registro_alta AFTER INSERT ON medicamentos BEGIN INSERT INTO movimientos_stock VALUES(2); END")
            server.init_db()
            with server.connect() as db:
                self.assertEqual(db.execute("SELECT COUNT(*) FROM medicamentos").fetchone()[0],150)
                self.assertEqual(db.execute("SELECT COUNT(*) FROM movimientos_stock").fetchone()[0],1)
                self.assertIsNone(db.execute("SELECT 1 FROM sqlite_master WHERE name='stock_registro_alta'").fetchone())
