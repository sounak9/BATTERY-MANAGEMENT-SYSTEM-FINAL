from flask import jsonify, request

from auth.jwt_utils import token_required
from models import CompanyProfile


def register_user_routes(app):
    @app.route("/api/auth/me", methods=["GET"])
    @token_required
    def get_me(current_user):
        company = None
        if current_user.company_id:
            company = CompanyProfile.query.get(current_user.company_id)

        return jsonify({
            "u_id": current_user.u_id,
            "username": current_user.username,
            "email": current_user.email,
            "ph_no": current_user.phone,
            "role": current_user.role,
            "security_qn": current_user.security_qn,
            "ip": request.remote_addr,
            "company": {
                "company_name": company.company_name if company else None,
                "email": company.email if company else None,
                "is_active": company.is_active if company else None,
            } if company else None,
        })
