/// <reference types="vite/client" />
/// <reference types="google.maps" />

declare interface ImportMetaEnv {
  readonly VITE_PUBLIC_SITE_ORIGIN?: string;
}

declare module 'file-saver';
declare module 'qrcode';
