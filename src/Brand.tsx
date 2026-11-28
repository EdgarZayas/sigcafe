export function Brand({ full = false }: { full?: boolean }) {
  return (
    <div
      className={full ? "brand-logo brand-logo--full" : "brand-logo"}
      role="img"
      aria-label="SIGCafe"
    >
      <span className="brand-logo__symbol" aria-hidden="true" />
      {full && <span className="brand-logo__wordmark" aria-hidden="true" />}
    </div>
  );
}
