"""The table of the "shared" cache (settings.CACHES; the login limits, accounts.login_guard), made on migrate so
no server needs a separate `createcachetable`."""

from django.core.management import call_command
from django.db import migrations


def create_cache_table(apps, schema_editor):
    call_command("createcachetable", database=schema_editor.connection.alias, verbosity=0)


class Migration(migrations.Migration):
    dependencies = [("accounts", "0003_alter_clientdocument_file")]

    operations = [migrations.RunPython(create_cache_table, migrations.RunPython.noop)]
