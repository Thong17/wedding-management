from django.contrib import admin

from .models import Event, EventAssignment, Guest, Role


class AssignmentInline(admin.TabularInline):
    model = EventAssignment
    extra = 0
    raw_id_fields = ["user", "assigned_by"]


@admin.register(Event)
class EventAdmin(admin.ModelAdmin):
    list_display = ["name", "date", "client", "venue", "currency", "is_deleted", "deleted_at", "deleted_by"]
    list_filter = ["is_deleted", "client"]
    search_fields = ["name", "venue"]
    inlines = [AssignmentInline]
    actions = ["restore"]

    def get_queryset(self, request):
        # Every event, deleted ones included (Event.objects leaves them out), so they can be restored.
        return Event.all_objects.select_related("client", "deleted_by")

    @admin.action(description="Restore selected events")
    def restore(self, request, queryset):
        count = queryset.filter(is_deleted=True).update(is_deleted=False, deleted_at=None, deleted_by=None)
        self.message_user(request, f"Restored {count} event(s).")


@admin.register(Role)
class RoleAdmin(admin.ModelAdmin):
    list_display = ["name", "client", "updated_by", "updated_at"]
    list_filter = ["client"]


@admin.register(Guest)
class GuestAdmin(admin.ModelAdmin):
    list_display = ["full_name", "event", "side", "group", "phone", "is_deleted"]
    list_filter = ["event", "side", "is_deleted"]
    search_fields = ["full_name", "nickname", "phone"]
    readonly_fields = ["qr_token"]
