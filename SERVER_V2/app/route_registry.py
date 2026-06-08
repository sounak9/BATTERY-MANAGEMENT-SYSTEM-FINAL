def register_routes(app):
    from chatbot import chat_bp
    from .auth_routes import register_auth_routes
    from .user_routes import register_user_routes
    from .datalog_routes import register_datalog_routes
    from .fault_log_routes import register_fault_log_routes
    from .analytics_routes import register_analytics_routes

    app.register_blueprint(chat_bp, url_prefix="/api/chat")

    register_auth_routes(app)
    register_user_routes(app)
    register_datalog_routes(app)
    register_fault_log_routes(app)
    register_analytics_routes(app)

    @app.route("/")
    def home():
        return {"message": "Flask Auth Server is running."}
