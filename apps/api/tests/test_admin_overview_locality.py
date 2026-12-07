import pytest

from src.admin_overview_locality import classify_posting_locality


def posting(origin, destination, *, city=None, status="delivered", quantity=2):
    record = {
        "status": status,
        "financial_data": {"cluster_from": origin, "cluster_to": destination},
        "products": [{"quantity": quantity}, {"quantity": 1}],
    }
    if city is not None:
        record["analytics_data"] = {"city": city}
    return record


@pytest.mark.parametrize("city", [None, "Москва", "Химки", "Неизвестный город"])
def test_locality_uses_destination_cluster_regardless_of_city(city):
    moscow = "Москва, МО и Дальние регионы"
    assert classify_posting_locality(posting(moscow, moscow, city=city)) == (
        moscow,
        True,
        3,
    )
    assert classify_posting_locality(posting("Казань", moscow, city=city)) == (
        moscow,
        False,
        3,
    )


def test_locality_normalizes_cluster_equality_and_preserves_display_name():
    assert classify_posting_locality(
        posting("  Москва,  мо и дальние регионы ", " Москва, МО и Дальние регионы ")
    ) == ("Москва, МО и Дальние регионы", True, 3)
    assert classify_posting_locality(
        posting("новый   кластер ozon", "Новый кластер Ozon")
    ) == ("Новый кластер Ozon", True, 3)


def test_kazakhstan_clusters_remain_separate():
    assert classify_posting_locality(posting("Алматы", "Алматы")) == (
        "Алматы",
        True,
        3,
    )
    assert classify_posting_locality(posting("Алматы", "Астана")) == (
        "Астана",
        False,
        3,
    )


@pytest.mark.parametrize(
    "candidate",
    [
        posting("Не определён", "Казань"),
        posting("Казань", None),
        posting("Казань", "Казань", status="cancelled"),
        posting("Казань", "Казань", quantity=True),
        posting("Казань", "Казань", quantity=0),
        {**posting("Казань", "Казань"), "products": []},
    ],
)
def test_unknown_routes_and_ineligible_postings_are_not_guessed(candidate):
    assert classify_posting_locality(candidate) is None
