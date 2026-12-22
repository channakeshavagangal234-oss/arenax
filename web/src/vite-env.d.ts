/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Full API base, for example https://arenax-api.onrender.com/api. Empty means same origin. */
  readonly VITE_API_BASE?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
