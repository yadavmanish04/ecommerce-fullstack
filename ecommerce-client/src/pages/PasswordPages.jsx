import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import Field from '../components/Field';
import { api } from '../lib/api';

function PasswordForm({ title, label, type, submit, send }) {
  const [value, setValue] = useState('');
  const mutation = useMutation({ mutationFn: send });

  return (
    <div className="card auth-card">
      <h1>{title}</h1>
      {mutation.isSuccess ? (
        <p role="status">{mutation.data.message}</p>
      ) : (
        <form onSubmit={(e) => { e.preventDefault(); mutation.mutate(value); }}>
          <Field id={type} name={type} type={type} label={label} value={value}
            required minLength={type === 'password' ? 8 : undefined}
            onChange={(e) => setValue(e.target.value)} />
          {mutation.isError && <p className="error" role="alert">{mutation.error.message}</p>}
          <button className="btn btn-primary btn-block" disabled={mutation.isPending}>{submit}</button>
        </form>
      )}
      <p className="switch"><Link to="/login">Back to login</Link></p>
    </div>
  );
}

export function ForgotPasswordPage() {
  return <PasswordForm title="Forgot password" label="Email" type="email" submit="Send reset link"
    send={(email) => api.forgotPassword({ email })} />;
}

export function ResetPasswordPage() {
  const [params] = useSearchParams();
  return <PasswordForm title="Set a new password" label="New password" type="password" submit="Update password"
    send={(password) => api.resetPassword({ token: params.get('token') ?? '', password })} />;
}