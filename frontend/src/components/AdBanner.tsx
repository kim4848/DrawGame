import { useEffect, useState } from 'react';
import { usePremium } from '../hooks/usePremium';

interface AdBannerProps {
  /**
   * Ad slot ID from Google AdSense
   */
  slot?: string;
  /**
   * Format: 'auto', 'rectangle', 'vertical', 'horizontal'
   */
  format?: string;
}

/**
 * AdBanner component that lazy-loads Google AdSense ads
 * Only loads for free tier users (!isPremium)
 *
 * Desktop: 728x90 leaderboard banner
 * Mobile: 320x50 mobile banner
 */
export default function AdBanner({ slot, format = 'auto' }: AdBannerProps) {
  const { isPremium, loading } = usePremium();
  const [scriptLoaded, setScriptLoaded] = useState(false);

  // Conditional script loading - only for free users (bundle-conditional pattern)
  useEffect(() => {
    // Don't load for premium users or during loading state
    if (loading || isPremium) return;

    // Without a client ID no ad is shown, so don't contact Google
    const clientId = import.meta.env.VITE_ADSENSE_CLIENT_ID;
    if (!clientId) return;

    // Check if script already exists
    if (document.querySelector('script[src*="adsbygoogle"]')) {
      queueMicrotask(() => setScriptLoaded(true));
      return;
    }

    // Lazy load AdSense script after hydration (bundle-defer-third-party pattern)
    if (typeof window !== 'undefined') {
      const script = document.createElement('script');
      script.src = 'https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js';
      script.async = true; // Non-blocking load (rendering-script-defer-async pattern)
      script.crossOrigin = 'anonymous';

      script.setAttribute('data-ad-client', clientId);

      script.onload = () => setScriptLoaded(true);
      script.onerror = () => {
        console.warn('Failed to load AdSense script');
        setScriptLoaded(false);
      };

      document.head.appendChild(script);

      return () => {
        // Cleanup: remove script if component unmounts
        if (script.parentNode) {
          script.parentNode.removeChild(script);
        }
      };
    }
  }, [isPremium, loading]);

  // Initialize ad after script loads
  useEffect(() => {
    if (scriptLoaded && !isPremium && typeof window !== 'undefined') {
      try {
        // @ts-expect-error - adsbygoogle is injected by Google's script
        (window.adsbygoogle = window.adsbygoogle || []).push({});
      } catch (err) {
        console.warn('AdSense push failed:', err);
      }
    }
  }, [scriptLoaded, isPremium]);

  // Don't render for premium users
  if (loading || isPremium) {
    return null;
  }

  const clientId = import.meta.env.VITE_ADSENSE_CLIENT_ID;

  // Don't render if no client ID configured
  if (!clientId) {
    return null;
  }

  return (
    <div className="w-full flex justify-center my-4">
      {/* Responsive container */}
      <div className="max-w-full overflow-hidden">
        {/* Desktop: 728x90 leaderboard */}
        <ins
          className="adsbygoogle hidden sm:block"
          style={{ display: 'block' }}
          data-ad-client={clientId}
          data-ad-slot={slot}
          data-ad-format={format}
          data-full-width-responsive="true"
        />
        {/* Mobile: 320x50 banner */}
        <ins
          className="adsbygoogle block sm:hidden"
          style={{ display: 'block' }}
          data-ad-client={clientId}
          data-ad-slot={slot}
          data-ad-format={format}
          data-full-width-responsive="true"
        />
      </div>
    </div>
  );
}
