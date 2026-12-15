/**
 * Client-side Hash Router for Personal PA SPA.
 */
import { ROUTES } from './utils/constants.js';
import { setActiveNavRoute } from './ui/navigation.js';

class Router {
  constructor() {
    this.handlers = new Map();
    this.currentRoute = 'overview';
    this.currentParams = {};
  }

  register(route, handler) {
    this.handlers.set(route, handler);
  }

  parseHash() {
    const raw = window.location.hash.replace(/^#\/?/, '').trim();
    if (!raw) return { route: 'overview', params: {} };
    const [pathPart, queryPart] = raw.split('?');
    const route = ROUTES[pathPart] ? pathPart : 'overview';
    const params = {};
    if (queryPart) {
      for (const [k, v] of new URLSearchParams(queryPart)) {
        params[k] = v;
      }
    }
    return { route, params };
  }

  navigate(route, params = {}) {
    const qs = new URLSearchParams(params).toString();
    const targetHash = `#/${route}${qs ? `?${qs}` : ''}`;
    if (window.location.hash === targetHash) {
      this.render();
    } else {
      window.location.hash = targetHash;
    }
  }

  async render() {
    const prevRoute = this.currentRoute;
    const { route, params } = this.parseHash();
    if (prevRoute && prevRoute !== route) {
      window.dispatchEvent(new CustomEvent('route:leaving', { detail: { route: prevRoute, nextRoute: route } }));
      if (typeof window.scrollTo === 'function') window.scrollTo(0, 0);
    }
    this.currentRoute = route;
    this.currentParams = params;
    setActiveNavRoute(route, ROUTES[route] || ROUTES.overview, params);

    const container = document.getElementById('main-content');
    const handler = this.handlers.get(route);
    if (handler && container) {
      let skeletonTimer = null;
      let settled = false;
      try {
        skeletonTimer = setTimeout(() => {
          if (settled || this.currentRoute !== route) return;
          container.innerHTML = '';
          const wrap = document.createElement('div');
          wrap.className = 'loading-skeleton-shell';
          wrap.setAttribute('aria-busy', 'true');
          wrap.innerHTML = '<div class="skeleton skeleton-title"></div><div class="skeleton-grid"><div class="skeleton skeleton-card"></div><div class="skeleton skeleton-card"></div><div class="skeleton skeleton-card"></div></div>';
          container.appendChild(wrap);
        }, 120);
        await handler(container, params);
        settled = true;
        clearTimeout(skeletonTimer);
        container.classList.remove('route-enter');
        requestAnimationFrame(() => {
          container.classList.add('route-enter');
        });
      } catch (err) {
        settled = true;
        clearTimeout(skeletonTimer);
        console.error(`Route render error (${route}):`, err);
        container.textContent = `Unable to render ${route}: ${err.message}`;
      }
    }
  }

  start() {
    window.addEventListener('hashchange', () => this.render());
    this.render();
  }
}

export const router = new Router();
