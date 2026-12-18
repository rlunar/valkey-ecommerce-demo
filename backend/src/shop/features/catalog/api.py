import re

from flask import Blueprint, current_app, request

from shop.ids import is_product_id

from .present import match_locale
from .service import (
    UnsupportedCurrency,
    id_for_slug,
    public_product,
    slug_page,
    slug_page_start,
)

bp = Blueprint("catalog", __name__, url_prefix="/api/products")


def error(code, message, status):
    return (
        {"error": code, "message": message, "details": {}},
        status,
        {"Cache-Control": "no-store"},
    )


def detail(state, key, slug=None):
    settings = current_app.config
    query_currency = request.args.get("currency")
    currency = (
        query_currency
        or request.headers.get("X-Currency")
        or settings["DEFAULT_CURRENCY"]
    ).upper()
    candidates = [
        request.args.get("locale"),
        *(tag for tag, quality in request.accept_languages if quality > 0),
    ]
    locale = match_locale(
        candidates, settings["ENABLED_LOCALES"], settings["DEFAULT_LOCALE"]
    )
    product = None
    if key is not None:
        try:
            product = public_product(
                state,
                key,
                slug=slug,
                locale=locale,
                currency=currency,
                explicit_currency=query_currency is not None,
                default_currency=settings["DEFAULT_CURRENCY"],
            )
        except UnsupportedCurrency:
            return error(
                "unsupported_currency", "The requested currency is unavailable.", 400
            )
    if product is None:
        return error("not_found", "Product not found.", 404)
    cache = "private" if "__Host-session" in request.cookies else "public"
    return (
        product,
        200,
        {
            "Cache-Control": f"{cache}, max-age=30",
            "Vary": "Cookie, Accept-Language, X-Currency",
            "Content-Language": product["locale"],
            "X-Currency": product["price"]["currency"],
        },
    )


@bp.get("/by-slug/<slug>")
def by_slug(slug):
    state = current_app.extensions["catalog_state"]()
    return detail(state, id_for_slug(state, slug), slug)


@bp.get("/slugs")
def slugs():
    raw_limit = request.args.get("limit", "20").lstrip("0")
    if not re.fullmatch(r"[1-9][0-9]?|100", raw_limit):
        return error("invalid_filter", "Limit must be an integer from 1 to 100.", 400)
    try:
        start = slug_page_start(request.args.get("cursor"))
    except (ValueError, RecursionError):
        return error("invalid_cursor", "Invalid product slug cursor.", 400)
    state = current_app.extensions["catalog_state"]()
    page = slug_page(
        state,
        start,
        int(raw_limit),
        include_updated_at=request.args.get("include") == "updatedAt",
    )
    return page, 200, {"Cache-Control": "no-store"}


@bp.get("/<product_id>")
def by_id(product_id):
    if not is_product_id(product_id):
        return error("invalid_id", "Expected a typed product ID.", 400)
    return detail(current_app.extensions["catalog_state"](), product_id)
