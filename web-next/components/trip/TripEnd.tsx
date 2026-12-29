import Link from "next/link";

interface TripEndProps {
  saved: boolean;
  onForget: () => void;
}

/** End of the record: storage state, forget action and next-step links. */
export function TripEnd({ saved, onForget }: TripEndProps) {
  return (
    <footer className="trip-end">
      <div className="trip-end__left">
        {saved ? (
          <>
            <p className="trip-end__note">This trip is saved in this browser&apos;s recent list.</p>
            <button type="button" className="trip-end__forget" onClick={onForget}>
              Forget this trip
            </button>
          </>
        ) : (
          <Link className="trip-end__link" href="/">
            New connection
          </Link>
        )}
      </div>
      <div className="trip-end__right">
        <Link className="trip-end__link" href="/">
          Check another connection
        </Link>
        <span className="trip-end__sep" aria-hidden="true">
          ·
        </span>
        <Link className="trip-end__link" href="/how-it-works/">
          How it works →
        </Link>
      </div>
    </footer>
  );
}
