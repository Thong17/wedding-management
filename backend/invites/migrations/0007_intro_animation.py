"""A library animation used to be an opening style ("sequence", its id in animation.sequence) played instead
of the cover; it is now the intro animation (animation.intro), before the cover, and such designs have no
cover. Stored designs are rewritten so the library's "in use" check (which looks at animation.intro) sees
them. The same as config._intro_from_sequence, which also upgrades anything read later."""

from django.db import migrations


def intro_from_sequence(config):
    if not isinstance(config, dict):
        return config, False
    animation = config.get("animation")
    if not isinstance(animation, dict) or ("sequence" not in animation and animation.get("style") != "sequence"):
        return config, False
    animation = dict(animation)
    old = animation.pop("sequence", None)
    if animation.get("style") == "sequence":
        animation["style"] = "gatefold"
        # Its id (an older page may also send an empty intro); with the opening off it never played.
        given = old if old is not None else animation.get("intro")
        animation["intro"] = given if animation.get("enabled", True) else None
        animation["enabled"] = False
    return {**config, "animation": animation}, True


def forwards(apps, schema_editor):
    EInvite = apps.get_model("invites", "EInvite")
    for invite in EInvite.objects.all():
        draft, a = intro_from_sequence(invite.draft)
        published, b = intro_from_sequence(invite.published)
        if a or b:
            invite.draft, invite.published = draft, published
            invite.save(update_fields=["draft", "published"])


class Migration(migrations.Migration):

    dependencies = [
        ("invites", "0006_openingstyle"),
    ]

    operations = [
        migrations.RunPython(forwards, migrations.RunPython.noop),
    ]
