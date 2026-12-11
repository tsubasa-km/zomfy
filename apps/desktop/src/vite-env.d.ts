/// <reference types="vite/client" />

declare module 'virtual:file-icon-rules' {
  const rules: import('./lib/file-icons/icon-rules').FileIconRules
  export default rules
}

/** Set by vite.config.ts in the dev server only, for the feedback tool (docs/specs/dev-feedback-overlay.md). */
interface ImportMetaEnv {
  /** The chat that started this dev server (a preview's --report-to, or the agent's ZOMFY_SESSION_ID). */
  readonly VITE_ZOMFY_FEEDBACK_REPORT_TO?: string
  /** Where Vite serves from and the repository, so a pin's source is written relative to the repository. */
  readonly VITE_ZOMFY_VITE_ROOT?: string
  readonly VITE_ZOMFY_REPO_ROOT?: string
}
