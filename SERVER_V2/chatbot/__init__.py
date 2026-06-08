from flask import Blueprint

# Create chatbot blueprint
chat_bp = Blueprint(
    "chatbot",
    __name__,
    url_prefix="/api/chat"
)

# Import routes AFTER blueprint creation
from . import chat_routes
