export interface Env {
  DATABASE_URL: string;
  CDN_BASE_URL?: string;
  ADMIN_BOOTSTRAP_TOKEN?: string;
  EDIT_SESSION_SECRET?: string;
  BUNDLES: R2Bucket;
}
