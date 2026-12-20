export function Trouble({ what, error, retry }: { what: string; error: Error; retry: () => void }) {
  return (
    <div className="trouble" role="alert">
      <h1>{what}</h1>
      <p>
        Check the connection, then try again. If it keeps failing, the data files may be missing: see &ldquo;Try it&rdquo; in the
        README.
        <span className="quiet"> ({error.message})</span>
      </p>
      <button type="button" className="action" onClick={retry}>
        Try again
      </button>
    </div>
  );
}
