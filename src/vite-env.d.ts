/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL: string;
  readonly VITE_SUPABASE_ANON_KEY: string;
  readonly VITE_PI_SANDBOX?: string;
}
interface ImportMeta {
  readonly env: ImportMetaEnv;
}

interface Window {
  Pi?: {
    init: (config: { version: string; sandbox: boolean }) => void;
    authenticate: (
      scopes: string[],
      onIncompletePaymentFound?: (payment: unknown) => void
    ) => Promise<{ user: { username: string }; accessToken: string }>;
  };
}
