from django.conf import settings
from django.conf.urls.static import static
from django.contrib import admin
from django.urls import include, path
from rest_framework.routers import DefaultRouter
from rest_framework_simplejwt.views import TokenRefreshView

from accounts.api import ClientDocumentViewSet, ClientViewSet, UserViewSet
from accounts.login_guard import guard_admin_login
from accounts.tokens import LoginView, LogoutView
from accounts.views import change_password, health, me
from events.views import EventViewSet, GuestViewSet, RoleViewSet, permission_catalog
from gifts.views import GiftDeskFeedView, GiftDeskListView, GiftSyncView, GiftViewSet
from invites.openings import (
    OpeningDetailView,
    OpeningFinishView,
    OpeningFrameView,
    OpeningLayerFinishView,
    OpeningLayerFrameView,
    OpeningLayerView,
    OpeningListView,
    OpeningScreenFinishView,
    OpeningScreenFrameView,
    OpeningScreenView,
)
from invites.guest_views import (
    InvitePhotoOriginalView, InvitePhotosView, InvitePhotoView, InviteRsvpsView, InviteRsvpView, InviteWishesView,
    InviteWishView, PublicMyPhotosView, PublicMyPhotoView, PublicPhotosView, PublicRsvpView, PublicWishesView,
)
from invites.views import BankQrFileView, BankQrUploadView, InviteAudioView, InviteBankQrLockView, InviteImageView, InviteOrnamentView, InvitePublishView, InviteUnpublishView, InviteView, PublicInviteView

# Django admin's login under the same limits on password guessing as the app's (accounts.login_guard).
admin.site.login = guard_admin_login(admin.site.login)

router = DefaultRouter()
router.register(r"events", EventViewSet, basename="event")
router.register(r"events/(?P<event_pk>\d+)/guests", GuestViewSet, basename="event-guest")
router.register(r"events/(?P<event_pk>\d+)/gifts", GiftViewSet, basename="event-gift")
router.register(r"clients", ClientViewSet, basename="client")
router.register(r"clients/(?P<client_pk>\d+)/documents", ClientDocumentViewSet, basename="client-document")
router.register(r"users", UserViewSet, basename="user")
router.register(r"roles", RoleViewSet, basename="role")

urlpatterns = [
    path("admin/", admin.site.urls),
    path("api/health/", health, name="health"),
    path("api/auth/token/", LoginView.as_view(), name="token_obtain_pair"),
    path("api/auth/token/refresh/", TokenRefreshView.as_view(), name="token_refresh"),
    path("api/auth/logout/", LogoutView.as_view(), name="logout"),
    path("api/auth/me/", me, name="me"),
    path("api/auth/password/", change_password, name="change-password"),
    path("api/permissions/", permission_catalog, name="permission-catalog"),
    path("api/gifts/sync/", GiftSyncView.as_view(), name="gift-sync"),
    path("api/events/<int:event_pk>/desk-feed/", GiftDeskFeedView.as_view(), name="desk-feed"),
    path("api/events/<int:event_pk>/desk-gifts/", GiftDeskListView.as_view(), name="desk-gifts"),
    path("api/events/<int:event_pk>/invite/", InviteView.as_view(), name="invite"),
    path("api/events/<int:event_pk>/invite/publish/", InvitePublishView.as_view(), name="invite-publish"),
    path("api/events/<int:event_pk>/invite/unpublish/", InviteUnpublishView.as_view(), name="invite-unpublish"),
    path("api/events/<int:event_pk>/invite/bank-qr-lock/", InviteBankQrLockView.as_view(), name="invite-bank-qr-lock"),
    path("api/events/<int:event_pk>/invite/bank-qrs/", BankQrUploadView.as_view(), name="invite-bank-qrs"),
    path("api/bank-qrs/<str:token>/", BankQrFileView.as_view(), name="bank-qr-file"),
    path("api/events/<int:event_pk>/invite/images/", InviteImageView.as_view(), name="invite-images"),
    path("api/events/<int:event_pk>/invite/audio/", InviteAudioView.as_view(), name="invite-audio"),
    path("api/events/<int:event_pk>/invite/ornaments/", InviteOrnamentView.as_view(), name="invite-ornaments"),
    path("api/openings/", OpeningListView.as_view(), name="openings"),
    path("api/openings/<int:pk>/", OpeningDetailView.as_view(), name="opening"),
    path("api/openings/<int:pk>/frames/<int:n>/", OpeningFrameView.as_view(), name="opening-frame"),
    path("api/openings/<int:pk>/layers/<str:layer>/", OpeningLayerView.as_view(), name="opening-layer"),
    path("api/openings/<int:pk>/layers/<str:layer>/frames/<str:token>/<int:n>/", OpeningLayerFrameView.as_view(), name="opening-layer-frame"),
    path("api/openings/<int:pk>/layers/<str:layer>/finish/", OpeningLayerFinishView.as_view(), name="opening-layer-finish"),
    path("api/openings/<int:pk>/finish/", OpeningFinishView.as_view(), name="opening-finish"),
    # A tablet or laptop version: its frames, and its own end scene (the same layer views, for that screen).
    path("api/openings/<int:pk>/screens/<str:screen>/", OpeningScreenView.as_view(), name="opening-screen"),
    path("api/openings/<int:pk>/screens/<str:screen>/frames/<str:token>/<int:n>/", OpeningScreenFrameView.as_view(), name="opening-screen-frame"),
    path("api/openings/<int:pk>/screens/<str:screen>/finish/", OpeningScreenFinishView.as_view(), name="opening-screen-finish"),
    path("api/openings/<int:pk>/screens/<str:screen>/layers/<str:layer>/", OpeningLayerView.as_view(), name="opening-screen-layer"),
    path(
        "api/openings/<int:pk>/screens/<str:screen>/layers/<str:layer>/frames/<str:token>/<int:n>/",
        OpeningLayerFrameView.as_view(),
        name="opening-screen-layer-frame",
    ),
    path("api/openings/<int:pk>/screens/<str:screen>/layers/<str:layer>/finish/", OpeningLayerFinishView.as_view(), name="opening-screen-layer-finish"),
    path("api/public/invites/<slug:slug>/", PublicInviteView.as_view(), name="public-invite"),
    # The invitation's functions: what guests send (public), and the organizer's view of it.
    path("api/public/invites/<slug:slug>/rsvp/", PublicRsvpView.as_view(), name="public-invite-rsvp"),
    path("api/public/invites/<slug:slug>/wishes/", PublicWishesView.as_view(), name="public-invite-wishes"),
    path("api/public/invites/<slug:slug>/photos/", PublicPhotosView.as_view(), name="public-invite-photos"),
    path("api/public/invites/<slug:slug>/photos/mine/", PublicMyPhotosView.as_view(), name="public-invite-my-photos"),
    path("api/public/invites/<slug:slug>/photos/<int:pk>/", PublicMyPhotoView.as_view(), name="public-invite-my-photo"),
    path("api/events/<int:event_pk>/invite/rsvps/", InviteRsvpsView.as_view(), name="invite-rsvps"),
    path("api/events/<int:event_pk>/invite/rsvps/<int:pk>/", InviteRsvpView.as_view(), name="invite-rsvp"),
    path("api/events/<int:event_pk>/invite/wishes/", InviteWishesView.as_view(), name="invite-wishes"),
    path("api/events/<int:event_pk>/invite/wishes/<int:pk>/", InviteWishView.as_view(), name="invite-wish"),
    path("api/events/<int:event_pk>/invite/photos/", InvitePhotosView.as_view(), name="invite-photos"),
    path("api/events/<int:event_pk>/invite/photos/<int:pk>/", InvitePhotoView.as_view(), name="invite-photo"),
    path("api/events/<int:event_pk>/invite/photos/<int:pk>/original/", InvitePhotoOriginalView.as_view(), name="invite-photo-original"),
    path("api/", include(router.urls)),
]

# Public uploads (profile pictures) only. Client documents live in PRIVATE_MEDIA_ROOT and are never served here.
if settings.DEBUG:
    urlpatterns += static(settings.MEDIA_URL, document_root=settings.MEDIA_ROOT)
