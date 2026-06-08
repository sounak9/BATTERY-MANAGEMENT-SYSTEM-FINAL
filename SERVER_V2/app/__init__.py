from flask import Flask
from flask_cors import CORS

from .config import Config
from extensions import db, socketio
from .oauth import init_oauth
from .route_registry import register_routes


def create_app():
    app = Flask(__name__)
    app.config.from_object(Config)

    db.init_app(app)
    socketio.init_app(app)

    CORS(
        app,
        origins=app.config["CORS_ORIGINS"],
        supports_credentials=True,
        methods=["GET", "POST", "PUT", "DELETE", "OPTIONS"],
        allow_headers=["Content-Type", "Authorization"],
        expose_headers=["Set-Cookie"],
    )

    google = init_oauth(app)
    app.google_oauth = google

    register_routes(app)

    return app
