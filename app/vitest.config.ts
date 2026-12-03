import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    testTimeout: 30000,
    hookTimeout: 60000,
    // One file at a time: with TEST_DATABASE_URL every file shares one real PostgreSQL database.
    fileParallelism: false,
  },
});
