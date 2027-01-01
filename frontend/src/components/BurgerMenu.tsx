import { useState, useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useGameStore } from '../store/gameStore';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { useAuth } from '../hooks/useAuth';
import { useRejoin } from '../hooks/useRejoin';
import { hasUnseenNews, markNewsSeen } from '../utils/news';
import PremiumBadge from './PremiumBadge';

// Leaving these pages could cost the player a drawing
const GAME_PAGES = ['/lobby', '/play', '/reveal'];

export default function BurgerMenu() {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const { playerId, roomCode } = useGameStore();
  const { rejoin, rejoining } = useRejoin();
  const { user, isAuthenticated, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState('');
  const menuRef = useFocusTrap(open);

  const showNews = !GAME_PAGES.includes(pathname);
  const showNewsDot = showNews && pathname !== '/nyheder' && hasUnseenNews();

  useEffect(() => {
    if (pathname === '/nyheder') markNewsSeen();
  }, [pathname]);

  const isPremium = isAuthenticated && (user as { isPremium?: boolean } | null)?.isPremium === true;

  // Handle Escape key to close menu
  useEffect(() => {
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && open) {
        setOpen(false);
      }
    };
    window.addEventListener('keydown', handleEscape);
    return () => window.removeEventListener('keydown', handleEscape);
  }, [open]);

  const canRejoin = !!playerId && !!roomCode;

  const handleRejoin = async () => {
    setError('');
    const failure = await rejoin();
    if (failure) setError(failure);
    else setOpen(false);
  };

  const handleLogout = () => {
    logout();
    setOpen(false);
    navigate('/');
  };

  const navigateTo = (path: string) => {
    setOpen(false);
    navigate(path);
  };

  return (
    <div className="fixed top-4 right-4 z-50">
      <button
        onClick={() => setOpen(!open)}
        className="relative w-10 h-10 flex flex-col items-center justify-center gap-1.5 bg-white rounded-[var(--radius-clay-sm)] border-3 border-warm-border hover:bg-cream-dark"
        style={{ boxShadow: '3px 3px 0px var(--color-card-shadow)' }}
        aria-label={showNewsDot ? 'Menu, der er nyheder' : 'Menu'}
      >
        {showNewsDot && (
          <span data-testid="news-dot" className="absolute -top-1.5 -right-1.5 w-3.5 h-3.5 rounded-full bg-coral-dark border-2 border-white" />
        )}
        <span className={`block w-5 h-0.5 bg-warm-dark transition-transform ${open ? 'rotate-45 translate-y-2' : ''}`} />
        <span className={`block w-5 h-0.5 bg-warm-dark transition-opacity ${open ? 'opacity-0' : ''}`} />
        <span className={`block w-5 h-0.5 bg-warm-dark transition-transform ${open ? '-rotate-45 -translate-y-2' : ''}`} />
      </button>

      {open && (
        <div
          ref={menuRef}
          className="absolute right-0 mt-2 w-64 clay-card p-3 space-y-2"
          role="menu"
          aria-label="Navigationsmenu"
        >
          {isAuthenticated && user && (
            <div className="border-b border-warm-border pb-2 mb-2">
              <div className="flex items-center gap-2 text-sm font-medium text-warm-dark px-2 py-1">
                <span>{user.displayName}</span>
                {isPremium && <PremiumBadge variant="small" />}
              </div>
            </div>
          )}

          {canRejoin && (
            <button
              onClick={handleRejoin}
              disabled={rejoining}
              className="clay-btn clay-btn-accent w-full py-2 px-3 text-sm"
            >
              {rejoining ? 'Genopretter...' : `Genopret forbindelse (${roomCode})`}
            </button>
          )}
          {!canRejoin && (
            <p className="text-warm-mid text-sm text-center py-1 font-medium">Ingen aktiv session</p>
          )}
          {error && (
            <p className="text-red-500 text-xs text-center font-medium">{error}</p>
          )}

          <div className="border-t border-warm-border pt-2 mt-2 space-y-1">
            {showNews && (
              <button
                onClick={() => navigateTo('/nyheder')}
                className="w-full flex items-center gap-2 text-left px-3 py-2 text-sm font-medium text-warm-dark hover:bg-cream-light rounded"
              >
                Nyheder
                {showNewsDot && (
                  <>
                    <span data-testid="news-dot" className="w-2.5 h-2.5 rounded-full bg-coral-dark" />
                    <span className="sr-only">(nyt)</span>
                  </>
                )}
              </button>
            )}
            {isAuthenticated ? (
              <>
                <button
                  onClick={() => navigateTo('/premium')}
                  className="w-full text-left px-3 py-2 text-sm font-medium text-warm-dark hover:bg-cream-light rounded"
                >
                  {isPremium ? 'Mit abonnement' : 'Opgrader til Premium'}
                </button>
                <button
                  onClick={handleLogout}
                  className="w-full text-left px-3 py-2 text-sm font-medium text-warm-dark hover:bg-cream-light rounded"
                >
                  Log ud
                </button>
              </>
            ) : (
              <>
                <button
                  onClick={() => navigateTo('/login')}
                  className="w-full text-left px-3 py-2 text-sm font-medium text-warm-dark hover:bg-cream-light rounded"
                >
                  Log ind
                </button>
                <button
                  onClick={() => navigateTo('/register')}
                  className="w-full text-left px-3 py-2 text-sm font-medium text-warm-dark hover:bg-cream-light rounded"
                >
                  Opret konto
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
