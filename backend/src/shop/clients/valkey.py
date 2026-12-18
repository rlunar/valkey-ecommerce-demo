from urllib.parse import unquote, urlsplit

from glide_sync import (
    GlideClient,
    GlideClientConfiguration,
    NodeAddress,
    ServerCredentials,
)


def connect(url: str) -> GlideClient:
    endpoint = urlsplit(url)
    if (
        endpoint.scheme not in {"valkey", "valkeys", "redis", "rediss"}
        or not endpoint.hostname
    ):
        raise ValueError("VALKEY_STATE_URL must be a Valkey connection URL")
    credentials = None
    if endpoint.password is not None:
        credentials = ServerCredentials(
            unquote(endpoint.password), unquote(endpoint.username or "default")
        )
    return GlideClient.create(
        GlideClientConfiguration(
            addresses=[NodeAddress(endpoint.hostname, endpoint.port or 6379)],
            use_tls=endpoint.scheme in {"valkeys", "rediss"},
            credentials=credentials,
            database_id=int(endpoint.path.strip("/") or "0"),
            request_timeout=250,
            client_name="storefront-catalog",
        )
    )
