// Private Vercel Schedule handler (`*/15 * * * *`).
// Triggered exclusively via Vercel Schedules (`schedule/v1beta`), never publicly routable.

import { handleSchedule } from '@vercel/schedules';
import { runScheduledBackgroundSync } from './_shared/backgroundSync.js';

export const POST = handleSchedule(async (metadata) => {
  try {
    const res = await runScheduledBackgroundSync(metadata);
    console.log('[background-sync]', metadata?.executionId, JSON.stringify(res));
  } catch (err) {
    console.error('[background-sync] failed:', err);
    throw err;
  }
});
