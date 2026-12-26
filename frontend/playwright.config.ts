import { defineConfig, devices } from '@playwright/test';

// Game logic is the same in every browser, so the full suite only runs in Chromium.
// The mobile profiles run the layout, drawing and basic game flow tests.
const mobileTests = ['mobile-responsiveness.spec.ts', 'color-picker.spec.ts', 'game-flow.spec.ts'];

export default defineConfig({
  testDir: './e2e',
  timeout: 60000,
  retries: 0,
  use: {
    baseURL: 'http://localhost:8084',
    headless: true,
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'chromium', use: { browserName: 'chromium' } },
    { name: 'iphone-12-pro', testMatch: mobileTests, use: { ...devices['iPhone 12 Pro'] } },
    { name: 'iphone-se', testMatch: mobileTests, use: { ...devices['iPhone SE'] } },
    { name: 'pixel-5', testMatch: mobileTests, use: { ...devices['Pixel 5'] } },
  ],
  webServer: [
    {
      command: 'cd ../backend/Hearsay.Api && dotnet run --urls http://localhost:5050',
      url: 'http://localhost:5050/health',
      reuseExistingServer: true,
      timeout: 120000,
    },
    {
      command: 'npx vite --port 8084 --strictPort',
      url: 'http://localhost:8084',
      reuseExistingServer: true,
      timeout: 15000,
      env: { VITE_API_PROXY: 'http://localhost:5050', VITE_ADSENSE_CLIENT_ID: '' },
    },
  ],
});
