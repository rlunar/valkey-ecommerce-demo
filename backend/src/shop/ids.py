from uuid import UUID


def is_product_id(value: str) -> bool:
    domain, _, raw = value.partition(":")
    if domain != "product":
        return False
    try:
        uid = UUID(raw)
    except ValueError:
        return False
    return uid.version == 7 and str(uid) == raw
