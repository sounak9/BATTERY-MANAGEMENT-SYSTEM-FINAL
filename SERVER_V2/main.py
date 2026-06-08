import subprocess
import time

import requests

from app import create_app
from extensions import socketio
from realtime_socket import start_realtime

OLLAMA_URL = "http://localhost:11434"


def ensure_ollama():
    """Start Ollama if it isn't already running."""
    try:
        requests.get(OLLAMA_URL, timeout=2)
        print("[Ollama] Already running.")
        return
    except requests.ConnectionError:
        pass

    print("[Ollama] Not running — starting automatically …")
    try:
        subprocess.Popen(
            ["ollama", "serve"],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
        )
        # Wait up to 10 seconds for Ollama to be ready
        for _ in range(10):
            time.sleep(1)
            try:
                requests.get(OLLAMA_URL, timeout=2)
                print("[Ollama] Started successfully.")
                return
            except requests.ConnectionError:
                pass
        print("[Ollama] WARNING: Started but not responding yet. Chatbot may be slow on first request.")
    except FileNotFoundError:
        print("[Ollama] WARNING: 'ollama' command not found. Install Ollama to enable the AI chatbot.")


app = create_app()

if __name__ == "__main__":
    ensure_ollama()
    start_realtime(app)

    socketio.run(
        app,
        host=app.config.get("FLASK_RUN_HOST", "0.0.0.0"),
        port=int(app.config.get("FLASK_RUN_PORT", 8000)),
        debug=False,
        allow_unsafe_werkzeug=True,
    )
