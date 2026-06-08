"""
WSGI entry-point for production deployment (Render / gunicorn).

Usage:
    gunicorn --worker-class eventlet -w 1 --bind 0.0.0.0:$PORT wsgi:app

eventlet.monkey_patch() MUST run before any other imports so that
the standard library is green-patched for Socket.IO to work.
"""

import eventlet
eventlet.monkey_patch()

import os  # noqa: E402

# Force eventlet async mode for production Socket.IO
os.environ["SOCKETIO_ASYNC_MODE"] = "eventlet"

from app import create_app          # noqa: E402
from realtime_socket import start_realtime  # noqa: E402

app = create_app()

# Start the real-time battery simulation / Socket.IO threads
start_realtime(app)

# NOTE: The Ollama chatbot is not available on cloud deployments.
# The chatbot endpoint returns a graceful error when Ollama is unreachable,
# so no special handling is needed here.
