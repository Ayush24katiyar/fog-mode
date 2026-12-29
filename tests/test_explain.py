import math
import re

from conftest import T0, make_snapshot, observed_leg2_platform

from app.engine import (
    BOARDING_BUFFER_SEC,
    ExplainRecord,
    FogObservation,
    allowed_number_tokens,
    build_explain,
    check_explain_numbers,
    clamp01,
    evaluate,
    extract_numbers,
    format_ist_clock,
    parse_ist_iso,
    reach_by_time,
    round_half_up,
)


def _pct(p: float) -> str:
    return str(int(round_half_up(clamp01(p) * 100)))


def _synthetic_snapshots():
    """A small inline matrix covering fresh, fog, stale, missed and unknown paths."""
    snapshots = []
    for delay in (0, 5, 10, 20, 30, 60, 120):
        for dep_offset in (600, 1200, 1800, 2700):
            snapshots.append(
                make_snapshot(
                    now=T0,
                    sched_arr=T0 - 300,
                    delay_min=delay,
                    sched_dep=T0 + dep_offset,
                    observed_age_sec=20,
                    next_services=[{"trainNo": "20001", "schedDep": T0 + 5400}],
                )
            )
    snapshots.append(
        make_snapshot(
            now=T0,
            fog=FogObservation(
                airport="VIDP",
                visibility_m=350.0,
                temp_c=6.0,
                dew_point_c=5.5,
                observed_at=T0,
            ),
            next_services=[{"trainNo": "20002", "schedDep": T0 + 3600}],
        )
    )
    snapshots.append(
        make_snapshot(
            now=T0,
            sched_arr=T0 - 120,
            delay_min=5,
            sched_dep=T0 + 1800,
            observed_age_sec=1380,
        )
    )
    snapshots.append(make_snapshot(now=T0, delay_min=None))
    snapshots.append(
        make_snapshot(
            now=T0,
            sched_arr=T0 - 60,
            delay_min=0,
            sched_dep=T0 - 10,
        )
    )
    return snapshots


def test_every_number_in_every_synthetic_sentence_is_an_engine_output():
    checked = 0
    for index, snapshot in enumerate(_synthetic_snapshots()):
        memory = {"state": "AT_RISK"} if index % 7 == 0 else None
        decision = evaluate(snapshot, T0, memory)
        ctx = {"platform": observed_leg2_platform(snapshot.leg2.platform)}
        violations = check_explain_numbers(decision, decision.explain, ctx)
        assert violations == [], f"snapshot {index}: {violations}"
        assert len(decision.explain) > 0
        for rec in decision.explain:
            assert isinstance(rec.rule_id, str) and rec.rule_id
            assert math.isfinite(rec.margin)
            assert len(rec.sentence) > 0
            checked += 1
    assert checked > 50


def test_never_uses_guarantee_language_like_you_will_miss():
    for snapshot in _synthetic_snapshots():
        decision = evaluate(snapshot, T0, None)
        for rec in decision.explain:
            lower = rec.sentence.lower()
            assert "you will miss" not in lower
            assert "guarantee" not in lower


def test_state_sentence_percentages_match_the_decision():
    for snapshot in _synthetic_snapshots():
        d = evaluate(snapshot, T0, None)
        state_rec = d.explain[0]
        assert state_rec.rule_id == f"STATE_{d.state}"
        if d.state != "UNKNOWN" and d.state != "MISSED":
            assert f"{_pct(d.p_make)}%" in state_rec.sentence
            assert f"{_pct(d.p_low)}%" in state_rec.sentence


def test_slack_sentence_interpolates_departure_arrival_walk_slack_and_sigma():
    pattern = re.compile(
        r"^Slack = departure (\d\d:\d\d) − expected arrival (\d\d:\d\d) − platform change "
        r"(-?[\d.]+) min = (-?[\d.]+) min; uncertainty sigma (-?[\d.]+) min\.$"
    )
    for snapshot in _synthetic_snapshots():
        d = evaluate(snapshot, T0, None)
        if d.state == "UNKNOWN":
            continue
        rec = next(e for e in d.explain if e.rule_id == "SLACK_ARITHMETIC")
        match = pattern.match(rec.sentence)
        assert match is not None, rec.sentence
        assert match.group(1) == format_ist_clock(d.parts.dep_est)
        assert match.group(2) == format_ist_clock(d.parts.arr_est)
        assert float(match.group(3)) == round_half_up((d.parts.walk / 60) * 10) / 10
        assert float(match.group(4)) == round_half_up((d.slack_sec / 60) * 10) / 10
        assert float(match.group(5)) == round_half_up((d.sigma_sec / 60) * 10) / 10
        assert rec.margin == d.slack_sec


def test_counterfactual_reach_by_is_dep_est_minus_120_and_platform_only_when_observed():
    assert BOARDING_BUFFER_SEC == 120
    arr = parse_ist_iso("2026-12-20T21:24:00+05:30")
    dep = parse_ist_iso("2026-12-20T21:58:00+05:30")
    now = parse_ist_iso("2026-12-20T21:22:00+05:30")
    observed = make_snapshot(
        now=now,
        sched_arr=arr,
        delay_min=0,
        sched_dep=dep,
        observed_age_sec=30,
        leg1_platform={"platform": 1},
        leg2_platform={"platform": 1},
        next_services=[{"trainNo": "20001", "schedDep": dep + 3600}],
    )
    d = evaluate(observed, now, None)
    assert reach_by_time(d.parts.dep_est) == d.parts.dep_est - 120
    cf = next(e for e in d.explain if e.rule_id == "COUNTERFACTUAL")
    assert cf.sentence == (
        f"If you're on platform 1 by {format_ist_clock(d.parts.dep_est - 120)} IST, you make it."
    )
    assert cf.sentence == "If you're on platform 1 by 21:56 IST, you make it."
    assert cf.margin == d.slack_sec - 120

    unknown = evaluate(
        make_snapshot(
            now=T0,
            leg2_platform=None,
            next_services=[{"trainNo": "20001", "schedDep": T0 + 3600}],
        ),
        T0,
        None,
    )
    cf_unknown = next(e for e in unknown.explain if e.rule_id == "COUNTERFACTUAL")
    assert cf_unknown.sentence == (
        f"If you're at the station by {format_ist_clock(unknown.parts.dep_est - 120)} IST, you make it."
    )
    assert check_explain_numbers(unknown, unknown.explain, {"platform": None}) == []

    tentative = evaluate(
        make_snapshot(
            now=T0,
            leg2_platform={"platform": 9, "tentative": True},
            next_services=[{"trainNo": "20001", "schedDep": T0 + 3600}],
        ),
        T0,
        None,
    )
    cf_tentative = next(e for e in tentative.explain if e.rule_id == "COUNTERFACTUAL")
    assert "platform 9" not in cf_tentative.sentence
    assert "at the station by" in cf_tentative.sentence


def test_fog_sentences_carry_only_engine_fog_numbers():
    now = parse_ist_iso("2026-12-20T07:00:00+05:30")
    snapshot = make_snapshot(
        now=now,
        fog=FogObservation(
            airport="VILK",
            visibility_m=250.0,
            temp_c=9.0,
            dew_point_c=8.5,
            observed_at=now,
        ),
        next_services=[{"trainNo": "20003", "schedDep": now + 3600}],
    )
    d = evaluate(snapshot, now, None)
    assert d.parts.fog > 0
    stretch = next(e for e in d.explain if e.rule_id == "FOG_STRETCH")
    assert stretch.sentence == (
        f"Fog risk {_pct(d.parts.fog)}%: the platform change is stretched and "
        f"{int(round_half_up(25 * d.parts.fog))} min is added to the walk."
    )
    if d.parts.fog >= 0.30:
        earlier = next(e for e in d.explain if e.rule_id == "FOG_EARLIER_SERVICE")
        assert f"{_pct(d.parts.fog)}%" in earlier.sentence
        assert earlier.rule_id == "FOG_EARLIER_SERVICE"
    assert check_explain_numbers(d, d.explain, {"platform": 3}) == []


def test_next_service_and_stale_sentences_are_engine_derived():
    snapshot = make_snapshot(
        now=T0,
        next_services=[{"trainNo": "20001", "schedDep": T0 + 3600}],
    )
    d = evaluate(snapshot, T0, None)
    next_rec = next(e for e in d.explain if e.rule_id == "NEXT_SERVICE")
    assert d.next_service is not None
    assert d.next_service.train_no in next_rec.sentence
    assert format_ist_clock(d.next_service.dep) in next_rec.sentence
    assert f"{_pct(d.next_service.p_make)}%" in next_rec.sentence

    stale_snapshot = make_snapshot(
        now=T0,
        sched_arr=T0 - 120,
        delay_min=5,
        sched_dep=T0 + 1800,
        observed_age_sec=1380,
    )
    stale_decision = evaluate(stale_snapshot, T0, {"state": "AT_RISK"})
    hold = next(e for e in stale_decision.explain if e.rule_id == "STALE_HOLD_AT_RISK")
    assert hold.sentence == (
        f"Latest update is {int(round_half_up(stale_decision.parts.stale_sec / 60))} min old: "
        "AT_RISK is held until fresh data arrives."
    )
    assert hold.margin == stale_decision.parts.stale_sec - 600


def test_flags_fabricated_numbers_that_are_not_engine_outputs():
    d = evaluate(make_snapshot(now=T0, delay_min=600), T0, None)
    assert d.state == "AT_RISK"
    tampered = [
        *d.explain,
        ExplainRecord(
            rule_id="TAMPERED",
            margin=0,
            sentence="Connection at risk: 99% chance of making it.",
        ),
    ]
    violations = check_explain_numbers(d, tampered, {"platform": 3})
    assert any(v.rule_id == "TAMPERED" and v.token == "99" for v in violations)


def test_build_explain_is_deterministic_and_allowed_tokens_come_from_decision():
    d = evaluate(make_snapshot(now=T0, delay_min=600), T0, None)
    again = build_explain(d, {"platform": 3})
    assert again == d.explain
    allowed = allowed_number_tokens(d, {"platform": 3})
    assert _pct(d.p_make) in allowed
    assert extract_numbers("If you're on platform 3 by 21:57 IST, you make it.") == ["3", "21", "57"]
    violation = check_explain_numbers(
        d,
        [ExplainRecord(rule_id="X", margin=0, sentence="Slack is 12345 min.")],
        {"platform": 3},
    )
    assert len(violation) == 1
    assert violation[0].token == "12345"
