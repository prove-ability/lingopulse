export interface Env {
  DATABASE_URL: string;
  CDN_BASE_URL?: string;
  ADMIN_BOOTSTRAP_TOKEN?: string;
  AUTH_SESSION_SECRET?: string;
  EDIT_SESSION_SECRET?: string;
  GEMINI_API_KEY?: string;
  OPENAI_API_KEY?: string;
  BUNDLES: R2Bucket;
}
