import { useAuth } from '../context/AuthContext';
import { usePageTitle } from '../hooks/usePageTitle';
import { formatDate } from '../lib/format';

export default function AccountPage() {
  usePageTitle('My account');
  const { user } = useAuth();

  return (
    <div className="card auth-card">
      <h1>My account</h1>
      <dl className="profile">
        <dt>Name</dt>
        <dd>{user.name}</dd>
        <dt>Email</dt>
        <dd>{user.email}</dd>
        <dt>Role</dt>
        <dd>{user.role}</dd>
        <dt>Member since</dt>
        <dd>{formatDate(user.createdAt)}</dd>
      </dl>
      <p className="muted small">Orders and order history arrive in Phase 10B.</p>
    </div>
  );
}