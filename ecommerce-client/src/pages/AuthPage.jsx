import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Link, Navigate, useLocation } from 'react-router-dom';
import Field from '../components/Field';
import { useAuth } from '../context/AuthContext';
import { usePageTitle } from '../hooks/usePageTitle';
import { fieldErrorsFrom, validateAuth } from '../lib/validation';
import GoogleButton from '../components/GoogleButton';

const COPY = {
  login: {
    title: 'Log in',
    submit: 'Log in',
    switchText: "Don't have an account?",
    switchLabel: 'Sign up',
    switchTo: '/signup',
  },
  signup: {
    title: 'Create your account',
    submit: 'Create account',
    switchText: 'Already have an account?',
    switchLabel: 'Log in',
    switchTo: '/login',
  },
};

export default function AuthPage({ mode }) {
  const isLogin = mode === 'login';
  const copy = COPY[mode];
  usePageTitle(copy.title);

const { user, login, signup, googleLogin } = useAuth();
  const location = useLocation();
  const [values, setValues] = useState({ name: '', email: '', password: '' });
  const [clientErrors, setClientErrors] = useState({});

 const mutation = useMutation({
  mutationFn: (v) => {
    if (v.credential) return googleLogin({ credential: v.credential });
    return isLogin ? login({ email: v.email, password: v.password }) : signup(v);
  },
});

  // Login ho chuka hai (ya abhi hua): jahan se aaye the wahan wapas
  if (user) {
    const from = location.state?.from;
    const target = from ? `${from.pathname}${from.search ?? ''}${from.hash ?? ''}` : '/';
    return <Navigate to={target} replace />;
  }

  const error = mutation.error;
  const serverErrors = fieldErrorsFrom(error);
  if (!isLogin && error?.status === 409) {
    serverErrors.email = 'An account with this email already exists. Try logging in.';
  }
  const errors = { ...serverErrors, ...clientErrors };
  const showFormError = error && Object.keys(serverErrors).length === 0;

  function handleChange(e) {
    const { name, value } = e.target;
    setValues((prev) => ({ ...prev, [name]: value }));
    setClientErrors((prev) => (prev[name] ? { ...prev, [name]: undefined } : prev));
    if (mutation.isError) mutation.reset(); // likhna shuru kiya: purani server error hata do
  }

  function handleSubmit(e) {
    e.preventDefault();
    const found = validateAuth(values, mode);
    setClientErrors(found);
    if (Object.keys(found).length > 0) return;

    mutation.mutate({
      name: values.name.trim(),
      email: values.email.trim(),
      password: values.password,
    });
  }

  return (
    <div className="card auth-card">
      <h1>{copy.title}</h1>
      <p className="muted">{isLogin ? 'Welcome back. Log in to continue.' : 'It takes less than a minute.'}</p>

      <form onSubmit={handleSubmit} noValidate>
        {!isLogin && (
          <Field
            id="name"
            name="name"
            label="Name"
            autoComplete="name"
            maxLength={50}
            value={values.name}
            onChange={handleChange}
            error={errors.name}
          />
        )}
        <Field
          id="email"
          name="email"
          type="email"
          label="Email"
          autoComplete="email"
          value={values.email}
          onChange={handleChange}
          error={errors.email}
        />
        <Field
          id="password"
          name="password"
          type="password"
          label="Password"
          autoComplete={isLogin ? 'current-password' : 'new-password'}
          hint={isLogin ? undefined : 'At least 8 characters'}
          value={values.password}
          onChange={handleChange}
          error={errors.password}
        />

        {showFormError && (
          <p className="error form-error" role="alert">
            {error.message}
            {error.status === 429 && error.retryAfter ? ` Try again in ${error.retryAfter} seconds.` : ''}
            {error.requestId && <span className="muted small"> (ref: {error.requestId})</span>}
          </p>
        )}

        <button className="btn btn-primary btn-block" disabled={mutation.isPending}>
          {mutation.isPending ? 'Please wait…' : copy.submit}
        </button>
      </form>

      <GoogleButton onCredential={(credential) => mutation.mutate({ credential })} />
        {isLogin && <p className="switch"><Link to="/forgot-password">Forgot password?</Link></p>}

      <p className="switch">
        {copy.switchText}{' '}
        <Link to={copy.switchTo} state={location.state}>
          {copy.switchLabel}
        </Link>
      </p>
    </div>
  );
}