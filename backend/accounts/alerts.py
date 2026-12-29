"""Security alerts: always written to the "security" log, and sent to a Telegram chat when
TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID are set. Sending never blocks or breaks the request."""

import json
import logging
import threading
import urllib.request

from django.conf import settings
from django.core.cache import cache

logger = logging.getLogger("security")

# The same alert (same key) is sent at most once per this many seconds, so a page reloaded by many guests
# doesn't flood the chat. Per process: each Gunicorn worker keeps its own count.
ALERT_EVERY = 3600


def security_alert(key: str, message: str):
    logger.error(message)
    token, chat = getattr(settings, "TELEGRAM_BOT_TOKEN", ""), getattr(settings, "TELEGRAM_CHAT_ID", "")
    if not (token and chat):
        return
    if not cache.add(f"security-alert:{key}", 1, ALERT_EVERY):
        return  # already sent recently
    threading.Thread(target=_send_telegram, args=(token, chat, message), daemon=True).start()


def _send_telegram(token: str, chat: str, message: str):
    body = json.dumps({"chat_id": chat, "text": f"⚠️ {message}", "disable_web_page_preview": True}).encode()
    request = urllib.request.Request(
        f"https://api.telegram.org/bot{token}/sendMessage", data=body, headers={"Content-Type": "application/json"},
    )
    try:
        with urllib.request.urlopen(request, timeout=5):
            pass
    except Exception:  # noqa: BLE001  (the log line above already holds the alert)
        logger.warning("Could not send the security alert to Telegram.", exc_info=True)
