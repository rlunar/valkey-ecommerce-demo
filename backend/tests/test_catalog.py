import base64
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
def valkey_url():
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
        yield "valkey://" + address
    finally:
        subprocess.run(["docker", "stop", container], check=True)


@pytest.fixture(scope="session")
def state(valkey_url):
    client = connect(valkey_url)
    try:
        yield client
    finally:
        client.close()


@pytest.fixture
def http(state):
    return create_app({"TESTING": True, "CATALOG_STATE": state}).test_client()


@pytest.fixture
def empty_catalog(valkey_url):
    # Database zero in the disposable container holds the demo seed.
    client = connect(valkey_url + "/1")
    try:
        yield (
            client,
            create_app({"TESTING": True, "CATALOG_STATE": client}).test_client(),
        )
    finally:
        client.flushdb()
        client.close()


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


def test_slug_pages_cover_a_catalog_larger_than_the_search_window(empty_catalog):
    state, http = empty_catalog
    path = "/api/products/slugs"
    assert http.get(path).json == {"items": [], "nextCursor": None}

    expected = []
    for i in range(1001):
        product = {**new_product(), "slug": f"product-{i:04d}"}
        project_product(state, product)
        expected.append({"slug": product["slug"], "id": product["id"]})
    project_product(
        state, {**new_product(), "slug": "product-0000-draft", "status": "draft"}
    )
    archived = {**new_product(), "slug": "product-0000-archived"}
    project_product(state, archived)
    project_product(state, {**archived, "version": 2, "status": "archived"})

    assert http.get(path).json["items"] == expected[:20]
    dated = http.get(path, query_string={"limit": 2, "include": "updatedAt"}).json
    assert dated["items"] == [
        {**row, "updatedAt": SEED[0]["updatedAt"]} for row in expected[:2]
    ]
    query = {"limit": 100}
    for offset in range(0, len(expected), 100):
        response = http.get(path, query_string=query)
        assert response.status_code == 200
        assert response.headers["Cache-Control"] == "no-store"
        page = response.json
        assert page["items"] == expected[offset : offset + 100]
        cursor = page["nextCursor"]
        if offset + 100 < len(expected):
            last = page["items"][-1]
            decoded = base64.urlsafe_b64decode(cursor + "=" * (-len(cursor) % 4))
            assert json.loads(decoded) == [last["slug"], last["id"]]
            query["cursor"] = cursor
        else:
            assert cursor is None


def test_slug_page_resumes_after_archived_cursor_member(empty_catalog):
    state, http = empty_catalog
    products = [{**new_product(), "slug": slug} for slug in ("lamp", "lamp-", "rug")]
    for product in products:
        project_product(state, product)
    path = "/api/products/slugs"
    first = http.get(path, query_string={"limit": 1}).json
    lamp, trailing, rug = products
    assert first["items"] == [{"slug": "lamp-", "id": trailing["id"]}]
    project_product(state, {**trailing, "version": 2, "status": "archived"})
    response = http.get(path, query_string={"limit": 2, "cursor": first["nextCursor"]})
    assert response.json == {
        "items": [{"slug": p["slug"], "id": p["id"]} for p in (lamp, rug)],
        "nextCursor": None,
    }


@pytest.mark.parametrize("limit", ["", "-1", "0", "101", "1.5", "1_0", "all"])
def test_slug_page_rejects_invalid_limits(http, limit):
    response = http.get("/api/products/slugs", query_string={"limit": limit})
    assert response.status_code == 400
    assert response.json["error"] == "invalid_filter"


def test_slug_page_rejects_malformed_cursors(http):
    key = SEED[0]["id"]
    invalid_rows = [
        {},
        [key],
        [None, key],
        ["lamp", key, 1],
        ["lamp|other", key],
        ["lamp", 0],
        ["lamp", key.replace("product:", "category:")],
        ["lamp", "product:00000000-0000-4000-8000-000000000000"],
    ]
    cursors = ["", "%", base64.urlsafe_b64encode(b"not JSON").decode()]
    cursors.extend(
        base64.urlsafe_b64encode(json.dumps(row).encode()).decode()
        for row in invalid_rows
    )
    for cursor in cursors:
        response = http.get("/api/products/slugs", query_string={"cursor": cursor})
        assert response.status_code == 400
        assert response.json["error"] == "invalid_cursor"


def test_invalid_product_id_and_explicit_currency(http):
    assert http.get("/api/products/category:wrong").json["error"] == "invalid_id"
    response = http.get(
        "/api/products/by-slug/" + SEED[0]["slug"] + "?currency=UNKNOWN"
    )
    assert response.status_code == 400
    assert response.json["error"] == "unsupported_currency"


@pytest.mark.parametrize(
    "path", ["/api/products/by-slug/reading-lamp", "/api/products/slugs"]
)
def test_valkey_outage_returns_a_retryable_http_error(path):
    from unittest.mock import Mock

    from glide_sync import ConnectionError

    state = Mock()
    state.custom_command.side_effect = ConnectionError("fixture")
    app = create_app({"TESTING": True, "CATALOG_STATE": state})
    response = app.test_client().get(path)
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
