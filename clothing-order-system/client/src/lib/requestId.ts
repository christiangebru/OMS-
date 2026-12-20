/** One-time ID for a save, so the server can tell a retry from a new one. */
export const newRequestId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
