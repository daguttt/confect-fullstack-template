import { cleanup } from '@testing-library/react';
import { afterAll, afterEach } from 'vitest';

import { toast } from './components/ui/sonner';

const SONNER_REMOVAL_DELAY_MS = 200;

/** Call at module scope in a test file that renders a `<Toaster />`, in place of its own `cleanup()`. */
export function installToasterCleanup(): void {
  afterEach(() => {
    cleanup();
    toast.dismiss();
  });

  afterAll(async () => {
    // oxlint-disable-next-line effecttsgo/new-promise, effecttsgo/global-timers -- Sonner's removal timers survive an unmount and throw once jsdom is gone.
    await new Promise((resolve) =>
      setTimeout(resolve, SONNER_REMOVAL_DELAY_MS)
    );
  });
}
