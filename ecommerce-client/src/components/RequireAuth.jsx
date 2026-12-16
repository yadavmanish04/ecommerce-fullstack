import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { PageLoader } from './Feedback';
import NotFoundPage from '../pages/NotFoundPage';

export default function RequireAuth({ role }) {
  const { user, status } = useAuth();
  const location = useLocation();

  if (status === 'loading') return <PageLoader />;
  // Login ke baad yahin wapas aane ke liye "from" yaad rakhte hain (router state mein, URL mein nahi)
  if (!user) return <Navigate to="/login" replace state={{ from: location }} />;
  if (role && user.role !== role) {
    return <NotFoundPage title="Access denied" message="You do not have permission to view this page." />;
  }
  return <Outlet />;
}