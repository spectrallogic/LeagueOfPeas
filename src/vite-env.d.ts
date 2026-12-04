/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly BASE_URL: string;
}

declare const __LOP_BUILD__: string;

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
