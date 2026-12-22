import invites.models
from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("invites", "0011_guest_photo_token")]

    operations = [
        migrations.AddField(
            model_name="invitephoto",
            name="thumb",
            field=models.FileField(blank=True, upload_to=invites.models.guest_photo_path),
        ),
        migrations.AddField(
            model_name="invitephoto",
            name="blur",
            field=models.TextField(blank=True),
        ),
    ]
