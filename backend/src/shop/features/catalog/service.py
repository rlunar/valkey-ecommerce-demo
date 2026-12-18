import base64
import json
import re

from glide_sync import Batch
from werkzeug.exceptions import ServiceUnavailable

from shop.ids import is_product_id

from .present import price_for

DETAIL_FIELDS = (
    "id",
    "sku",
    "name",
    "slug",
    "description",
    "shortDescription",
    "features",
    "categoryId",
    "categoryPath",
    "ancestorIds",
    "vendorId",
    "brand",
    "defaultLocale",
    "price",
    "priceOverrides",
    "images",
    "attributes",
    "filterAttrs",
    "tags",
    "searchTags",
    "ratings",
    "popularity",
    "status",
    "createdAt",
    "createdAtTs",
    "updatedAt",
    "version",
    "returnable",
)
TEXT_FIELDS = ("name", "description", "shortDescription", "features")
SLUG = re.compile(r"[a-z0-9][a-z0-9-]*")


class UnsupportedCurrency(ValueError):
    pass


def id_for_slug(state, slug):
    if not SLUG.fullmatch(slug):
        return None
    members = state.custom_command(
        ["ZRANGEBYLEX", "product_slugs", f"[{slug}|", "+", "LIMIT", "0", "1"]
    )
    if members:
        stored, _, key = members[0].decode().partition("|")
        if stored == slug and is_product_id(key):
            return key
    return None


def slug_page_start(cursor):
    if cursor is None:
        return "-"
    padded = cursor + "=" * (-len(cursor) % 4)
    payload = base64.b64decode(padded, altchars=b"-_", validate=True)
    encoded = base64.urlsafe_b64encode(payload).decode("ascii")
    if cursor in (encoded, encoded.rstrip("=")):
        match json.loads(payload.decode("utf-8")):
            case [str(slug), str(key)] if SLUG.fullmatch(slug) and is_product_id(key):
                return f"({slug}|{key}"
    raise ValueError("Invalid slug cursor")


def slug_page(state, start, limit, *, include_updated_at=False):
    members = state.custom_command(
        ["ZRANGEBYLEX", "product_slugs", start, "+", "LIMIT", "0", str(limit + 1)]
    )
    items = []
    for member in members[:limit]:
        slug, key = member.decode("ascii").split("|")
        items.append({"id": key, "slug": slug})
    if include_updated_at and items:
        dates = state.custom_command(
            ["JSON.MGET", *[row["id"] for row in items], "$.updatedAt"]
        )
        for item, raw in zip(items, dates, strict=True):
            if raw and (matches := json.loads(raw)):
                item["updatedAt"] = matches[0]
    cursor = None
    if len(members) > limit:
        last = items[-1]
        payload = json.dumps([last["slug"], last["id"]], separators=(",", ":"))
        cursor = (
            base64.urlsafe_b64encode(payload.encode("ascii"))
            .decode("ascii")
            .rstrip("=")
        )
    return {"items": items, "nextCursor": cursor}


def breadcrumbs(state, path, locales):
    # Original demo trees omit the trailing slash on stored nodes. Compare full segments in both formats.
    rows = state.custom_command(
        [
            "PHPREFIXES",
            "category_tree",
            path.rstrip("/") + "/",
            "FIELDS",
            "2",
            "id",
            "name",
        ]
    )
    crumbs = []
    for raw_path, (key, name) in reversed(rows):
        ancestor = raw_path.decode().rstrip("/")
        if ancestor == path or path.startswith(ancestor + "/"):
            crumbs.append({"id": key.decode(), "name": name.decode(), "path": ancestor})
    if not crumbs:
        return crumbs
    keys = [c["id"].replace("category:", "category_i18n:", 1) for c in crumbs]
    batch = Batch(is_atomic=False)
    for tag in locales:
        batch.custom_command(["JSON.MGET", *keys, f"$[{json.dumps(tag)}].name"])
    # Apply the bare language first so a more specific translation takes precedence.
    for names in reversed(state.exec(batch, raise_on_error=True)):
        for crumb, raw in zip(crumbs, names, strict=True):
            if raw and (matches := json.loads(raw)):
                crumb["name"] = matches[0]
    return crumbs


def public_product(
    state, key, *, slug, locale, currency, explicit_currency, default_currency
):
    locales = tuple(dict.fromkeys([locale, locale.split("-")[0]]))
    batch = Batch(is_atomic=False)
    batch.custom_command(["JSON.GET", key, *["$." + field for field in DETAIL_FIELDS]])
    batch.get("stock:" + key).get("ref:currencies").hgetall("fx:rates")
    for tag in locales:
        batch.custom_command(
            [
                "JSON.GET",
                key.replace("product:", "product_i18n:", 1),
                f"$[{json.dumps(tag)}]",
            ]
        )
    raw, stock, reference, fx, *translations = state.exec(batch, raise_on_error=True)
    if not raw:
        return None
    product = {
        field[2:]: values[0] for field, values in json.loads(raw).items() if values
    }
    if (
        product["id"] != key
        or product["status"] != "active"
        or (slug is not None and product["slug"] != slug)
    ):
        return None

    if not reference:
        raise ServiceUnavailable()
    currencies = json.loads(reference)
    base = product["price"]["currency"]
    if base not in currencies:
        raise ServiceUnavailable()
    if not currencies.get(currency, {}).get("enabled"):
        if explicit_currency:
            raise UnsupportedCurrency()
        currency = (
            default_currency
            if currencies.get(default_currency, {}).get("enabled")
            else base
        )
    price = product["price"].copy()
    if "version" not in product:
        # The original demo seed stores whole rupees in JSON and paise in its price index.
        factor = 10 ** currencies[base]["exponent"]
        for field in ("amount", "compareAt"):
            if price.get(field) is not None:
                price[field] *= factor
    rates = {k.decode(): v.decode() for k, v in fx.items()}
    product["priceBase"] = price
    product["price"], product["priceSource"] = price_for(
        price, product.pop("priceOverrides", {}), currency, currencies, rates
    )
    product["locale"] = product.get("defaultLocale", "en")
    for tag, raw_translation in zip(locales, translations, strict=True):
        if tag == product["locale"]:
            break
        if raw_translation and (matches := json.loads(raw_translation)):
            product.update({field: matches[0][field] for field in TEXT_FIELDS})
            product["locale"] = tag
            break
    product["inventory"] = {"quantity": int(stock) if stock is not None else None}
    path = product.get("categoryPath")
    if not path:
        # ID bookmarks may point at a demo document written before the slug index existed.
        raw_path = state.custom_command(["JSON.GET", product["categoryId"], ".path"])
        path = json.loads(raw_path) if raw_path else None
    product["breadcrumbs"] = breadcrumbs(state, path, locales) if path else []
    return product
