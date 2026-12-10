import { capturePostHogEvent } from './usePosthogTracking'

export interface RylsMetaLead {
  eventId: string
  pixelIds: string[]
}

type MetaPixelProxy = ReturnType<typeof useScriptMetaPixel>['proxy']

type MetaEventName =
  | 'ViewContent'
  | 'InitiateCheckout'
  | 'Lead'
  | 'Purchase'
  | 'CompleteRegistration'
  | 'CompleteRegistrationStep2'
  | 'CompleteRegistrationStep3'
  | 'RYLSRegisterClick'
  | 'RYLSGuidebookClick'

type MetaTrackingOptions = {
  pixelProxy?: MetaPixelProxy
  eventIdFactory?: () => string
  apiBaseUrl?: string
}

type TrackMetaEventInput = {
  eventName: MetaEventName
  eventId?: string
  eventSourceUrl?: string
  pixelId?: string | null
  customData?: Record<string, unknown>
  userData?: Record<string, unknown>
}

const standardEvents = new Set([
  'ViewContent',
  'InitiateCheckout',
  'Lead',
  'Purchase',
  'CompleteRegistration'
])

function generateEventId() {
  if (import.meta.client && typeof crypto?.randomUUID === 'function') {
    return crypto.randomUUID()
  }

  return `${Date.now()}-${Math.random().toString(36).slice(2)}`
}

function getCookieValue(name: string) {
  if (!import.meta.client) return undefined

  const cookie = document.cookie
    .split('; ')
    .find(item => item.startsWith(`${name}=`))

  if (!cookie) return undefined
  try {
    return decodeURIComponent(cookie.slice(name.length + 1))
  } catch {
    return undefined
  }
}

export function getRylsLeadContext() {
  if (!import.meta.client) return undefined

  const keys = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term']
  const params = new URLSearchParams(window.location.search)
  const selectUtm = (get: (key: string) => unknown): Record<string, string> => Object.fromEntries(keys.flatMap((key) => {
    const raw = get(key)
    const value = typeof raw === 'string' ? raw.trim().slice(0, 255) : ''
    return value ? [[key, value]] : []
  }))
  const current = selectUtm(key => params.get(key))

  let utm = current
  try {
    const stored = sessionStorage.getItem('ryls-2027-utm')
    if (stored) {
      const saved = JSON.parse(stored) as Record<string, unknown> | null
      utm = { ...current, ...selectUtm(key => saved?.[key]) }
    } else if (Object.keys(current).length) {
      sessionStorage.setItem('ryls-2027-utm', JSON.stringify(current))
    }
  } catch {
    // Tracking can still use the current URL when storage is unavailable.
  }

  return { ...utm, fbp: getCookieValue('_fbp')?.slice(0, 255), fbc: getCookieValue('_fbc')?.slice(0, 255) }
}

function getCurrentUrl() {
  if (!import.meta.client) return undefined
  return window.location.href
}

function getMetaPixelProxy() {
  try {
    const { proxy } = useScriptMetaPixel()
    return proxy
  } catch {
    return undefined
  }
}

let secondaryPixelInitialized = false

function initSecondaryPixel(proxy: MetaPixelProxy | undefined, pixel2Id: string) {
  if (!import.meta.client || !proxy || !pixel2Id || secondaryPixelInitialized) return
  secondaryPixelInitialized = true
  proxy.fbq('init', pixel2Id)
}

export function useMetaTracking(options: MetaTrackingOptions = {}) {
  const config = useRuntimeConfig()
  const apiBaseUrl = options.apiBaseUrl ?? config.public.apiBaseUrl
  const metaPixel2Id = (config.public.metaPixel2Id as string | undefined) ?? ''
  const defaultPixelProxy = options.pixelProxy ?? getMetaPixelProxy()
  initSecondaryPixel(defaultPixelProxy, metaPixel2Id)

  async function trackMetaEvent(input: TrackMetaEventInput) {
    const eventId = input.eventId ?? options.eventIdFactory?.() ?? generateEventId()
    const customData = input.customData ?? {}
    const pixelId = input.pixelId || undefined
    const proxy = defaultPixelProxy

    if (proxy) {
      const eventOptions = { eventID: eventId }
      const isStandardEvent = standardEvents.has(input.eventName)

      if (pixelId && isStandardEvent) {
        proxy.fbq('trackSingle', pixelId, input.eventName, customData, eventOptions)
      } else if (pixelId) {
        proxy.fbq('trackSingleCustom', pixelId, input.eventName, customData, eventOptions)
      } else if (isStandardEvent) {
        proxy.fbq('track', input.eventName, customData, eventOptions)
      } else {
        proxy.fbq('trackCustom', input.eventName, customData, eventOptions)
      }
    }

    const requestOptions: Parameters<typeof $fetch>[1] = {
      method: 'POST',
      body: {
        event_name: input.eventName,
        event_id: eventId,
        event_source_url: input.eventSourceUrl ?? getCurrentUrl(),
        ...(pixelId && { pixel_id: pixelId }),
        custom_data: customData,
        user_data: input.userData ?? {},
        fbp: getCookieValue('_fbp'),
        fbc: getCookieValue('_fbc')
      }
    }

    if (apiBaseUrl) {
      requestOptions.baseURL = apiBaseUrl
    }

    await $fetch('/tracking/event', requestOptions).catch(() => undefined)
    return eventId
  }

  function trackRylsLeadInBrowser(lead: RylsMetaLead) {
    const pixels = [config.public.scripts.metaPixel.id, metaPixel2Id]
    for (const pixelId of new Set(pixels.filter(Boolean))) {
      let status = 'failed'
      try {
        if (defaultPixelProxy) {
          defaultPixelProxy.fbq('trackSingle', pixelId, 'Lead', {
            content_name: 'RYLS Registration',
            content_category: 'RYLS'
          }, { eventID: lead.eventId })
          status = 'attempted'
        }
      } catch {
        // The registration has already been saved.
      }
      try {
        capturePostHogEvent('ryls.meta_lead_tracking', {
          source: 'frontend', pixel_id: pixelId, event_id: lead.eventId, status
        })
      } catch {
        // Analytics must not interrupt registration.
      }
    }
  }

  return { trackMetaEvent, trackRylsLeadInBrowser }
}
