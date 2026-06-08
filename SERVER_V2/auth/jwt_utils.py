import jwt
from functools import wraps
from flask import request, jsonify
from models import TblUser
import os
from dotenv import load_dotenv
load_dotenv()

JWT_SECRET = os.getenv('JWT_SECRET')


def token_required(f):
    @wraps(f)
    def decorated(*args, **kwargs):

        auth_header = request.headers.get("Authorization")

        # 🔍 Debug
        print("\n=== AUTH DEBUG ===")
        print("Authorization Header:", auth_header)
        print("JWT_SECRET:", JWT_SECRET)

        if not auth_header:
            return jsonify({"message": "Missing token"}), 401

        try:
            # ✅ Extract token safely
            parts = auth_header.split()

            if len(parts) != 2 or parts[0].lower() != "bearer":
                return jsonify({"message": "Invalid auth header format"}), 401

            token = parts[1]

            print("Extracted Token:", token)

            # ✅ Decode token
            data = jwt.decode(token, JWT_SECRET, algorithms=["HS256"])

            print("Decoded Data:", data)

            user_id = data.get("u_id")

            if not user_id:
                return jsonify({"message": "Invalid token payload"}), 401

            current_user = TblUser.query.get(user_id)

            if not current_user:
                return jsonify({"message": "User not found"}), 404

        except jwt.ExpiredSignatureError:
            print("❌ Token expired")
            return jsonify({"message": "Token expired"}), 401

        except jwt.InvalidTokenError as e:
            print("❌ Invalid token error:", str(e))
            return jsonify({"message": "Invalid token"}), 401

        except Exception as e:
            print("❌ Unknown error:", str(e))
            return jsonify({"message": "Token validation failed"}), 401

        return f(current_user, *args, **kwargs)

    return decorated