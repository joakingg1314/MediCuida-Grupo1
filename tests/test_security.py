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
