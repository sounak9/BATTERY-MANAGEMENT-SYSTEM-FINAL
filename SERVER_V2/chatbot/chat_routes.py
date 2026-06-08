from flask import Response, jsonify, request, stream_with_context

from . import chat_bp
from .context_builder import build_battery_context
from .chat_service import generate_llm_response, generate_llm_response_stream

from auth.jwt_utils import token_required


@chat_bp.route("/", methods=["POST"])
@token_required
def chat(current_user):
    """
    Authenticated chatbot endpoint.
    Set {"stream": true} to receive plain-text chunks as the model generates.
    """

    data = request.get_json(silent=True) or {}
    user_message = data.get("message")

    if not user_message:
        return jsonify({"error": "Message is required"}), 400

    context = build_battery_context(current_user)

    if data.get("stream"):
        return Response(
            stream_with_context(
                generate_llm_response_stream(
                    user_message=user_message,
                    context=context,
                )
            ),
            mimetype="text/plain; charset=utf-8",
            headers={
                "Cache-Control": "no-cache",
                "Connection": "keep-alive",
                "X-Accel-Buffering": "no",
            },
        )

    response_text = generate_llm_response(
        user_message=user_message,
        context=context,
    )

    return jsonify({
        "user": current_user.username,
        "question": user_message,
        "answer": response_text,
    }), 200
