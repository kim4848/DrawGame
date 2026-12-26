import { Helmet } from 'react-helmet-async'

interface MetaTagsProps {
  title?: string
  description?: string
  image?: string
  url?: string
  type?: 'website' | 'article' | 'game'
}

/**
 * Dynamic meta tags component for SEO and social sharing.
 * All text in Danish as per project requirements.
 */
export function MetaTags({
  title = 'Rygtet Går - Multiplayer Tegne- og Gættespil',
  description = 'Spil Rygtet Går (Telephone Pictionary) med dine venner! Tegn, gæt og se de sjove misforståelser som billederne går igennem i dette sociale partyspil.',
  image = '/og-image.png',
  url = '/',
  type = 'website',
}: MetaTagsProps) {
  const siteUrl = import.meta.env.VITE_PUBLIC_SITE_URL || window.location.origin
  const fullUrl = url.startsWith('http') ? url : `${siteUrl}${url}`
  const fullImageUrl = image.startsWith('http') ? image : `${siteUrl}${image}`

  return (
    <Helmet>
      {/* Basic Meta Tags */}
      <title>{title}</title>
      <meta name="description" content={description} />
      <link rel="canonical" href={fullUrl} />

      {/* Open Graph / Facebook */}
      <meta property="og:type" content={type} />
      <meta property="og:url" content={fullUrl} />
      <meta property="og:title" content={title} />
      <meta property="og:description" content={description} />
      <meta property="og:image" content={fullImageUrl} />
      <meta property="og:image:width" content="1200" />
      <meta property="og:image:height" content="630" />
      <meta property="og:locale" content="da_DK" />
      <meta property="og:site_name" content="Rygtet Går" />

      {/* Twitter Card */}
      <meta name="twitter:card" content="summary_large_image" />
      <meta name="twitter:url" content={fullUrl} />
      <meta name="twitter:title" content={title} />
      <meta name="twitter:description" content={description} />
      <meta name="twitter:image" content={fullImageUrl} />
    </Helmet>
  )
}
