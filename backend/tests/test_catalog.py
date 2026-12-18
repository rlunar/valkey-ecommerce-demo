import json
import os
import subprocess
import time
from datetime import UTC, datetime
from pathlib import Path
from uuid import uuid7

import pytest
from shop.app import create_app
from shop.clients.valkey import connect
from shop.features.catalog.projection import project_product

ROOT = Path(__file__).resolve().parents[2]
SEED = json.loads((ROOT / "frontend/public/data/catalog/products.json").read_text())


@pytest.fixture(scope="session")
def state():
    container = subprocess.check_output(
        [
            "docker",
            "run",
            "--rm",
            "--detach",
            "--publish",
            "127.0.0.1::6379",
            "valkey/valkey-bundle:9.2-alpine",
        ],
        text=True,
    ).strip()
    try:
        for _ in range(50):
            ping = subprocess.run(
                ["docker", "exec", container, "valkey-cli", "PING"],
                capture_output=True,
                check=False,
            )
            if ping.stdout.strip() == b"PONG":
                break
            time.sleep(0.1)
        else:
            pytest.fail("Test Valkey did not start")
        # The seeder otherwise gives VALKEY_URL precedence over the disposable container.
        env = {k: v for k, v in os.environ.items() if k != "VALKEY_URL"}
        subprocess.run(
            [ROOT / "scripts/seed-valkey.sh", "-c", container, "-y"],
            check=True,
            env=env,
        )
        address = subprocess.check_output(
            ["docker", "port", container, "6379/tcp"], text=True
        ).strip()
        client = connect("valkey://" + address)
        try:
            yield client
        finally:
            client.close()
    finally:
        subprocess.run(["docker", "stop", container], check=True)


@pytest.fixture
def http(state):
    return create_app({"TESTING": True, "CATALOG_STATE": state}).test_client()


def new_product():
    sample = SEED[0]
    uid = str(uuid7())
    return {
        **sample,
        "id": f"product:{uid}",
        "slug": f"new-{uid}",
        "version": 1,
        "defaultLocale": "en",
        "categoryPath": "/health-beauty/vitamins",
        "price": {"amount": 89900, "compareAt": 99900, "currency": "INR"},
        "priceOverrides": {"USD": {"amount": 1299, "compareAt": None}},
        "embedding": [1.0],
    }


def test_seeded_slug_and_old_id_return_the_same_public_detail(http, state):
    members = state.custom_command(["ZRANGE", "product_slugs", "0", "-1"])
    assert {f"{p['slug']}|{p['id']}".encode() for p in SEED} <= set(members)
    seed = next(p for p in SEED if p["slug"].endswith("-"))
    by_slug = http.get("/api/products/by-slug/" + seed["slug"])
    by_id = http.get("/api/products/" + seed["id"])
    assert by_slug.status_code == by_id.status_code == 200
    assert by_slug.json == by_id.json
    assert by_slug.json["priceBase"]["amount"] == 100 * seed["price"]["amount"]
    assert by_slug.json["inventory"] == {
        "quantity": seed["inventory"]["quantity"] - seed["inventory"]["reserved"]
    }
    assert by_slug.json["breadcrumbs"][-1]["id"] == seed["categoryId"]
    assert by_slug.headers["Cache-Control"] == "public, max-age=30"
    assert {"Cookie", "Accept-Language", "X-Currency"} == set(by_slug.vary)
    assert http.get("/api/products/by-slug/" + seed["slug"][:-1]).status_code == 404


def test_publish_translate_archive_and_replay(http, state):
    product = new_product()
    key, slug = product["id"], product["slug"]
    path = "/api/products/by-slug/" + slug
    assert http.get(path).status_code == 404
    project_product(state, product)
    state.set("stock:" + key, "7")
    state.custom_command(
        [
            "JSON.SET",
            key.replace("product:", "product_i18n:"),
            "$",
            json.dumps(
                {
                    "es": {
                        "name": "Lámpara",
                        "shortDescription": "Corta",
                        "description": "Larga",
                        "features": [],
                    }
                }
            ),
        ]
    )
    response = http.get(path, headers={"Accept-Language": "es-MX", "X-Currency": "USD"})
    assert response.status_code == 200
    assert response.json["name"] == "Lámpara"
    assert response.headers["Content-Language"] == "es"
    assert response.json["price"] == {
        "amount": 1299,
        "currency": "USD",
        "compareAt": None,
    }
    assert response.json["priceSource"] == "override"
    assert response.json["inventory"] == {"quantity": 7}
    assert not {"priceOverrides", "embedding", "source"} & response.json.keys()
    member = f"{slug}|{key}"
    state.zrem("product_slugs", [member])
    project_product(state, {**product, "name": "stale equal-version payload"})
    assert http.get(path).json["name"] == product["name"]
    project_product(state, {**product, "version": 2, "status": "archived"})
    project_product(state, product)
    assert state.zscore("product_slugs", member) is None
    assert http.get(path).status_code == 404
    state.zadd(
        "product_slugs", {member: 0}
    )  # a stale index member must never expose a draft or archive
    assert http.get(path).status_code == 404


def test_missing_stock_wrong_slug_and_private_cache(http, state):
    product = new_product()
    project_product(state, product)
    http.set_cookie("__Host-session", "fixture")
    response = http.get("/api/products/by-slug/" + product["slug"])
    assert response.json["inventory"] == {"quantity": None}
    assert response.headers["Cache-Control"] == "private, max-age=30"
    wrong = product["slug"] + "-old"
    state.zadd("product_slugs", {f"{wrong}|{product['id']}": 0})
    assert http.get("/api/products/by-slug/" + wrong).status_code == 404


def test_localized_breadcrumbs_exclude_sibling_prefixes(http, state):
    root, sibling, leaf = [f"category:{uuid7()}" for _ in range(3)]
    for path, key, name in [
        ("/test-decor/", root, "Decor"),
        ("/test-decor/rugs", sibling, "Rugs"),
        ("/test-decor/rugs-runners/", leaf, "Runners"),
    ]:
        state.custom_command(
            ["PHSET", "category_tree", path, "FIELDS", "2", "id", key, "name", name]
        )
    state.custom_command(
        [
            "JSON.SET",
            leaf.replace("category:", "category_i18n:"),
            "$",
            json.dumps({"es": {"name": "Alfombras"}}),
        ]
    )
    product = {
        **new_product(),
        "categoryId": leaf,
        "categoryPath": "/test-decor/rugs-runners",
    }
    project_product(state, product)
    response = http.get("/api/products/by-slug/" + product["slug"] + "?locale=es")
    assert response.json["breadcrumbs"] == [
        {"id": root, "name": "Decor", "path": "/test-decor"},
        {"id": leaf, "name": "Alfombras", "path": "/test-decor/rugs-runners"},
    ]


def test_draft_and_archived_products_are_private_even_with_a_cookie(http, state):
    product = {**new_product(), "status": "draft"}
    project_product(state, product)
    http.set_cookie("__Host-session", "fixture")
    for route in [
        "/api/products/by-slug/" + product["slug"],
        "/api/products/" + product["id"],
    ]:
        assert http.get(route).status_code == 404


def test_invalid_product_id_and_explicit_currency(http):
    assert http.get("/api/products/category:wrong").json["error"] == "invalid_id"
    response = http.get(
        "/api/products/by-slug/" + SEED[0]["slug"] + "?currency=UNKNOWN"
    )
    assert response.status_code == 400
    assert response.json["error"] == "unsupported_currency"


def test_valkey_outage_returns_a_retryable_http_error():
    from unittest.mock import Mock

    from glide_sync import ConnectionError

    state = Mock()
    state.custom_command.side_effect = ConnectionError("fixture")
    app = create_app({"TESTING": True, "CATALOG_STATE": state})
    response = app.test_client().get("/api/products/by-slug/reading-lamp")
    assert response.status_code == 503
    assert response.json["error"] == "dependency_unavailable"


def test_fx_minor_units_and_staleness(http, state):
    product = new_product()
    project_product(state, product)
    path = "/api/products/by-slug/" + product["slug"] + "?currency=JPY"
    state.hset(
        "fx:rates",
        {"INR": "100.949", "JPY": "175.17", "__synced": datetime.now(UTC).isoformat()},
    )
    try:
        body = http.get(path).json
        assert body["price"] == {"amount": 1560, "compareAt": 1733, "currency": "JPY"}
        assert body["priceSource"] == "converted"
        state.hset("fx:rates", {"__synced": "2020-01-01T00:00:00Z"})
        assert http.get(path).json["price"] == product["price"]
    finally:
        state.delete(["fx:rates"])
