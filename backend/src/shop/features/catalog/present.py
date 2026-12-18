from datetime import UTC, datetime, timedelta
from decimal import ROUND_HALF_UP, Decimal


def price_for(price, overrides, currency, currencies, rates):
    base = price["currency"]
    if currency == base:
        return price, "base"
    if currency in overrides:
        override = overrides[currency]
        return {
            "currency": currency,
            "amount": override["amount"],
            "compareAt": override.get("compareAt"),
        }, "override"
    if not {base, currency, "__synced"} <= rates.keys():
        return price, "base"
    age = datetime.now(UTC) - datetime.fromisoformat(rates["__synced"])
    if age > timedelta(hours=72):
        return price, "base"
    multiplier = (Decimal(rates[currency]) / Decimal(rates[base])).scaleb(
        currencies[currency]["exponent"] - currencies[base]["exponent"]
    )

    def convert(amount):
        if amount is None:
            return None
        return int((amount * multiplier).quantize(Decimal(1), rounding=ROUND_HALF_UP))

    return {
        "currency": currency,
        "amount": convert(price["amount"]),
        "compareAt": convert(price.get("compareAt")),
    }, "converted"


def match_locale(candidates, enabled, default):
    tags = {tag.lower(): tag for tag in enabled}
    for candidate in candidates:
        if not candidate:
            continue
        tag = candidate.lower().replace("_", "-")
        language = tag.split("-")[0]
        if tag in tags:
            return tags[tag]
        if language in tags:
            return tags[language]
        for name in enabled:
            if name.lower().split("-")[0] == language:
                return name
    return default
