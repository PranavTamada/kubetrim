import { Link, Outlet } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

export function Logo() {
  return (
    <span className="logo">
      <svg viewBox="0 0 32 32" width="26" height="26" aria-hidden>
        <rect
          x="3"
          y="3"
          width="26"
          height="26"
          rx="4"
          fill="none"
          stroke="currentColor"
          strokeOpacity=".35"
          strokeWidth="2"
          strokeDasharray="4 3"
        />
        <rect x="10" y="10" width="12" height="12" rx="2" fill="var(--accent)" />
      </svg>
      <span>
        Kube<b>Trim</b>
      </span>
    </span>
  );
}

export default function Layout() {
  const { user, logout } = useAuth();
  return (
    <div className="shell">
      <header className="topbar">
        <Link to="/" className="topbar__brand">
          <Logo />
        </Link>
        <nav className="topbar__nav">
          <Link to="/">Clusters</Link>
        </nav>
        <div className="topbar__user">
          <span className="muted">{user?.email}</span>
          <button type="button" className="btn btn--ghost btn--sm" onClick={logout}>
            Log out
          </button>
        </div>
      </header>
      <main className="page">
        <Outlet />
      </main>
    </div>
  );
}
