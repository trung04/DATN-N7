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
    const iconImage = new Image()
    iconImage.onload = () => resolve(iconImage)
    iconImage.onerror = () => resolve(null)
    iconImage.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgWithNamespace)}`
  })
}

async function createCategoryPinImageData(
  fillColor: string,
  strokeColor: string,
  Icon: LucideIcon,
): Promise<{ width: number; height: number; data: Uint8ClampedArray }> {
  const canvasWidth = 64
  const canvasHeight = 76
  const canvas = document.createElement('canvas')
  canvas.width = canvasWidth
  canvas.height = canvasHeight
  const context = canvas.getContext('2d')
  if (!context) {
    return {
      width: canvasWidth,
      height: canvasHeight,
      data: new Uint8ClampedArray(canvasWidth * canvasHeight * 4),
    }
  }

  const centerX = canvasWidth / 2
  const centerY = 27
  const pinRadius = 20

  // Subtle drop shadow
  context.beginPath()
  context.ellipse(centerX, 69, 10, 4, 0, 0, Math.PI * 2)
  context.fillStyle = 'rgba(15, 23, 42, 0.24)'
  context.fill()

  // Teardrop pin body
  context.beginPath()
  context.arc(centerX, centerY, pinRadius, Math.PI * 0.78, Math.PI * 0.22, false)
  context.lineTo(centerX, 68)
  context.closePath()
  context.fillStyle = fillColor
  context.fill()
  context.lineWidth = 3.5
  context.strokeStyle = strokeColor
  context.stroke()

  // Render official Lucide (shadcn/ui) icon inside the pin head
  const iconImage = await loadLucideIconImage(Icon)
  if (iconImage) {
    context.drawImage(iconImage, centerX - 12, centerY - 12, 24, 24)
  } else {
    context.beginPath()
    context.arc(centerX, centerY, 5.5, 0, Math.PI * 2)
    context.fillStyle = '#FFFFFF'
    context.fill()
  }

  const imageData = context.getImageData(0, 0, canvasWidth, canvasHeight)
  return { width: canvasWidth, height: canvasHeight, data: imageData.data }
}

export async function registerPoiPinIcons(map: MapboxMap): Promise<void> {
  const categoryEntries = Object.entries(POI_CATEGORY_STYLES) as Array<
    [PoiMarkerCategory, { color: string; Icon: LucideIcon }]
  >

  await Promise.all(
    categoryEntries.flatMap(([category, { color, Icon }]) => [
      (async () => {
        const defaultImageId = `poi-pin-${category}`
        if (map.hasImage(defaultImageId)) return
        const imageData = await createCategoryPinImageData(color, '#FFFFFF', Icon)
        if (!map.hasImage(defaultImageId)) map.addImage(defaultImageId, imageData, { pixelRatio: 2 })
      })(),
      (async () => {
        const selectedImageId = `poi-pin-${category}-selected`
        if (map.hasImage(selectedImageId)) return
        const imageData = await createCategoryPinImageData(SELECTED_PIN_COLOR, '#FFFFFF', Icon)
        if (!map.hasImage(selectedImageId)) map.addImage(selectedImageId, imageData, { pixelRatio: 2 })
      })(),
    ]),
  )
}
