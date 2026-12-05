/**
 * STUB — owned by the ALERT module (ALERT-03). Sends the daily digest to every user whose
 * `digestTime` has just passed and who has not received today's digest yet.
 */
export async function runDigestIfDue(_now: Date = new Date()): Promise<{ sent: number }> {
  return { sent: 0 }
}
