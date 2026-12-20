import { defineConfig } from 'vitest/config';

// `npm test` runs tests/unit. `npm run audit` checks the language of licensed forecasts if they have been built.
export default defineConfig({ test: { include: ['tests/{unit,audit}/**/*.test.{ts,tsx}'] } });
