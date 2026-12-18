import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import type { Map as MapboxMap } from 'mapbox-gl'
import {
  BedDouble,
  Coffee,
  Landmark,
  MapPin,
  ShoppingBag,
  Utensils,
  type LucideIcon,
} from 'lucide-react'
import type { PoiMarkerCategory } from '../map-place-geojson'

const POI_CATEGORY_STYLES: Record<PoiMarkerCategory, { color: string; Icon: LucideIcon }> = {
  hotel: { color: '#4F46E5', Icon: BedDouble },
  restaurant: { color: '#E11D48', Icon: Utensils },
  cafe: { color: '#B45309', Icon: Coffee },
  attraction: { color: '#0F766E', Icon: Landmark },
  shopping: { color: '#7C3AED', Icon: ShoppingBag },
  default: { color: '#475569', Icon: MapPin },
}

const SELECTED_PIN_COLOR = '#D97706'

function loadLucideIconImage(Icon: LucideIcon): Promise<HTMLImageElement | null> {
  const markup = renderToStaticMarkup(
    createElement(Icon, {
      size: 24,
      strokeWidth: 2.25,
      color: '#FFFFFF',
    }),
  )
  const svgWithNamespace = markup.includes('xmlns=')
    ? markup
    : markup.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"')

  return new Promise(resolve => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => resolve(null)
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgWithNamespace)}`
  })
}

async function createCategoryPinImageData(
  fillColor: string,
  strokeColor: string,
  Icon: LucideIcon,
): Promise<{ width: number; height: number; data: Uint8ClampedArray }> {
  const width = 64
  const height = 76
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) return { width, height, data: new Uint8ClampedArray(width * height * 4) }

  const cx = width / 2
  const cy = 27
  const r = 20

  // Subtle drop shadow
  ctx.beginPath()
  ctx.ellipse(cx, 69, 10, 4, 0, 0, Math.PI * 2)
  ctx.fillStyle = 'rgba(15, 23, 42, 0.24)'
  ctx.fill()

  // Teardrop pin body
  ctx.beginPath()
  ctx.arc(cx, cy, r, Math.PI * 0.78, Math.PI * 0.22, false)
  ctx.lineTo(cx, 68)
  ctx.closePath()
  ctx.fillStyle = fillColor
  ctx.fill()
  ctx.lineWidth = 3.5
  ctx.strokeStyle = strokeColor
  ctx.stroke()

  // Render official Lucide (shadcn/ui) icon inside the pin head
  const iconImage = await loadLucideIconImage(Icon)
  if (iconImage) {
    ctx.drawImage(iconImage, cx - 12, cy - 12, 24, 24)
  } else {
    ctx.beginPath()
    ctx.arc(cx, cy, 5.5, 0, Math.PI * 2)
    ctx.fillStyle = '#FFFFFF'
    ctx.fill()
  }

  const imageData = ctx.getImageData(0, 0, width, height)
  return { width, height, data: imageData.data }
}

export async function registerPoiPinIcons(map: MapboxMap): Promise<void> {
  const entries = Object.entries(POI_CATEGORY_STYLES) as Array<
    [PoiMarkerCategory, { color: string; Icon: LucideIcon }]
  >

  await Promise.all(
    entries.flatMap(([category, { color, Icon }]) => [
      (async () => {
        const imageId = `poi-pin-${category}`
        if (map.hasImage(imageId)) return
        const data = await createCategoryPinImageData(color, '#FFFFFF', Icon)
        if (!map.hasImage(imageId)) map.addImage(imageId, data, { pixelRatio: 2 })
      })(),
      (async () => {
        const imageId = `poi-pin-${category}-selected`
        if (map.hasImage(imageId)) return
        const data = await createCategoryPinImageData(SELECTED_PIN_COLOR, '#FFFFFF', Icon)
        if (!map.hasImage(imageId)) map.addImage(imageId, data, { pixelRatio: 2 })
      })(),
    ]),
  )
}
