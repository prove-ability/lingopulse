export interface Env {
  DATABASE_URL: string;
  CDN_BASE_URL?: string;
  DASHBOARD_URL?: string;
  ADMIN_BOOTSTRAP_TOKEN?: string;
  AUTH_SESSION_SECRET?: string;
  EDIT_SESSION_SECRET?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  GEMINI_API_KEY?: string;
  OPENAI_API_KEY?: string;
  BUNDLES: R2Bucket;
}
