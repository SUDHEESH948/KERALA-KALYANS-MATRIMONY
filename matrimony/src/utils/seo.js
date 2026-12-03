const SITE_NAME = 'Kerala Kalyans Matrimony'
const DEFAULT_IMAGE = '/kerala-hero-couple.webp'

const ROUTE_SEO = {
  home: {
    title: 'Kerala Kalyans Matrimony · Where Beautiful Stories Begin | Trusted Kerala Matrimony',
    description:
      'Kerala Kalyans Matrimony is a trusted Kerala matchmaking service connecting verified Malayalam, Hindu, Christian, and NRI brides and grooms worldwide with privacy and care.',
    robots: 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1',
    canonicalPath: '/',
  },
  matches: {
    title: `My Matches | ${SITE_NAME}`,
    description: 'Browse your verified compatible matches on Kerala Kalyans Matrimony.',
    robots: 'noindex, nofollow',
    canonicalPath: '/',
  },
  profile: {
    title: `Profile Details | ${SITE_NAME}`,
    description: 'View verified member profile details on Kerala Kalyans Matrimony.',
    robots: 'noindex, nofollow',
    canonicalPath: '/',
  },
  admin: {
    title: `Admin Management | ${SITE_NAME}`,
    description: 'Kerala Kalyans Matrimony administration portal.',
    robots: 'noindex, nofollow',
    canonicalPath: '/admin',
  },
  changePassword: {
    title: `Change Password | ${SITE_NAME}`,
    description: 'Update your Kerala Kalyans Matrimony account password.',
    robots: 'noindex, nofollow',
    canonicalPath: '/change-password',
  },
}

function setMetaTag(selector, attrName, attrValue, content) {
  let tag = document.head.querySelector(selector)
  if (!tag) {
    tag = document.createElement('meta')
    tag.setAttribute(attrName, attrValue)
    document.head.appendChild(tag)
  }
  tag.setAttribute('content', content)
}

function setCanonicalLink(href) {
  let link = document.head.querySelector('link[rel="canonical"]')
  if (!link) {
    link = document.createElement('link')
    link.setAttribute('rel', 'canonical')
    document.head.appendChild(link)
  }
  link.setAttribute('href', href)
}

/**
 * Updates document title, meta description, robots directive, canonical URL,
 * and social sharing tags for the active SPA view.
 */
export function updatePageSeo(routeKey = 'home') {
  if (typeof document === 'undefined') return

  const config = ROUTE_SEO[routeKey] || ROUTE_SEO.home
  const origin = window.location.origin
  const canonicalUrl = `${origin}${config.canonicalPath}`
  const imageUrl = `${origin}${DEFAULT_IMAGE}`

  document.title = config.title

  setMetaTag('meta[name="description"]', 'name', 'description', config.description)
  setMetaTag('meta[name="robots"]', 'name', 'robots', config.robots)

  setMetaTag('meta[property="og:title"]', 'property', 'og:title', config.title)
  setMetaTag('meta[property="og:description"]', 'property', 'og:description', config.description)
  setMetaTag('meta[property="og:url"]', 'property', 'og:url', canonicalUrl)
  setMetaTag('meta[property="og:image"]', 'property', 'og:image', imageUrl)

  setMetaTag('meta[name="twitter:title"]', 'name', 'twitter:title', config.title)
  setMetaTag('meta[name="twitter:description"]', 'name', 'twitter:description', config.description)
  setMetaTag('meta[name="twitter:image"]', 'name', 'twitter:image', imageUrl)

  setCanonicalLink(canonicalUrl)
}
