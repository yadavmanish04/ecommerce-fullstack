import { Link } from 'react-router-dom';
import { usePageTitle } from '../hooks/usePageTitle';

export default function NotFoundPage({
  title = 'Page not found',
  message = 'The page you are looking for does not exist.',
}) {
  usePageTitle(title);

  return (
    <div className="empty">
      <h1>{title}</h1>
      <p className="muted">{message}</p>
      <Link className="btn btn-primary" to="/products">
        Browse products
      </Link>
    </div>
  );
}