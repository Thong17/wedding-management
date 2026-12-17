"""Seal the protected bank QR codes again after DJANGO_SECRET_KEY was replaced (the old seals no longer
match, so every code would show as invalid).

Only a code whose stored file still has the hash taken at upload is resealed: one whose file changed is
listed and left as it is (still refused to guests), unless its id is given with --accept, after checking
the picture by hand.
"""

from django.core.management.base import BaseCommand

from invites import bank_qr
from invites.models import BankQr


class Command(BaseCommand):
    help = "Reseal protected bank QR codes after DJANGO_SECRET_KEY changed (only codes whose file is unchanged)."

    def add_arguments(self, parser):
        parser.add_argument("--accept", type=int, nargs="*", default=[], metavar="ID",
                            help="Also reseal these codes with their file as it is now (checked by hand).")
        parser.add_argument("--dry-run", action="store_true", help="Only report what would be done.")

    def handle(self, *args, accept, dry_run, **options):
        resealed = unchanged = refused = 0
        for qr in BankQr.objects.select_related("invite").order_by("id"):
            if bank_qr.verify(qr) is not None:
                unchanged += 1
                continue
            try:
                with qr.file.open("rb") as f:
                    actual = bank_qr.sha256_of(f.read())
            except (OSError, ValueError):
                self.stderr.write(f"Bank QR {qr.id} (event {qr.invite.event_id}): file missing or unreadable, skipped.")
                refused += 1
                continue
            if actual != qr.sha256 and qr.id not in accept:
                self.stderr.write(
                    f"Bank QR {qr.id} (event {qr.invite.event_id}): its file changed since upload, NOT resealed. "
                    f"Check the picture, then run again with --accept {qr.id} if it is right."
                )
                refused += 1
                continue
            if not dry_run:
                qr.sha256 = actual
                qr.seal = bank_qr.seal_of(qr)
                qr.save(update_fields=["sha256", "seal"])
            resealed += 1
        verb = "Would reseal" if dry_run else "Resealed"
        self.stdout.write(f"{verb} {resealed}; {unchanged} already valid; {refused} left invalid.")
