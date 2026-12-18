import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { ErrorBanner, Field } from '../components/ui';
import { Logo } from '../components/Layout';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Client-side checks mirror the server's zod rules so users get instant feedback. */
function validate(mode, form) {
  const errors = {};
  if (mode === 'register' && form.name.trim().length < 2) errors.name = 'At least 2 characters';
  if (!EMAIL_RE.test(form.email.trim())) errors.email = 'Enter a valid email';
  if (mode === 'register' && form.password.length < 8) errors.password = 'At least 8 characters';
  if (mode === 'login' && !form.password) errors.password = 'Required';
  return errors;
}

export default function AuthPage({ mode }) {
  const { login, register } = useAuth();
  const [form, setForm] = useState({ name: '', email: '', password: '' });
  const [errors, setErrors] = useState({});
  const [serverError, setServerError] = useState(null);
  const [busy, setBusy] = useState(false);
  const isLogin = mode === 'login';

  const update = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  async function onSubmit(e) {
    e.preventDefault();
    const found = validate(mode, form);
    setErrors(found);
    if (Object.keys(found).length) return;
    setBusy(true);
    setServerError(null);
    try {
      if (isLogin) await login({ email: form.email, password: form.password });
      else await register(form);
    } catch (err) {
      setServerError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth">
      <section className="auth__pitch">
        <Logo />
        <h1>
          Your cluster is paying for capacity
          <br />
          <em>it never uses.</em>
        </h1>
        <p>
          KubeTrim compares what each workload <b>reserves</b> with what it <b>actually uses</b>, prices the gap, and
          gives you corrected manifests.
        </p>
        <ul className="auth__facts">
          <li>
            <span className="mono">p95 / p99</span> usage-based CPU & memory requests
          </li>
          <li>
            <span className="mono">OOM</span> and throttling risk detection
          </li>
          <li>
            <span className="mono">FFD</span> bin-packing node simulation
          </li>
          <li>
            <span className="mono">.yaml</span> patches that keep your comments
          </li>
        </ul>
      </section>

      <form className="auth__card card" onSubmit={onSubmit} noValidate>
        <h2>{isLogin ? 'Log in' : 'Create an account'}</h2>
        <ErrorBanner error={serverError} onDismiss={() => setServerError(null)} />
        {!isLogin && (
          <Field label="Name" error={errors.name}>
            <input value={form.name} onChange={update('name')} autoComplete="name" />
          </Field>
        )}
        <Field label="Email" error={errors.email}>
          <input type="email" value={form.email} onChange={update('email')} autoComplete="email" />
        </Field>
        <Field label="Password" error={errors.password} hint={!isLogin ? 'At least 8 characters' : undefined}>
          <input
            type="password"
            value={form.password}
            onChange={update('password')}
            autoComplete={isLogin ? 'current-password' : 'new-password'}
          />
        </Field>
        <button type="submit" className="btn btn--primary btn--block" disabled={busy}>
          {busy ? 'Please wait…' : isLogin ? 'Log in' : 'Create account'}
        </button>
        <p className="muted center">
          {isLogin ? (
            <>
              New here? <Link to="/register">Create an account</Link>
            </>
          ) : (
            <>
              Have an account? <Link to="/login">Log in</Link>
            </>
          )}
        </p>
      </form>
    </div>
  );
}
