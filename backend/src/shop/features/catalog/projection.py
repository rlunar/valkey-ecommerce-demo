import json
from importlib.resources import files

from glide_sync import GlideClient, Script

from shop.ids import is_product_id

PROJECT_PRODUCT = Script(
    files(__package__).joinpath("project_product.lua").read_bytes()
)


def project_product(state: GlideClient, product: dict) -> None:
    """Publish a versioned catalog document and its active slug in one operation."""
    if type(product.get("version")) is not int or product["version"] < 1:
        raise ValueError("A projected product needs a positive version")
    key = product["id"]
    if not is_product_id(key) or product["status"] not in {
        "active",
        "draft",
        "archived",
    }:
        raise ValueError("Invalid product ID or publication status")
    document = {k: v for k, v in product.items() if k not in {"source", "inventory"}}
    state.invoke_script(
        PROJECT_PRODUCT,
        keys=[key, "product_slugs", "stock:" + key],
        args=[json.dumps(document)],
    )
