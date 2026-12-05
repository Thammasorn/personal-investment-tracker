/**
 * STUB — owned by the ALERT module. Delivers a stored notification to push / email according
 * to the user's channel preferences, quiet hours and digest settings (ALERT-02/03/04).
 * Contract: must never throw for delivery problems (log instead).
 */
export async function dispatchNotification(_userId: string, _notificationId: string): Promise<void> {
  // in-app only until the ALERT module implements delivery
}
