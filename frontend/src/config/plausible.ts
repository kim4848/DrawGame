/**
 * Plausible Analytics initialization
 * Dynamically loads Plausible script if configured via environment variables
 */

export function initializePlausible(): void {
  const domain = import.meta.env.VITE_PLAUSIBLE_DOMAIN;
  const apiHost = import.meta.env.VITE_PLAUSIBLE_API_HOST || 'https://plausible.io';

  // Skip if domain not configured
  if (!domain) {
    console.info('Plausible Analytics not configured (VITE_PLAUSIBLE_DOMAIN not set)');
    return;
  }

  try {
    // Create and inject Plausible script
    const script = document.createElement('script');
    script.defer = true;
    script.dataset.domain = domain;
    script.dataset.api = `${apiHost}/api/event`;
    script.src = `${apiHost}/js/script.js`;

    // Append to document head
    document.head.appendChild(script);

    console.info(`Plausible Analytics initialized for domain: ${domain}`);
  } catch (error) {
    console.error('Failed to initialize Plausible Analytics:', error);
  }
}
