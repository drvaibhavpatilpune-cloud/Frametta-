/**
 * /app/frontend/app/signature-mockups.tsx
 *
 * BACKWARDS-COMPAT REDIRECT.
 *
 * The standalone "Signature Mockups" surface was retired and folded
 * into the unified Presentation Hub. Users never see the words
 * "Signature Mockups" any more — the term survives only in the
 * backend engineering name + this redirect.
 *
 * POST-PHASE D update (June 2025):
 *   • Redirect target changed from `?mode=visualize-room` (now
 *     deferred to v1.1 via `comingSoon: true`) to `?mode=frame-only`
 *     so legacy deep links land on a visible mode.
 *   • Implementation switched from an imperative
 *     `useEffect → router.replace` to the declarative
 *     `<Redirect href=…/>` component because the imperative form
 *     races the Root Layout mount on first-mount deep links
 *     ("Attempted to navigate before mounting the Root Layout
 *     component"). `<Redirect>` waits for the navigator to mount
 *     before performing the navigation and is the expo-router
 *     idiomatic pattern for routes that exist purely to redirect.
 *
 * The `template` query param is preserved (no current mode consumes
 * it, but harmless for any external analytics share-target stubs).
 */
import React from "react";
import { Redirect, useLocalSearchParams } from "expo-router";

export default function SignatureMockupsRedirect() {
  const params = useLocalSearchParams<{ template?: string }>();
  const t = params?.template;
  const query = t ? `&template=${encodeURIComponent(String(t))}` : "";
  const href = `/presentation-hub?mode=frame-only${query}` as const;

  return <Redirect href={href as any} />;
}
