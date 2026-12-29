"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { KeyboardEvent } from "react";

export type StationRow = [code: string, name: string, state: string];

let stationsPromise: Promise<StationRow[]> | null = null;

/** Loads the static station list once per page; on failure resolves to an empty list (free-text fallback). */
function loadStations(): Promise<StationRow[]> {
  if (!stationsPromise) {
    stationsPromise = fetch("/stations.json")
      .then((response) => {
        if (!response.ok) throw new Error("station list unavailable");
        return response.json() as Promise<unknown>;
      })
      .then((data) =>
        Array.isArray(data)
          ? data.filter(
              (row): row is StationRow =>
                Array.isArray(row) && typeof row[0] === "string" && typeof row[1] === "string"
            )
          : []
      )
      .catch(() => []);
  }
  return stationsPromise;
}

function optionLabel(row: StationRow): string {
  const [code, name, state] = row;
  return state ? `${code} — ${name}, ${state}` : `${code} — ${name}`;
}

export interface StationInputProps {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  hint?: string;
  error?: string;
  disabled?: boolean;
}

/**
 * Station code combobox. Matches code prefix or name substring, fills the code on
 * selection, and falls back to plain free-text if /stations.json cannot load.
 */
export function StationInput({
  id,
  label,
  value,
  onChange,
  placeholder,
  hint,
  error,
  disabled,
}: StationInputProps) {
  const listId = useId();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [stations, setStations] = useState<StationRow[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);

  const ensureLoaded = () => {
    if (loaded) return;
    void loadStations().then((rows) => {
      setStations(rows);
      setLoaded(true);
    });
  };

  useEffect(() => {
    if (disabled) setOpen(false);
  }, [disabled]);

  const options = useMemo(() => {
    const query = value.trim().toUpperCase();
    if (!query || stations.length === 0) return [];
    const codeMatches: StationRow[] = [];
    const nameMatches: StationRow[] = [];
    for (const row of stations) {
      if (row[0].startsWith(query)) codeMatches.push(row);
      else if (row[1].toUpperCase().includes(query)) nameMatches.push(row);
      if (codeMatches.length >= 8) break;
    }
    return [...codeMatches, ...nameMatches].slice(0, 10);
  }, [stations, value]);

  const showList = open && options.length > 0;
  const activeIndex = active >= 0 && active < options.length ? active : -1;
  const errorId = error ? `${id}-error` : undefined;
  const hintId = hint ? `${id}-hint` : undefined;
  const describedBy = [errorId, hintId].filter(Boolean).join(" ") || undefined;

  const choose = (row: StationRow) => {
    onChange(row[0]);
    setOpen(false);
    setActive(-1);
    inputRef.current?.focus();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      ensureLoaded();
      if (!showList) {
        setOpen(true);
        setActive(options.length > 0 ? 0 : -1);
      } else {
        setActive((current) => (current + 1) % options.length);
      }
      return;
    }
    if (event.key === "ArrowUp") {
      if (!showList) return;
      event.preventDefault();
      setActive((current) => (current <= 0 ? options.length - 1 : current - 1));
      return;
    }
    if (event.key === "Enter") {
      if (showList) {
        event.preventDefault();
        choose(options[activeIndex >= 0 ? activeIndex : 0]);
      }
      return;
    }
    if (event.key === "Escape") {
      if (showList) {
        event.preventDefault();
        setOpen(false);
        setActive(-1);
      }
      return;
    }
    if (event.key === "Tab") {
      setOpen(false);
      setActive(-1);
    }
  };

  return (
    <div className={`check-field${error ? " check-field--error" : ""}`}>
      <label className="check-label" htmlFor={id}>
        {label}
      </label>
      <div className="station">
        <input
          ref={inputRef}
          id={id}
          name={id}
          className="check-input check-input--code"
          type="text"
          role="combobox"
          aria-expanded={showList}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={showList && activeIndex >= 0 ? `${listId}-opt-${activeIndex}` : undefined}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          placeholder={placeholder}
          value={value}
          disabled={disabled}
          onChange={(event) => {
            onChange(event.target.value.toUpperCase());
            ensureLoaded();
            setOpen(true);
            setActive(-1);
          }}
          onFocus={() => {
            ensureLoaded();
            if (options.length > 0) setOpen(true);
          }}
          onBlur={() => {
            setOpen(false);
            setActive(-1);
          }}
          onKeyDown={onKeyDown}
        />
        {showList && (
          <ul className="station-list" id={listId} role="listbox" aria-label={`${label} suggestions`}>
            {options.map((row, index) => (
              <li
                key={row[0]}
                id={`${listId}-opt-${index}`}
                role="option"
                aria-selected={index === activeIndex}
                className={`station-option${index === activeIndex ? " station-option--active" : ""}`}
                onMouseDown={(event) => event.preventDefault()}
                onMouseEnter={() => setActive(index)}
                onClick={() => choose(row)}
              >
                <span className="station-option__code">{row[0]}</span>
                <span className="station-option__name">
                  {row[1]}
                  {row[2] ? `, ${row[2]}` : ""}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
      {hint && !error && (
        <p className="check-hint" id={hintId}>
          {hint}
        </p>
      )}
      {error && (
        <p className="check-error" id={errorId}>
          {error}
        </p>
      )}
    </div>
  );
}

export { optionLabel };
