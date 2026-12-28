import { isRecord } from '../../../shared/record'
import { isAllowedPreviewUrl } from '../urls'
import { tEnglish } from '../../../renderer/src/strings/t'
import { type CdpScope, tabTargetId } from './target-shim'

export type PolicyDecision =
  | { kind: 'forward' }
  | { kind: 'shim'; scope: 'browser' | 'tab' }
  | { kind: 'answer'; result: Record<string, unknown> }
  | { kind: 'refuse'; message: string }

export const CDP_ALLOWLIST: Readonly<Record<string, readonly string[]>> = {
  Accessibility: ['getFullAXTree'],
  Audits: ['enable'],
  Autofill: ['enable', 'setAddresses'],
  CSS: ['enable'],
  DOM: ['describeNode', 'resolveNode', 'enable'],
  Debugger: [
    'enable',
    'setAsyncCallStackDepth',
    'setBlackboxExecutionContexts',
    'setBlackboxPatterns',
    'setPauseOnExceptions',
    'setSkipAllPauses'
  ],
  Emulation: ['setFocusEmulationEnabled'],
  Input: ['dispatchKeyEvent', 'dispatchMouseEvent', 'insertText'],
  Log: ['enable', 'startViolationsReport'],
  Network: ['enable', 'setAttachDebugStack'],
  Page: [
    'addScriptToEvaluateOnNewDocument',
    'captureScreenshot',
    'createIsolatedWorld',
    'enable',
    'getFrameTree',
    'navigate',
    'setLifecycleEventsEnabled',
    'getResourceTree'
  ],
  Performance: ['enable'],
  Profiler: ['enable'],
  Runtime: [
    'addBinding',
    'callFunctionOn',
    'enable',
    'evaluate',
    'releaseObject',
    'runIfWaitingForDebugger',
    'getIsolateId'
  ],
  Storage: ['getStorageKey'],
  WebMCP: ['enable']
}
const allowedMethods = new Set(
  Object.entries(CDP_ALLOWLIST).flatMap(([domain, methods]) =>
    methods.map((method) => `${domain}.${method}`)
  )
)
const browserShim = new Set([
  'Target.getBrowserContexts',
  'Target.setDiscoverTargets',
  'Target.setAutoAttach',
  'Target.getTargets',
  'Target.getTargetInfo',
  'Target.attachToTarget',
  'Target.detachFromTarget'
])

const CTRL = 2
const META = 4
const SHIFT = 8
const KEY = { insert: 45, delete: 46, c: 67, v: 86, x: 88 }
const CTRL_CLIPBOARD_KEYS = new Set([KEY.insert, KEY.c, KEY.v, KEY.x])
const SHIFT_CLIPBOARD_KEYS = new Set([KEY.insert, KEY.delete])
const NAMED_CLIPBOARD_KEYS = new Set<unknown>(['Copy', 'Cut', 'Paste'])

// A key event reaches the author's clipboard through a shortcut, a clipboard key name, or an
// editing command. All commands are refused: the driver sends none and Chromium takes many spellings.
function reachesClipboard({
  key,
  windowsVirtualKeyCode: code,
  modifiers,
  commands
}: Record<string, unknown>): boolean {
  if (commands !== undefined && !(Array.isArray(commands) && commands.length === 0)) return true
  if (NAMED_CLIPBOARD_KEYS.has(key)) return true
  if (typeof code !== 'number' || typeof modifiers !== 'number') return false
  return (
    ((modifiers & (CTRL | META)) !== 0 && CTRL_CLIPBOARD_KEYS.has(code)) ||
    ((modifiers & SHIFT) !== 0 && SHIFT_CLIPBOARD_KEYS.has(code))
  )
}

export function decideCommand(
  method: string,
  params: unknown,
  ctx: {
    scope: CdpScope | null
    targetId: string
    browserContextId: string | undefined
    chromeVersion: string
  }
): PolicyDecision {
  const refuse = (message: string): PolicyDecision => ({ kind: 'refuse', message })
  const p = isRecord(params) ? params : {}
  if (ctx.scope === null) return refuse(tEnglish('preview.cdp.unknownSession'))
  if (p.browserContextId !== undefined && p.browserContextId !== ctx.browserContextId)
    return refuse(tEnglish('preview.cdp.unknownContext'))
  if (
    p.targetId !== undefined &&
    p.targetId !== ctx.targetId &&
    !(ctx.scope === 'browser' && p.targetId === tabTargetId(ctx.targetId))
  )
    return refuse(tEnglish('preview.cdp.onlyPreview'))
  if (ctx.scope === 'browser') {
    if (method === 'Browser.getVersion')
      return {
        kind: 'answer',
        result: {
          protocolVersion: '1.3',
          product: `Chrome/${ctx.chromeVersion}`,
          revision: '',
          userAgent: '',
          jsVersion: ''
        }
      }
    if (method === 'Target.activateTarget') return { kind: 'answer', result: {} }
    if (browserShim.has(method)) return { kind: 'shim', scope: 'browser' }
    if (method === 'Target.createTarget') return refuse(tEnglish('preview.cdp.createTarget'))
    if (method === 'Target.closeTarget') return refuse(tEnglish('preview.cdp.closeTarget'))
    if (
      [
        'Target.createBrowserContext',
        'Target.disposeBrowserContext',
        'Target.attachToBrowserTarget'
      ].includes(method)
    )
      return refuse(tEnglish('preview.cdp.oneContext'))
  } else if (ctx.scope === 'tab') {
    if (method === 'Target.setAutoAttach' || method === 'Runtime.runIfWaitingForDebugger')
      return { kind: 'shim', scope: 'tab' }
  } else {
    // Forwarded, it moves keyboard focus from the app UI into the preview.
    if (method === 'Page.bringToFront') return { kind: 'answer', result: {} }
    // Only auto-attach passes: other Target methods from a page session reach the app window.
    if (method === 'Target.setAutoAttach') return { kind: 'forward' }
    if (method === 'Page.navigate' && (typeof p.url !== 'string' || !isAllowedPreviewUrl(p.url)))
      return refuse(tEnglish('preview.cdp.navigationDenied', { url: String(p.url) }))
    if (method === 'Input.dispatchKeyEvent' && reachesClipboard(p))
      return refuse(tEnglish('preview.cdp.clipboard'))
    if (allowedMethods.has(method)) return { kind: 'forward' }
  }
  return refuse(tEnglish('preview.cdp.unavailable', { method }))
}
