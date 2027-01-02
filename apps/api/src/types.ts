export interface Env {
  DATABASE_URL: string;
  CDN_BASE_URL?: string;
  DASHBOARD_URL?: string;
  SLACK_APP_ID?: string;
  SLACK_SIGNING_SECRET?: string;
  ADMIN_BOOTSTRAP_TOKEN?: string;
  AUTH_SESSION_SECRET?: string;
  EDIT_SESSION_SECRET?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  GEMINI_API_KEY?: string;
  OPENAI_API_KEY?: string;
  SESSION_RESTORE_LIMITER: RateLimit;
  BUNDLES: R2Bucket;
}
