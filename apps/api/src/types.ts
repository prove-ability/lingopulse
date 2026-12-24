export interface Env {
  DATABASE_URL: string;
  CDN_BASE_URL: string;
  EDIT_SESSION_SECRET?: string;
  BUNDLES: R2Bucket;
}
