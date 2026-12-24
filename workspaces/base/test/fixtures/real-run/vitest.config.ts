import { defineLeyyoConfig } from '../../../../../vitest.shared.ts';

// Only for test-t181, which runs the broken suite in a Vitest of its own.
export default defineLeyyoConfig({
  include: ['workspaces/base/test/fixtures/real-run/broken.suite.ts'],
  coverage: [],
});
