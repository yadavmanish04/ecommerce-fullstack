import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useCart } from '../hooks/queries';
import ScrollToTop from './ScrollToTop';
import ThemeToggle from './ThemeToggle';

function CartLink() {
  const cart = useCart(); // login na ho to ye query chalti hi nahi
  const count = cart.data?.itemCount ?? 0;

  return (
    <NavLink
      to="/cart"
      className="cart-link"
      aria-label={count > 0 ? `Cart, ${count} ${count === 1 ? 'item' : 'items'}` : 'Cart'}
    >
      Cart
      {count > 0 && (
        <span className="cart-badge" aria-hidden="true">
          {count}
        </span>
      )}
    </NavLink>
  );
}

const YEAR = new Date().getFullYear(); // page load par ek baar, render mein nahi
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
            {user && <NavLink to="/orders">Orders</NavLink>}
                        {user?.role === 'admin' && <NavLink to="/admin">Admin</NavLink>}
          </nav>

          <div className="header-auth">
            <ThemeToggle /> 
            <CartLink />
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
        <div className="container">© {YEAR} Shop.</div>
      </footer>
    </>
  );
}