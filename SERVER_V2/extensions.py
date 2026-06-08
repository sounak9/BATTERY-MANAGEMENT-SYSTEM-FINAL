import os

from flask_sqlalchemy import SQLAlchemy
from flask_socketio import SocketIO

db = SQLAlchemy()

# Local dev  → "threading" (default, works with werkzeug)
# Production → "eventlet"  (set by wsgi.py before this import)
_async_mode = os.getenv("SOCKETIO_ASYNC_MODE", "threading")

socketio = SocketIO(
    cors_allowed_origins="*",
    async_mode=_async_mode,
    ping_timeout=10,      # kill stale connections after 10s (default 25s)
    ping_interval=5,      # heartbeat every 5s (default 25s)
)

