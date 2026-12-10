// The "install it as an app" wording and its Install button, shared by the disclaimer, the one-time hint and Settings.
import { installPrompt } from '../core/store'
import { currentInstallMode, promptInstall } from './install'

/** The plain instruction, with the menu entries emphasised. */
export function InstallText() {
  return (
    <>
      Install it as an app: on your phone, open your browser menu and choose <em>Install app</em> / <em>Add to Home Screen</em> (on iPhone:{' '}
      <em>Share → Add to Home Screen</em>). It then opens full-screen like a native app.
    </>
  )
}

/** What to say here: Android's one-tap Install, iOS's Share steps, or the generic menu text. */
export function InstallHow() {
  const mode = (installPrompt.value, currentInstallMode())
  if (mode === 'standalone') return <>monkale-fm is installed: it is running full-screen as an app.</>
  if (mode === 'prompt') return <>Install it as an app. It then opens full-screen like a native app. Tap Install.</>
  if (mode === 'ios') {
    return (
      <>
        Install it as an app: tap the Share button in Safari, then <em>Add to Home Screen</em>. It then opens full-screen like a native app.
      </>
    )
  }
  return <InstallText />
}

/** The Install button, only where the browser offered `beforeinstallprompt` (Android Chrome and desktop Chromium). */
export function InstallButton(props: { class?: string; label?: string }) {
  if (!installPrompt.value) return null
  return (
    <button class={props.class ?? 'mr-btn tone-accent'} onClick={() => void promptInstall()}>
      {props.label ?? 'Install'}
    </button>
  )
}
