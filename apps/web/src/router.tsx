import {
  createRootRoute,
  createRoute,
  createRouter,
  Link,
  Outlet,
  useLocation,
} from '@tanstack/react-router';
import { BarChart3, HandCoins, LayoutDashboard } from 'lucide-react';
import App from './App';
import { LoansPage } from './LoansPage';

function NavigationShell() {
  const { pathname } = useLocation();
  return (
    <>
      <div className="border-b border-[#d9e0d8] bg-[#f8faf6] px-5 py-3 lg:px-10">
        <nav aria-label="Visualização" className="mx-auto flex max-w-[1400px] flex-wrap gap-2">
          <Link to="/" className={`nav-pill ${pathname === '/' ? 'nav-pill-active' : ''}`}>
            <LayoutDashboard size={15} />
            Resumo
          </Link>
          <Link
            to="/graficos"
            className={`nav-pill ${pathname === '/graficos' ? 'nav-pill-active' : ''}`}
          >
            <BarChart3 size={15} />
            Gráficos
          </Link>
          <Link
            to="/emprestimos"
            className={`nav-pill ${pathname === '/emprestimos' ? 'nav-pill-active' : ''}`}
          >
            <HandCoins size={15} />
            Empréstimos
          </Link>
        </nav>
      </div>
      <Outlet />
    </>
  );
}

const rootRoute = createRootRoute({ component: NavigationShell });
const indexRoute = createRoute({ getParentRoute: () => rootRoute, path: '/', component: App });
const chartsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/graficos',
  component: App,
});
const loansRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/emprestimos',
  component: LoansPage,
});
export const routeTree = rootRoute.addChildren([indexRoute, chartsRoute, loansRoute]);
export const router = createRouter({ routeTree });

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}
