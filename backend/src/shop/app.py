import atexit
import os
from threading import Lock

from flask import Flask
from glide_sync import GlideError
from werkzeug.exceptions import ServiceUnavailable

from .clients.valkey import connect
from .features.catalog.api import bp, error


def create_app(settings=None):
    app = Flask(__name__)
    app.config.from_mapping(
        VALKEY_STATE_URL=os.getenv("VALKEY_STATE_URL")
        or os.getenv("VALKEY_URL", "valkey://127.0.0.1:6379"),
        DEFAULT_CURRENCY=os.getenv("DEFAULT_CURRENCY", "USD"),
        DEFAULT_LOCALE=os.getenv("DEFAULT_LOCALE", "en"),
        ENABLED_LOCALES=tuple(
            tag.strip() for tag in os.getenv("ENABLED_LOCALES", "en,es").split(",")
        ),
    )
    app.config.update(settings or {})
    client = app.config.get("CATALOG_STATE")
    lock = Lock()

    def state():
        nonlocal client
        with lock:
            if client is None:
                client = connect(app.config["VALKEY_STATE_URL"])
                atexit.register(client.close)
        return client

    app.extensions["catalog_state"] = state
    app.register_blueprint(bp)

    @app.errorhandler(GlideError)
    @app.errorhandler(ServiceUnavailable)
    def unavailable(_exc):
        return error(
            "dependency_unavailable", "The catalog is temporarily unavailable.", 503
        )

    return app
