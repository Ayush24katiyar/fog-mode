from datetime import date

import pytest

from app.api.errors import ApiError
from app.engine import ist_to_epoch
from app.schedule import normalize_train_no, parse_date, parse_time, resolve_leg

SCHEDULE = {
    "trainNo": "12952",
    "name": "New Delhi Rajdhani",
    "route": [
        {
            "sequence": 1,
            "stationCode": "SRC",
            "stationName": "Source",
            "arrival": "22:00",
            "arrivalDay": 1,
            "departure": "23:00",
            "departureDay": 1,
            "platform": 1,
            "platformTentative": False,
            "isHalt": True,
        },
        {
            "sequence": 2,
            "stationCode": "GZB",
            "stationName": "Ghaziabad",
            "arrival": "00:30",
            "arrivalDay": 2,
            "departure": "00:40",
            "departureDay": 2,
            "platform": 3,
            "platformTentative": False,
            "isHalt": True,
        },
        {
            "sequence": 3,
            "stationCode": "NDLS",
            "stationName": "New Delhi",
            "arrival": "02:10",
            "arrivalDay": 2,
            "departure": "02:20",
            "departureDay": 2,
            "platform": 9,
            "platformTentative": True,
            "isHalt": True,
        },
        {
            "sequence": 4,
            "stationCode": "PASS",
            "stationName": "Passing",
            "arrival": "03:00",
            "arrivalDay": 2,
            "departure": "03:00",
            "departureDay": 2,
            "platform": None,
            "platformTentative": False,
            "isHalt": False,
        },
        {
            "sequence": 5,
            "stationCode": "BPL",
            "stationName": "Bhopal",
            "arrival": "10:00",
            "arrivalDay": 2,
            "departure": "10:10",
            "departureDay": 2,
            "platform": 5,
            "platformTentative": False,
            "isHalt": True,
        },
    ],
}


def test_parse_date_time_and_train_number_helpers():
    assert parse_date("2026-12-29") == date(2026, 12, 29)
    assert parse_date("29-12-2026") is None
    assert parse_date("2026-02-30") is None
    assert parse_time("05:40") == (5, 40)
    assert parse_time("23:59:30") == (23, 59)
    assert parse_time("24:00") is None
    assert parse_time("5:6") is None
    assert normalize_train_no("12952") == "12952"
    assert normalize_train_no(12002) == "12002"
    assert normalize_train_no(" 42 ") == "00042"


def test_resolve_leg_handles_day_rollover_and_ist_epochs():
    leg = resolve_leg(
        SCHEDULE,
        train_no="12952",
        from_code="gzb",
        to_code="ndls",
        board_date=date(2026, 12, 29),
        from_field="legs[0].from",
        to_field="legs[0].to",
    )
    # GZB departure is day 2, so the train started at source on 2026-12-28.
    assert leg.source_date == "2026-12-28"
    assert leg.date == "2026-12-29"
    assert leg.from_station == "GZB"
    assert leg.from_name == "Ghaziabad"
    assert leg.to_name == "New Delhi"
    assert leg.sched_dep == ist_to_epoch(2026, 12, 29, 0, 40)
    assert leg.sched_arr == ist_to_epoch(2026, 12, 29, 2, 10)
    assert leg.from_platform == 3
    assert leg.to_platform == 9
    assert leg.to_platform_tentative is True


def test_resolve_leg_same_day_source_departure():
    leg = resolve_leg(
        SCHEDULE,
        train_no="12952",
        from_code="NDLS",
        to_code="BPL",
        board_date=date(2026, 12, 29),
        from_field="legs[1].from",
        to_field="legs[1].to",
    )
    # NDLS departure is day 2 -> source date is 2026-12-28 as well.
    assert leg.source_date == "2026-12-28"
    assert leg.sched_dep == ist_to_epoch(2026, 12, 29, 2, 20)
    assert leg.sched_arr == ist_to_epoch(2026, 12, 29, 10, 0)


def test_resolve_leg_rejects_missing_or_non_halt_station():
    with pytest.raises(ApiError) as missing:
        resolve_leg(
            SCHEDULE,
            train_no="12952",
            from_code="ZZZZ",
            to_code="NDLS",
            board_date=date(2026, 12, 29),
            from_field="legs[0].from",
            to_field="legs[0].to",
        )
    assert missing.value.code == "STATION_NOT_ON_ROUTE"
    assert missing.value.field == "legs[0].from"

    with pytest.raises(ApiError) as passing:
        resolve_leg(
            SCHEDULE,
            train_no="12952",
            from_code="GZB",
            to_code="PASS",
            board_date=date(2026, 12, 29),
            from_field="legs[0].from",
            to_field="legs[0].to",
        )
    assert passing.value.code == "STATION_NOT_ON_ROUTE"
    assert passing.value.field == "legs[0].to"

    with pytest.raises(ApiError) as reverse:
        resolve_leg(
            SCHEDULE,
            train_no="12952",
            from_code="NDLS",
            to_code="GZB",
            board_date=date(2026, 12, 29),
            from_field="legs[0].from",
            to_field="legs[0].to",
        )
    assert reverse.value.code == "STATION_NOT_ON_ROUTE"
    assert reverse.value.field == "legs[0].to"
