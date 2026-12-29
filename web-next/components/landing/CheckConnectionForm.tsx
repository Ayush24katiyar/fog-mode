"use client";

import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { useRouter } from "next/navigation";
import { StationInput } from "./StationAutocomplete";

const TRAIN_RE = /^\d{1,5}$/;
const CODE_RE = /^[A-Z]{2,5}$/;

type FieldKey = "l1" | "f1" | "t1" | "d1" | "l2" | "t2" | "d2";
type FieldErrors = Partial<Record<FieldKey, string>>;

function todayIST(): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const pick = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return `${pick("year")}-${pick("month")}-${pick("day")}`;
}

export function CheckConnectionForm() {
  const router = useRouter();
  const [l1, setL1] = useState("");
  const [f1, setF1] = useState("");
  const [t1, setT1] = useState("");
  const [d1, setD1] = useState("");
  const [l2, setL2] = useState("");
  const [t2, setT2] = useState("");
  const [d2, setD2] = useState("");
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    const today = todayIST();
    setD1((current) => current || today);
    setD2((current) => current || today);
  }, []);

  const clearError = (key: FieldKey) => {
    setFormError(null);
    setErrors((current) => {
      if (!(key in current)) return current;
      const next = { ...current };
      delete next[key];
      return next;
    });
  };

  const onLeg1Date = (value: string) => {
    const previous = d1;
    setD1(value);
    setD2((current) => (!current || current === previous ? value : current));
    clearError("d1");
  };

  const validate = (): FieldErrors => {
    const next: FieldErrors = {};
    if (!TRAIN_RE.test(l1.trim())) next.l1 = "Enter 1–5 digits for the first train number.";
    if (!CODE_RE.test(f1.trim())) next.f1 = "Enter a 2–5 letter station code.";
    if (!CODE_RE.test(t1.trim())) next.t1 = "Enter a 2–5 letter change-station code.";
    if (!d1.trim()) next.d1 = "Pick the date of the first train.";
    if (!TRAIN_RE.test(l2.trim())) next.l2 = "Enter 1–5 digits for the connecting train number.";
    if (!CODE_RE.test(t2.trim())) next.t2 = "Enter a 2–5 letter destination code.";
    if (!d2.trim()) next.d2 = "Pick the date of the connecting train.";
    return next;
  };

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const found = validate();
    if (Object.keys(found).length > 0) {
      setErrors(found);
      setFormError("Some fields need attention — see the messages under the highlighted fields.");
      const firstKey = Object.keys(found)[0];
      document.getElementById(`check-${firstKey}`)?.focus();
      return;
    }
    setErrors({});
    setFormError(null);
    const query = new URLSearchParams({
      l1: l1.trim(),
      f1: f1.trim().toUpperCase(),
      t1: t1.trim().toUpperCase(),
      d1: d1.trim(),
      l2: l2.trim(),
      t2: t2.trim().toUpperCase(),
      d2: d2.trim(),
    });
    router.push(`/trip/?${query.toString()}`);
  };

  return (
    <div className="check-card" id="check">
      <div className="check-card__head">
        <p className="check-card__eyebrow">Live connection check</p>
        <h2 className="check-card__title">Check your connection</h2>
        <p className="check-card__sub">Both trains, the station where you change, and the dates.</p>
      </div>

      <form className="check-form" noValidate onSubmit={onSubmit} aria-label="Check your connection">
        {formError && (
          <p className="check-form-error" role="alert">
            {formError}
          </p>
        )}

        <fieldset className="check-leg">
          <legend className="check-legend">
            <span className="check-legend__num">1</span> First train
          </legend>
          <div className="check-grid">
            <div className={`check-field${errors.l1 ? " check-field--error" : ""}`}>
              <label className="check-label" htmlFor="check-l1">
                Train number
              </label>
              <input
                id="check-l1"
                name="l1"
                className="check-input check-input--num"
                type="text"
                inputMode="numeric"
                autoComplete="off"
                maxLength={5}
                placeholder="12952"
                value={l1}
                aria-invalid={errors.l1 ? true : undefined}
                aria-describedby={errors.l1 ? "check-l1-error" : undefined}
                onChange={(event) => {
                  setL1(event.target.value.replace(/\D/g, "").slice(0, 5));
                  clearError("l1");
                }}
              />
              {errors.l1 && (
                <p className="check-error" id="check-l1-error">
                  {errors.l1}
                </p>
              )}
            </div>

            <div className={`check-field${errors.d1 ? " check-field--error" : ""}`}>
              <label className="check-label" htmlFor="check-d1">
                Date
              </label>
              <input
                id="check-d1"
                name="d1"
                className="check-input"
                type="date"
                value={d1}
                aria-invalid={errors.d1 ? true : undefined}
                aria-describedby={errors.d1 ? "check-d1-error" : undefined}
                onChange={(event) => onLeg1Date(event.target.value)}
              />
              {errors.d1 && (
                <p className="check-error" id="check-d1-error">
                  {errors.d1}
                </p>
              )}
            </div>

            <StationInput
              id="check-f1"
              label="From station"
              value={f1}
              onChange={(value) => {
                setF1(value);
                clearError("f1");
              }}
              placeholder="NDLS"
              hint="Code or name"
              error={errors.f1}
            />

            <StationInput
              id="check-t1"
              label="Change station"
              value={t1}
              onChange={(value) => {
                setT1(value);
                clearError("t1");
              }}
              placeholder="CNB"
              hint="Where leg 1 ends and leg 2 starts"
              error={errors.t1}
            />
          </div>
        </fieldset>

        <fieldset className="check-leg">
          <legend className="check-legend">
            <span className="check-legend__num">2</span> Connecting train
          </legend>
          <div className="check-grid">
            <div className={`check-field${errors.l2 ? " check-field--error" : ""}`}>
              <label className="check-label" htmlFor="check-l2">
                Train number
              </label>
              <input
                id="check-l2"
                name="l2"
                className="check-input check-input--num"
                type="text"
                inputMode="numeric"
                autoComplete="off"
                maxLength={5}
                placeholder="12002"
                value={l2}
                aria-invalid={errors.l2 ? true : undefined}
                aria-describedby={errors.l2 ? "check-l2-error" : undefined}
                onChange={(event) => {
                  setL2(event.target.value.replace(/\D/g, "").slice(0, 5));
                  clearError("l2");
                }}
              />
              {errors.l2 && (
                <p className="check-error" id="check-l2-error">
                  {errors.l2}
                </p>
              )}
            </div>

            <div className={`check-field${errors.d2 ? " check-field--error" : ""}`}>
              <label className="check-label" htmlFor="check-d2">
                Date
              </label>
              <input
                id="check-d2"
                name="d2"
                className="check-input"
                type="date"
                value={d2}
                aria-invalid={errors.d2 ? true : undefined}
                aria-describedby={errors.d2 ? "check-d2-error" : undefined}
                onChange={(event) => {
                  setD2(event.target.value);
                  clearError("d2");
                }}
              />
              {errors.d2 && (
                <p className="check-error" id="check-d2-error">
                  {errors.d2}
                </p>
              )}
            </div>

            <div className="check-field">
              <span className="check-label" id="check-from2-label">
                From (change station)
              </span>
              <div className="check-static" aria-labelledby="check-from2-label">
                <span className="check-static__tag">Locked</span>
                <span className="check-static__code">{t1.trim() || "—"}</span>
              </div>
            </div>

            <StationInput
              id="check-t2"
              label="To station"
              value={t2}
              onChange={(value) => {
                setT2(value);
                clearError("t2");
              }}
              placeholder="BPL"
              hint="Final destination"
              error={errors.t2}
            />
          </div>
        </fieldset>

        <button type="submit" className="check-submit">
          Check my connection <span aria-hidden="true">→</span>
        </button>
        <p className="check-note">Free · No sign-in · Sources shown · Nothing is saved on a server</p>
      </form>
    </div>
  );
}
