from authlib.integrations.flask_client import OAuth

oauth = OAuth()


def init_oauth(app):
    oauth.init_app(app)

    client_id = app.config.get("GOOGLE_CLIENT_ID")
    client_secret = app.config.get("GOOGLE_CLIENT_SECRET")
    discovery_url = app.config.get("GOOGLE_DISCOVERY_URL")

    if not client_id or not client_secret:
        raise RuntimeError("Google OAuth credentials not configured. Check your .env file.")

    google = oauth.register(
        name="google",
        client_id=client_id,
        client_secret=client_secret,
        server_metadata_url=discovery_url,
        client_kwargs={
            "scope": "openid email profile",
            "prompt": "select_account",
        },
        authorize_params={
            "access_type": "offline",
        },
    )

    return google
