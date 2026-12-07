from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from io import BytesIO
from threading import Event
from typing import Final
from uuid import uuid4

import pytest
from PIL import Image, PngImagePlugin
from test_customer_auth import (
    EMAIL,
    ORIGIN,
    PROFILE,
    checkout,
    post,
    seed_account,
    session,
    start_email,
    verify_email,
)
from test_customer_auth import (
    auth as customer_auth_fixture,
)
from test_customer_auth import (
    database_url as catalog_database_url,
)

from src import customer_profile
from src.ozon import DELIVERY_POINT_INFO, OzonUnavailable

auth = customer_auth_fixture
database_url = catalog_database_url
PHOTO: Final = "/api/customer/profile/photo"
DETAILS: Final = "/api/customer/profile/details"
EXIF_DESCRIPTION: Final = "synthetic photo metadata"
LIMIT: Final = 5 * 1024 * 1024
PICKUP_POINT: Final = {
    "id": "817002",
    "address": "Ярославль, улица Свободы, дом 15",
    "latitude": 57.6250,
    "longitude": 39.8759,
}


def pickup_payload(*, enabled=True):
    return {
        "enabled": enabled,
        "delivery_method": {
            "map_point_id": int(PICKUP_POINT["id"]),
            "address": PICKUP_POINT["address"],
            "coordinates": {"lat": PICKUP_POINT["latitude"], "long": PICKUP_POINT["longitude"]},
            "delivery_type": {"id": 1002, "name": "Самовывоз"},
        },
    }


def image_bytes(media: str, color: tuple[int, int, int] = (220, 45, 50)) -> bytes:
    output = BytesIO()
    with Image.new("RGB", (22, 16), color) as image:
        if media == "PNG":
            metadata = PngImagePlugin.PngInfo()
            metadata.add_text("Description", EXIF_DESCRIPTION)
            image.save(output, format=media, pnginfo=metadata)
        else:
            exif = Image.Exif()
            exif[270] = EXIF_DESCRIPTION
            image.save(output, format=media, exif=exif)
    return output.getvalue()


def login(auth, email: str = EMAIL):
    started = start_email(auth, mode="login", email=email)
    verified = verify_email(auth, started["challenge_id"])
    assert verified.status_code == 200, verified.text


def put(auth, content, mime="image/png", origin=ORIGIN):
    return auth.client.put(
        PHOTO,
        content=content,
        headers={
            "Content-Type": mime,
            "Origin": origin,
        },
    )


def assert_jpeg(response, expected_rgb):
    assert response.status_code == 200, response.text
    assert response.headers["content-type"] == "image/jpeg"
    assert response.headers["cache-control"].lower() == "no-store"
    assert response.headers["x-content-type-options"].lower() == "nosniff"
    with Image.open(BytesIO(response.content)) as decoded:
        assert decoded.format == "JPEG"
        assert not decoded.getexif()
        assert "Description" not in decoded.info
        assert decoded.width > 0 and decoded.height > 0
        actual = decoded.getpixel((decoded.width // 2, decoded.height // 2))
        assert all(
            abs(channel - wanted) < 10 for channel, wanted in zip(actual, expected_rgb)
        )


@pytest.mark.parametrize(
    ("format_name", "mime"),
    [("PNG", "image/png"), ("JPEG", "image/jpeg"), ("WEBP", "image/webp")],
)
def test_valid_profile_photo_returns_private_normalized_jpeg(auth, format_name, mime):
    seed_account(auth)
    login(auth)
    assert session(auth) == PROFILE
    original_image = image_bytes(format_name)

    updated = put(auth, original_image, mime)
    assert updated.status_code == 200, updated.text
    profile = updated.json()
    path = profile["avatar_url"]
    assert path.startswith(f"{PHOTO}/")
    assert profile == {**PROFILE, "avatar_url": path}
    assert session(auth) == profile
    picture = auth.client.get(path)
    assert_jpeg(picture, (220, 45, 50))
    assert picture.content != original_image


def test_photo_replacement_invalidates_previous_version_and_is_private(auth):
    seed_account(auth)
    stranger_email = "another@example.test"
    seed_account(auth, email=stranger_email, phone="+79000000104")
    login(auth)

    original = put(auth, image_bytes("PNG"))
    assert original.status_code == 200, original.text
    original_path = original.json()["avatar_url"]
    replacement = put(auth, image_bytes("PNG", color=(30, 70, 220)))
    assert replacement.status_code == 200, replacement.text
    replaced_path = replacement.json()["avatar_url"]
    assert original_path != replaced_path
    assert auth.client.get(original_path).status_code == 404
    assert auth.client.get(f"{PHOTO}/{uuid4()}").status_code == 404
    assert auth.client.get(f"{PHOTO}/not-a-valid-version").status_code == 422
    assert_jpeg(auth.client.get(replaced_path), (30, 70, 220))

    assert post(auth, "/logout", None).status_code == 204
    assert auth.client.get(replaced_path).status_code == 401
    assert put(auth, image_bytes("PNG")).status_code == 401
    login(auth, stranger_email)
    assert session(auth)["avatar_url"] is None
    assert auth.client.get(replaced_path).status_code == 404

    stranger_upload = put(auth, image_bytes("PNG", color=(50, 180, 90)))
    assert stranger_upload.status_code == 200, stranger_upload.text
    stranger_path = stranger_upload.json()["avatar_url"]
    assert stranger_path != replaced_path
    assert_jpeg(auth.client.get(stranger_path), (50, 180, 90))
    assert post(auth, "/logout", None).status_code == 204
    auth.clock.now += timedelta(minutes=2)
    login(auth)
    assert auth.client.get(stranger_path).status_code == 404
    assert session(auth)["avatar_url"] == replaced_path
    assert_jpeg(auth.client.get(replaced_path), (30, 70, 220))


def test_rejected_uploads_do_not_change_profile(auth):
    seed_account(auth)
    login(auth)
    png = image_bytes("PNG")
    assert put(auth, png, origin="https://other.example.test").status_code == 403
    assert put(auth, png, "application/octet-stream").status_code == 415
    assert put(auth, png, "image/jpeg").status_code == 422
    assert put(auth, b"file without a picture").status_code == 422
    assert put(auth, b"x" * (LIMIT + 1)).status_code == 413
    assert put(auth, iter([b"x" * (1024 * 1024)] * 6)).status_code == 413

    animation = BytesIO()
    with (
        Image.new("RGB", (20, 20), (240, 40, 50)) as first,
        Image.new("RGB", (20, 20), (50, 80, 240)) as second,
    ):
        first.save(
            animation,
            format="WEBP",
            save_all=True,
            append_images=[second],
            duration=100,
        )
    assert put(auth, animation.getvalue(), "image/webp").status_code == 422
    assert session(auth) == PROFILE


def test_photo_prepared_before_logout_cannot_be_saved_after_logout(auth, monkeypatch):
    seed_account(auth)
    login(auth)
    render = customer_profile._render_jpeg
    ready = Event()
    resume = Event()

    def paused_render(body, expected_format):
        rendered = render(body, expected_format)
        ready.set()
        assert resume.wait(timeout=5), "Upload waited for the logout"
        return rendered

    monkeypatch.setattr(customer_profile, "_render_jpeg", paused_render)
    with ThreadPoolExecutor(max_workers=1) as pool:
        pending = pool.submit(put, auth, image_bytes("PNG"))
        try:
            assert ready.wait(timeout=5), "Upload reached the image decoder"
            assert post(auth, "/logout", None).status_code == 204
        finally:
            resume.set()
        assert pending.result(timeout=5).status_code == 401

    auth.clock.now += timedelta(minutes=2)
    login(auth)
    assert session(auth) == PROFILE


def test_details_change_only_the_current_customer_and_support_clearing_address(auth):
    seed_account(auth)
    other_email = "another@example.test"
    other_phone = "+79000000104"
    seed_account(auth, email=other_email, phone=other_phone)
    login(auth)
    assert session(auth)["delivery_address"] is None

    changed = auth.client.put(
        DETAILS,
        headers={"Origin": ORIGIN},
        json={"name": "  Мария  ", "delivery_address": "  Ярославль,\r\nТестовый переулок,\t12  "},
    )
    expected = {**PROFILE, "name": "Мария", "delivery_address": "Ярославль, Тестовый переулок, 12"}
    assert changed.status_code == 200, changed.text
    assert changed.headers["cache-control"] == "no-store"
    assert changed.json() == expected

    renamed = auth.client.put(DETAILS, headers={"Origin": ORIGIN}, json={"name": "Елена"})
    assert renamed.status_code == 200, renamed.text
    expected = {**expected, "name": "Елена"}
    assert renamed.json() == expected

    assert post(auth, "/logout", None).status_code == 204
    login(auth, other_email)
    assert session(auth) == {
        **PROFILE, "email": other_email, "phone": other_phone, "contact_phone": other_phone,
    }
    assert post(auth, "/logout", None).status_code == 204
    auth.clock.now += timedelta(minutes=2)
    login(auth)
    assert session(auth) == expected

    cleared = auth.client.put(
        DETAILS, headers={"Origin": ORIGIN}, json={"name": "Елена", "delivery_address": None},
    )
    assert cleared.status_code == 200, cleared.text
    assert session(auth) == {**expected, "delivery_address": None}


def test_details_requires_origin_session_and_permitted_fields(auth, monkeypatch):
    seed_account(auth)
    good = {"name": "Мария", "delivery_address": "Ярославль, Тестовый переулок, 12"}
    pickup = {"name": "Мария", "pickup_point_id": PICKUP_POINT["id"]}
    headers = {"Origin": ORIGIN}

    def unexpected_request(*_args, **_kwargs):
        pytest.fail("The invalid or unauthenticated update reached Seller API")

    monkeypatch.setattr(auth.client.app.state.ozon, "_read_json", unexpected_request)
    assert auth.client.put(DETAILS, headers=headers, json=pickup).status_code == 401
    login(auth)
    missing_origin = auth.client.build_request("PUT", DETAILS, json=pickup)
    del missing_origin.headers["origin"]
    assert auth.client.send(missing_origin).status_code == 403
    assert auth.client.put(
        DETAILS, headers={"Origin": "https://other.example.test"}, json=pickup
    ).status_code == 403

    for rejected in (
        {"pickup_point_id": PICKUP_POINT["id"]},
        {**good, "name": "  "},
        {**good, "phone": "+79000000104"},
        {**good, "email": "another@example.test"},
        {**good, "delivery_address": "д" * 301},
        {**good, "delivery_address": "Ярославль\x00"},
        {**pickup, "pickup_point_id": None},
        {**pickup, "pickup_point_id": 817002},
        {**pickup, "pickup_point_id": "0817002"},
        {**pickup, "pickup_point_id": "1" * 21},
        {**pickup, "delivery_address": None},
        {**pickup, "pickup_point": PICKUP_POINT},
    ):
        response = auth.client.put(DETAILS, headers=headers, json=rejected)
        assert response.status_code == 422, response.text
        assert response.headers["cache-control"] == "no-store"
        assert "Тестовый" not in response.text
        assert "another@example.test" not in response.text
    assert session(auth) == PROFILE


def test_contact_phone_save_keeps_same_verification_and_clearing_releases_it(auth):
    seed_account(auth)
    login(auth)
    assert session(auth) == PROFILE

    same = auth.client.put(
        DETAILS,
        json={"name": "Анна", "contact_phone": "8 (900) 000-01-01"},
    )
    assert same.status_code == 200, same.text
    assert same.json() == PROFILE
    assert not auth.texts

    corrected = "+79000000107"
    changed = auth.client.put(
        DETAILS,
        json={"name": "Анна", "contact_phone": "+7 (900) 000-01-07"},
    )
    expected = {**PROFILE, "phone": None, "contact_phone": corrected}
    assert changed.status_code == 200, changed.text
    assert changed.json() == expected
    assert session(auth) == expected
    assert not auth.texts

    omitted = auth.client.put(DETAILS, json={"name": "Анна"})
    assert omitted.status_code == 200, omitted.text
    assert omitted.json() == expected
    malformed = auth.client.put(
        DETAILS, json={"name": "Анна", "contact_phone": "+380 (900) 000-01-07"}
    )
    assert malformed.status_code == 422
    assert session(auth) == expected
    assert not auth.texts

    challenge = checkout(auth, "/phone/start", {"phone": corrected})
    assert challenge.status_code == 202, challenge.text
    assert auth.texts[-1][0] == corrected
    assert session(auth) == expected
    verified = checkout(
        auth,
        "/phone/verify",
        {"challenge_id": challenge.json()["challenge_id"], "code": auth.texts[-1][1]},
    )
    assert verified.status_code == 200, verified.text
    assert verified.json() == {"customer": {**expected, "phone": corrected}}

    cleared = auth.client.put(DETAILS, json={"name": "Анна", "contact_phone": None})
    assert cleared.status_code == 200, cleared.text
    assert cleared.json() == {**expected, "contact_phone": None}
    assert session(auth) == cleared.json()
    assert len(auth.texts) == 1


@pytest.mark.parametrize(
    "new_contact", ["+79000000107", None], ids=["change", "remove"]
)
def test_contact_edit_invalidates_pending_sms_in_another_session(auth, new_contact):
    seed_account(auth)
    ticket = start_email(auth, mode="login")
    assert verify_email(auth, ticket["challenge_id"]).status_code == 200
    original_cookie = next(
        cookie
        for cookie in auth.client.cookies.jar
        if cookie.name == "__Host-elton-customer"
    )
    challenge = checkout(auth, "/phone/start", {"phone": "+79000000108"})
    assert challenge.status_code == 202, challenge.text
    pending = {
        "challenge_id": challenge.json()["challenge_id"],
        "code": auth.texts[-1][1],
    }

    auth.client.cookies.clear()
    auth.clock.now += timedelta(seconds=ticket["retry_after"] + 1)
    login(auth)
    changed = auth.client.put(
        DETAILS, json={"name": "Анна", "contact_phone": new_contact}
    )
    assert changed.status_code == 200, changed.text
    expected = {**PROFILE, "phone": None, "contact_phone": new_contact}
    assert changed.json() == expected
    stale = auth.client.post(
        "/api/customer/checkout/phone/verify",
        headers={"Cookie": f"{original_cookie.name}={original_cookie.value}"},
        json=pending,
    )
    assert stale.status_code == 401
    assert session(auth) == expected
    assert len(auth.texts) == 1


def test_contact_change_limit_leaves_last_saved_number(auth):
    seed_account(auth)
    login(auth)
    for ending in range(10, 20):
        response = auth.client.put(
            DETAILS,
            json={"name": "Анна", "contact_phone": f"+790000002{ending}"},
        )
        assert response.status_code == 200, response.text

    denied = auth.client.put(
        DETAILS, json={"name": "Другое имя", "contact_phone": "+79000000220"}
    )
    assert denied.status_code == 429
    assert int(denied.headers["retry-after"]) > 0
    assert session(auth) == {**PROFILE, "phone": None, "contact_phone": "+79000000219"}
    assert not auth.texts


def test_details_accepts_only_canonical_pickup_data_and_preserves_it_on_rename(auth, monkeypatch):
    seed_account(auth)
    login(auth)
    calls = []

    def ozon_response(path, payload, **_kwargs):
        calls.append((path, payload))
        assert path == DELIVERY_POINT_INFO
        assert payload == {"map_point_ids": [PICKUP_POINT["id"]]}
        return {"points": [pickup_payload()]}

    monkeypatch.setattr(auth.client.app.state.ozon, "_read_json", ozon_response)
    headers = {"Origin": ORIGIN}
    stored = auth.client.put(
        DETAILS, headers=headers, json={"name": "Мария", "pickup_point_id": PICKUP_POINT["id"]},
    )
    expected = {
        **PROFILE, "name": "Мария", "delivery_address": PICKUP_POINT["address"], "pickup_point": PICKUP_POINT,
    }
    assert stored.status_code == 200, stored.text
    assert stored.json() == expected
    assert session(auth) == expected

    renamed = auth.client.put(DETAILS, headers=headers, json={"name": "Елена"})
    assert renamed.status_code == 200, renamed.text
    assert renamed.json() == {**expected, "name": "Елена"}
    assert len(calls) == 1

    legacy = auth.client.put(
        DETAILS, headers=headers, json={"name": "Елена", "delivery_address": "Старый адрес"},
    )
    assert legacy.status_code == 200, legacy.text
    assert session(auth) == {**PROFILE, "name": "Елена", "delivery_address": "Старый адрес"}


@pytest.mark.parametrize(("upstream", "status"), [("missing", 404), ("disabled", 404), ("unreachable", 503)])
def test_details_keeps_profile_on_pickup_resolution_failure(auth, monkeypatch, upstream, status):
    seed_account(auth)
    login(auth)

    def ozon_response(path, payload, **_kwargs):
        assert path == DELIVERY_POINT_INFO
        assert payload == {"map_point_ids": [PICKUP_POINT["id"]]}
        if upstream == "unreachable":
            raise OzonUnavailable("private provider failure detail")
        return {"points": [] if upstream == "missing" else [pickup_payload(enabled=False)]}

    monkeypatch.setattr(auth.client.app.state.ozon, "_read_json", ozon_response)
    result = auth.client.put(
        DETAILS, headers={"Origin": ORIGIN}, json={"name": "Мария", "pickup_point_id": PICKUP_POINT["id"]},
    )
    assert result.status_code == status, result.text
    assert result.headers["cache-control"] == "no-store"
    assert "private provider failure detail" not in result.text
    assert session(auth) == PROFILE
