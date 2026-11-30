/** Push alerts config. PUSH_API stays empty until the Cloudflare Worker is deployed (see push-worker/DEPLOY.md);
 *  while empty, reminder buttons keep the calendar (.ics) fallback and settings say alerts are coming. */
export const PUSH_API: string = (import.meta.env.VITE_PUSH_API as string | undefined)?.replace(/\/+$/, '') ?? ''
/** VAPID public key (safe to ship). The private half lives only as a Worker secret. */
export const VAPID_PUBLIC = 'BGOH6m_d8rCbazTl0ZdG_QKhoc25gRjjpoGXXYqo9127DWjtKes8R9VKeY9ouP55cL4Zn-gpoRREUpoxNiLuEFA'
