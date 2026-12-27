import path from 'node:path';

import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    fsModuleCachePath: path.resolve(
      import.meta.dirname,
      'node_modules/.vitest-cache'
    ),
    environment: 'jsdom',
    include: ['src/**/*.test.{ts,tsx}'],
  },
});
