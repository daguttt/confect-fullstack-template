import { defineConfig } from 'vitest/config';

// Runs `wireContract.generate.ts`, which writes the wire contract instead of
// testing anything. CI copies this file and the generator onto the base branch.
export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/confect/wireContract.generate.ts'],
    // Generating imports every function module, which takes about 4 s on a
    // 2-vCPU CI runner, too close to Vitest's 5 s default.
    testTimeout: 60_000,
    // Function modules read these at load time.
    env: {
      WORKOS_CLIENT_ID: 'client_test',
      WORKOS_API_KEY: 'sk_test',
      WORKOS_WEBHOOK_SECRET: 'whsec_test',
    },
  },
});
