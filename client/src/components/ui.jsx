import { STATUS_META } from '../utils/format';

export function Spinner({ label = 'Loading' }) {
  return (
    <div className="spinner" role="status">
      <span className="spinner__dot" />
      <span>{label}…</span>
    </div>
  );
}

export function ErrorBanner({ error, onDismiss }) {
  if (!error) return null;
  const details = Array.isArray(error.details) ? error.details : error.details?.errors || error.details?.warnings;
  return (
    <div className="banner banner--error" role="alert">
      <div>
        <strong>{error.message}</strong>
        {Array.isArray(details) && details.length > 0 && (
          <ul>
            {details.slice(0, 6).map((d, i) => (
              <li key={i}>{typeof d === 'string' ? d : `${d.field}: ${d.message}`}</li>
            ))}
          </ul>
        )}
      </div>
      {onDismiss && (
        <button type="button" className="link" onClick={onDismiss} aria-label="Dismiss">
          ✕
        </button>
      )}
    </div>
  );
}

export function Notice({ tone = 'info', children }) {
  return (
    <div className={`banner banner--${tone}`}>
      <div>{children}</div>
    </div>
  );
}

export function EmptyState({ title, children, action }) {
  return (
    <div className="empty">
      <div className="empty__glyph" aria-hidden>
        <span />
      </div>
      <h3>{title}</h3>
      {children && <p>{children}</p>}
      {action}
    </div>
  );
}

export function StatusBadge({ status }) {
  const meta = STATUS_META[status] || { label: status, tone: 'ghost' };
  return (
    <span className={`badge badge--${meta.tone}`} title={meta.hint}>
      {meta.label}
    </span>
  );
}

export function Kpi({ label, value, sub, tone }) {
  return (
    <div className={`kpi ${tone ? `kpi--${tone}` : ''}`}>
      <div className="kpi__label">{label}</div>
      <div className="kpi__value">{value}</div>
      {sub && <div className="kpi__sub">{sub}</div>}
    </div>
  );
}

export function Field({ label, error, children, hint }) {
  return (
    <label className={`field ${error ? 'field--error' : ''}`}>
      <span className="field__label">{label}</span>
      {children}
      {hint && !error && <span className="field__hint">{hint}</span>}
      {error && <span className="field__error">{error}</span>}
    </label>
  );
}
