import { defineConfig, devices } from '@playwright/test';

// Game logic is the same in every browser, so the full suite only runs in Chromium.
// The mobile profiles run the layout, drawing and basic game flow tests.
const mobileTests = ['mobile-responsiveness.spec.ts', 'color-picker.spec.ts', 'game-flow.spec.ts', 'draw-dot.spec.ts', 'saved-drawing.spec.ts'];

// Choose other ports to run the tests from several working copies at the same time.
const backendUrl = `http://localhost:${process.env.BACKEND_PORT || '5050'}`;
const e2ePort = process.env.E2E_PORT || '8084';
const e2eUrl = `http://localhost:${e2ePort}`;

export default defineConfig({
  testDir: './e2e',
  timeout: 60000,
  retries: 0,
  use: {
    baseURL: e2eUrl,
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
      command: `cd ../backend/Hearsay.Api && dotnet run --urls ${backendUrl}`,
      url: `${backendUrl}/health`,
      reuseExistingServer: true,
      timeout: 120000,
    },
    {
      command: `npx vite --port ${e2ePort} --strictPort`,
      url: e2eUrl,
      reuseExistingServer: true,
      timeout: 15000,
      env: { VITE_ADSENSE_CLIENT_ID: '' },
    },
  ],
});
