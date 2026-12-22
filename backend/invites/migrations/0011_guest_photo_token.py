import uuid

from django.db import migrations, models


def give_each_its_own(apps, schema_editor):
    """The field's default is drawn once for the rows already there: give each photo a key of its own."""
    InvitePhoto = apps.get_model("invites", "InvitePhoto")
    for photo in InvitePhoto.objects.only("id"):
        InvitePhoto.objects.filter(id=photo.id).update(token=uuid.uuid4())


class Migration(migrations.Migration):
    dependencies = [("invites", "0010_guest_functions")]

    operations = [
        migrations.AddField(
            model_name="invitephoto",
            name="token",
            field=models.UUIDField(default=uuid.uuid4, editable=False),
        ),
        migrations.RunPython(give_each_its_own, migrations.RunPython.noop),
    ]
