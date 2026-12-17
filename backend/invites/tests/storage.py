import shutil
import tempfile
from unittest import mock

from django.core.files.storage import FileSystemStorage

from invites.models import BankQr


class TempBankQrStorage:
    """Keeps protected bank QR files of a test class in a temporary folder. (The field's storage is chosen
    once, when the model loads, so overriding STORAGES in a test wouldn't reach it.)"""

    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.private_root = tempfile.mkdtemp()
        cls._storage_patch = mock.patch.object(BankQr._meta.get_field("file"), "storage", FileSystemStorage(location=cls.private_root))
        cls._storage_patch.start()

    @classmethod
    def tearDownClass(cls):
        cls._storage_patch.stop()
        shutil.rmtree(cls.private_root, ignore_errors=True)
        super().tearDownClass()
