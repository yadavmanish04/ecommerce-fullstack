import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import ScrollToTop from './ScrollToTop';

export default function Layout() {
  const { user, status, logout } = useAuth();
  const navigate = useNavigate();

  function handleLogout() {
    logout();
    navigate('/');
  }

  return (
    <>
      <ScrollToTop />
      <a className="skip-link" href="#main">
        Skip to content
      </a>

      <header className="site-header">
        <div className="container header-inner">
          <Link to="/" className="brand">
            Shop
          </Link>

          <nav className="nav" aria-label="Main">
            <NavLink to="/products">Products</NavLink>
          </nav>

          <div className="header-auth">
            {status === 'loading' ? null : user ? (
              <>
                <NavLink to="/account" className="user-link">
                  {user.name}
                </NavLink>
                <button className="btn btn-secondary btn-sm" onClick={handleLogout}>
                  Logout
                </button>
              </>
            ) : (
              <>
                <NavLink to="/login">Login</NavLink>
                <Link to="/signup" className="btn btn-primary btn-sm">
                  Sign up
                </Link>
              </>
            )}
          </div>
        </div>
      </header>

      <main id="main" className="container main" tabIndex={-1}>
        <Outlet />
      </main>

      <footer className="site-footer">
        <div className="container">© {new Date().getFullYear()} Shop. A learning project.</div>
      </footer>
    </>
  );
}