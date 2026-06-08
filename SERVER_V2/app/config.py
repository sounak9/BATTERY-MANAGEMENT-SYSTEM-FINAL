import os
from datetime import timedelta
from dotenv import load_dotenv

load_dotenv()


class Config:
    SECRET_KEY = os.getenv("SECRET_KEY", "secret!")
    SQLALCHEMY_DATABASE_URI = os.getenv("DATABASE_URL")
    SQLALCHEMY_TRACK_MODIFICATIONS = False

    SESSION_COOKIE_SAMESITE = os.getenv("SESSION_COOKIE_SAMESITE", "Lax")
    SESSION_COOKIE_SECURE = os.getenv("SESSION_COOKIE_SECURE", "False").lower() == "true"
    SESSION_COOKIE_HTTPONLY = True
    SESSION_COOKIE_PATH = "/"
    PERMANENT_SESSION_LIFETIME = timedelta(minutes=5)
    SESSION_KEY_PREFIX = "bms_auth_"

    CORS_ORIGINS = [
        origin for origin in [
            os.getenv("CORS_ORIGIN1", "http://localhost:5173"),
            os.getenv("CORS_ORIGIN2", "http://localhost:3000"),
            os.getenv("CORS_ORIGIN3", "http://127.0.0.1:5173"),
            os.getenv("CORS_ORIGIN4", "http://127.0.0.1:3000"),
        ] if origin  # filter out None / empty strings
    ]

    JWT_SECRET = os.getenv("JWT_SECRET")
    JWT_EXPIRY_MINUTES = int(os.getenv("JWT_EXPIRY_MINUTES", 60))

    GOOGLE_CLIENT_ID = os.getenv("GOOGLE_CLIENT_ID")
    GOOGLE_CLIENT_SECRET = os.getenv("GOOGLE_CLIENT_SECRET")
    GOOGLE_DISCOVERY_URL = os.getenv(
        "GOOGLE_DISCOVERY_URL",
        "https://accounts.google.com/.well-known/openid-configuration",
    )

    FRONTEND_URL = os.getenv("FRONTEND_URL", "http://localhost:3000/")
    OAUTH_REDIRECT_URI = os.getenv("OAUTH_REDIRECT_URI")
    OAUTH_DEV_FALLBACK = os.getenv("OAUTH_DEV_FALLBACK", "False").lower() == "true"

    FLASK_RUN_HOST = os.getenv("FLASK_RUN_HOST", "0.0.0.0")
    FLASK_RUN_PORT = int(os.getenv("FLASK_RUN_PORT", 8000))
