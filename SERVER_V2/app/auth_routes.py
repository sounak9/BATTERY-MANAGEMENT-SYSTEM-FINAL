from datetime import datetime, timedelta
from urllib.parse import quote_plus

import jwt
from flask import current_app, jsonify, redirect, request, session
from werkzeug.security import check_password_hash, generate_password_hash
from authlib.integrations.base_client.errors import MismatchingStateError

from extensions import db
from models import CompanyProfile, TblUser


def create_jwt(user):
    payload = {
        "u_id": user.u_id,
        "username": user.username,
        "email": user.email,
        "exp": datetime.utcnow() + timedelta(minutes=current_app.config["JWT_EXPIRY_MINUTES"]),
    }
    return jwt.encode(payload, current_app.config["JWT_SECRET"], algorithm="HS256")


def register_auth_routes(app):
    @app.route("/api/auth/login", methods=["POST"])
    def login():
        data = request.get_json()
        user = TblUser.query.filter_by(email=data.get("email")).first()

        if user and check_password_hash(user.password, data.get("password")):
            token = create_jwt(user)
            user.last_login = datetime.utcnow()
            db.session.commit()

            company_info = None
            if user.company:
                company_info = {
                    "company_id": user.company.company_id,
                    "company_name": user.company.company_name,
                    "email": user.company.email,
                    "is_active": user.company.is_active,
                    "created_at": user.company.created_at.isoformat() if user.company.created_at else None,
                }

            return jsonify({
                "message": "Login successful",
                "token": token,
                "u_id": user.u_id,
                "username": user.username,
                "email": user.email,
                "company": company_info,
            }), 200

        return jsonify({"error": "Invalid credentials"}), 401

    @app.route("/api/auth/register", methods=["POST"])
    def register():
        data = request.get_json()
        if not data:
            return jsonify({"error": "No input data provided"}), 400

        required_fields = ("username", "email", "password")
        if not all(field in data for field in required_fields):
            return jsonify({"error": "Missing required fields"}), 400

        if TblUser.query.filter(
            (TblUser.username == data["username"]) | (TblUser.email == data["email"])
        ).first():
            return jsonify({"error": "User already exists"}), 409

        company_id = data.get("company_id")
        company = None
        if company_id:
            company = CompanyProfile.query.get(company_id)
            if not company:
                return jsonify({"error": f"Company with ID {company_id} does not exist"}), 400
        else:
            company = CompanyProfile(company_name="Default Company", email="default@company.com")
            db.session.add(company)
            db.session.flush()
            company_id = company.company_id

        hashed_pw = generate_password_hash(data["password"])
        user = TblUser(
            username=data["username"],
            email=data["email"],
            password=hashed_pw,
            company_id=company_id,
            phone=data.get("ph_no"),
            security_qn=data.get("security_qn"),
            security_ans=data.get("security_ans"),
            role=data.get("role", "user"),
        )

        try:
            db.session.add(user)
            db.session.commit()
            token = create_jwt(user)
            company_info = {
                "company_id": company.company_id,
                "company_name": company.company_name,
                "email": company.email,
                "is_active": company.is_active,
                "created_at": company.created_at.isoformat() if company.created_at else None,
            }
        except Exception as e:
            db.session.rollback()
            return jsonify({"error": "Database error", "details": str(e)}), 500

        return jsonify({
            "message": "User registered successfully",
            "token": token,
            "u_id": user.u_id,
            "username": user.username,
            "email": user.email,
            "company": company_info,
        }), 201

    @app.route("/api/auth/google")
    def google_login():
        redirect_uri = current_app.config.get("OAUTH_REDIRECT_URI")
        if not redirect_uri:
            current_app.logger.error("OAUTH_REDIRECT_URI not configured!")
            return jsonify({"error": "OAuth configuration error"}), 500

        google = current_app.google_oauth

        current_app.logger.info("Starting Google OAuth, redirect_uri=%s", redirect_uri)

        session.clear()

        current_app.logger.info("Request headers: %s", dict(request.headers))
        current_app.logger.info("Initial session: %s", dict(session))
        current_app.logger.info("Request cookies: %s", dict(request.cookies))

        try:
            session["oauth_initiated"] = True
            session["oauth_start_time"] = datetime.utcnow().isoformat()
            session.modified = True
            current_app.logger.info(
                "Session initialized - oauth_initiated=True, time=%s",
                session["oauth_start_time"],
            )
        except Exception as e:
            current_app.logger.error("Failed to modify session: %s", str(e))

        try:
            resp = google.authorize_redirect(redirect_uri)

            current_app.logger.info("OAuth redirect response:")
            current_app.logger.info("Status: %s", resp.status_code)
            current_app.logger.info("Headers: %s", dict(resp.headers))
            current_app.logger.info("Updated session after redirect: %s", dict(session))

            resp.headers["Access-Control-Allow-Credentials"] = "true"

            origins = current_app.config.get("CORS_ORIGINS", [])
            if request.headers.get("Origin") in origins:
                resp.headers["Access-Control-Allow-Origin"] = request.headers["Origin"]

            return resp

        except Exception as e:
            current_app.logger.error("Failed to create OAuth redirect: %s", str(e))
            raise

    @app.route("/api/auth/google/callback")
    def google_callback():
        frontend = current_app.config.get("FRONTEND_URL", "http://localhost:3000/")
        google = current_app.google_oauth

        current_app.logger.info("OAuth callback received:")
        current_app.logger.info("URL: %s", request.url)
        current_app.logger.info("Args: %s", request.args.to_dict())
        current_app.logger.info("Headers: %s", dict(request.headers))
        current_app.logger.info("Cookies: %s", dict(request.cookies))

        callback_state = request.args.get("state")
        callback_code = request.args.get("code")

        if not callback_state or not callback_code:
            current_app.logger.error("Missing state or code in callback")
            return redirect(f"{frontend}/qauth?error=invalid_callback")

        try:
            token = google.authorize_access_token()
            current_app.logger.info("Successfully obtained token through normal flow")
        except MismatchingStateError:
            current_app.logger.warning("Initial state mismatch, attempting recovery...")

            try:
                session.clear()
                session["oauth_state"] = callback_state
                session.modified = True
                token = google.authorize_access_token()
                current_app.logger.info("Successfully recovered from state mismatch")
            except Exception as e:
                current_app.logger.error("Recovery failed: %s", str(e))

                if current_app.config.get("OAUTH_DEV_FALLBACK", False):
                    try:
                        session.clear()
                        session["oauth_state"] = callback_state
                        session.modified = True
                        token = google.authorize_access_token()
                        current_app.logger.info("Dev fallback succeeded")
                    except Exception as inner_e:
                        current_app.logger.error("Dev fallback failed: %s", str(inner_e))
                        return redirect(f"{frontend}/qauth?error=auth_failed&message={str(inner_e)}")
                else:
                    return redirect(f"{frontend}/qauth?error=auth_failed&message={str(e)}")

        if not token:
            return jsonify({"error": "Failed to get access token"}), 400

        try:
            userinfo = token.get("userinfo")
            if not userinfo:
                userinfo = google.parse_id_token(token, nonce=session.get("nonce"))
            if not userinfo:
                return jsonify({"error": "Failed to get user info"}), 400
        except Exception as e:
            current_app.logger.error("Failed to parse user info: %s", str(e))
            return jsonify({"error": "Failed to parse user info"}), 400

        email = str(userinfo.get("email", ""))
        if not email:
            return jsonify({"error": "No email in user info"}), 400

        name = str(userinfo.get("name", ""))
        username = name if name else email.split("@")[0]

        user = TblUser.query.filter_by(email=email).first()

        frontend = current_app.config.get("FRONTEND_URL", "http://localhost:3000/").rstrip("/")

        if user:
            access_token = create_jwt(user)
            redirect_url = f"{frontend}/oauth-callback?token={quote_plus(access_token)}"
            current_app.logger.info("Redirecting existing user to: %s", redirect_url)
            return redirect(redirect_url)

        redirect_url = f"{frontend}/register?email={quote_plus(email)}&name={quote_plus(username)}"
        current_app.logger.info("Redirecting new user to: %s", redirect_url)
        return redirect(redirect_url)

    @app.route("/api/auth/check-email", methods=["GET"])
    def check_email():
        email = request.args.get("email")
        if not email:
            return jsonify({"error": "Email required"}), 400

        user = TblUser.query.filter_by(email=email).first()
        if user:
            return jsonify({
                "exists": True,
                "user": {
                    "u_id": user.u_id,
                    "username": user.username,
                    "email": user.email,
                },
            }), 200

        return jsonify({"exists": False}), 200

    @app.route("/api/auth/forgot-password", methods=["POST"])
    def forgot_password():
        data = request.get_json()
        email = data.get("email")
        if not email:
            return jsonify({"error": "Email is required"}), 400

        user = TblUser.query.filter_by(email=email).first()
        if not user:
            return jsonify({"error": "User not found"}), 404

        return jsonify({"security_qn": user.security_qn}), 200

    @app.route("/api/auth/reset-password", methods=["POST"])
    def reset_password():
        data = request.get_json()
        email = data.get("email")
        answer = data.get("security_ans")
        new_password = data.get("new_password")

        if not all([email, answer, new_password]):
            return jsonify({"error": "All fields are required"}), 400

        user = TblUser.query.filter_by(email=email).first()
        if not user:
            return jsonify({"error": "User not found"}), 404

        if user.security_ans.strip().lower() != answer.strip().lower():
            return jsonify({"error": "Incorrect security answer"}), 400

        user.password = generate_password_hash(new_password)
        db.session.commit()
        return jsonify({"message": "Password reset successful"}), 200
