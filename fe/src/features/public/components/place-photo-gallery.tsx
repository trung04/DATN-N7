import { useEffect, useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight, Images, MapPin, X } from 'lucide-react'
import { travelImage } from '@/lib/travel-images'
import type { PlaceImageItem } from '@/types/domain'

interface PlacePhotoGalleryProps {
  name: string
  city: string
  primaryImage?: string
  images?: PlaceImageItem[]
}

interface GalleryPhoto {
  url: string
  alt: string
  attribution: string | null
}

function PhotoTile({
  photo,
  fallbackSrc,
  className,
  onClick,
  children,
}: {
  photo: GalleryPhoto
  fallbackSrc?: string
  className: string
  onClick: () => void
  children?: React.ReactNode
}) {
  const [failed, setFailed] = useState(false)
  const src = failed ? fallbackSrc : photo.url

  return (
    <button
      type="button"
      onClick={onClick}
      className={`group relative block w-full overflow-hidden bg-slate-100 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1E3A5F] ${className}`}
    >
      {src ? (
        <img
          src={src}
          alt={photo.alt}
          referrerPolicy="no-referrer"
          onError={() => {
            if (!failed && fallbackSrc && src !== fallbackSrc) setFailed(true)
          }}
          className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
        />
      ) : (
        <div className="flex h-full w-full items-center justify-center text-slate-400">
          <MapPin size={32} />
        </div>
      )}
      {children}
    </button>
  )
}

export function PlacePhotoGallery({
  name,
  city,
  primaryImage,
  images,
}: PlacePhotoGalleryProps) {
  const fallbackSrc = travelImage(city)
  const photos = useMemo<GalleryPhoto[]>(() => {
    const seen = new Set<string>()
    const list: GalleryPhoto[] = []
    for (const img of images ?? []) {
      const url = img.imageUrl?.trim()
      if (!url || seen.has(url)) continue
      seen.add(url)
      list.push({
        url,
        alt: img.altText?.trim() || name,
        attribution: img.attributionText ?? null,
      })
    }
    if (!list.length && primaryImage?.trim()) {
      list.push({ url: primaryImage.trim(), alt: name, attribution: null })
    }
    if (!list.length && fallbackSrc) {
      list.push({ url: fallbackSrc, alt: name, attribution: null })
    }
    if (!list.length) {
      list.push({ url: '', alt: name, attribution: null })
    }
    return list
  }, [images, primaryImage, name, fallbackSrc])

  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null)
  const [failedLightboxUrls, setFailedLightboxUrls] = useState<Set<string>>(() => new Set())
  const total = photos.length

  useEffect(() => {
    if (lightboxIndex === null) return
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setLightboxIndex(null)
      if (event.key === 'ArrowRight') {
        setLightboxIndex(current => (current === null ? null : (current + 1) % total))
      }
      if (event.key === 'ArrowLeft') {
        setLightboxIndex(current => (current === null ? null : (current - 1 + total) % total))
      }
    }
    window.addEventListener('keydown', handleKey)
    return () => window.removeEventListener('keydown', handleKey)
  }, [lightboxIndex, total])

  const countPill = (
    <span className="pointer-events-none absolute bottom-3 right-3 inline-flex items-center gap-1.5 rounded-full bg-slate-900/80 px-3 py-1.5 text-xs font-bold text-white shadow-lg backdrop-blur-xs">
      <Images size={14} />
      <span>{total}</span>
    </span>
  )

  const currentPhoto = lightboxIndex !== null ? photos[lightboxIndex] : null

  return (
    <>
      {total === 1 ? (
        <div className="overflow-hidden rounded-2xl border border-slate-200">
          <PhotoTile
            photo={photos[0]!}
            fallbackSrc={fallbackSrc}
            className="h-64 sm:h-[420px]"
            onClick={() => setLightboxIndex(0)}
          >
            {countPill}
          </PhotoTile>
        </div>
      ) : total === 2 ? (
        <div className="grid gap-2 overflow-hidden rounded-2xl sm:h-[420px] sm:grid-cols-[1.35fr_1fr]">
          <PhotoTile
            photo={photos[0]!}
            fallbackSrc={fallbackSrc}
            className="h-60 sm:h-full"
            onClick={() => setLightboxIndex(0)}
          >
            {countPill}
          </PhotoTile>
          <PhotoTile
            photo={photos[1]!}
            fallbackSrc={fallbackSrc}
            className="h-48 sm:h-full"
            onClick={() => setLightboxIndex(1)}
          />
        </div>
      ) : (
        <div className="grid gap-2 overflow-hidden rounded-2xl sm:h-[420px] sm:grid-cols-[2fr_1fr] sm:grid-rows-2">
          <PhotoTile
            photo={photos[0]!}
            fallbackSrc={fallbackSrc}
            className="h-64 sm:row-span-2 sm:h-full"
            onClick={() => setLightboxIndex(0)}
          >
            {countPill}
          </PhotoTile>
          <PhotoTile
            photo={photos[1]!}
            fallbackSrc={fallbackSrc}
            className="h-44 sm:h-full"
            onClick={() => setLightboxIndex(1)}
          />
          <PhotoTile
            photo={photos[2]!}
            fallbackSrc={fallbackSrc}
            className="h-44 sm:h-full"
            onClick={() => setLightboxIndex(2)}
          >
            {total > 3 && (
              <span className="pointer-events-none absolute inset-0 flex items-center justify-center bg-slate-900/40 text-sm font-bold text-white opacity-0 transition group-hover:opacity-100">
                Xem thêm +{total - 3} ảnh
              </span>
            )}
          </PhotoTile>
        </div>
      )}

      {currentPhoto && lightboxIndex !== null && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Bộ sưu tập ảnh ${name}`}
          onClick={event => {
            if (event.target === event.currentTarget) setLightboxIndex(null)
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/85 p-4 backdrop-blur-xs"
        >
          <div className="w-full max-w-4xl space-y-3 rounded-2xl border border-slate-700 bg-white p-4 shadow-2xl">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0 text-sm font-semibold text-slate-900">
                <span className="truncate">{name}</span>
                <span className="ml-2 text-xs font-normal text-slate-500 tabular-nums">
                  {lightboxIndex + 1} / {total}
                </span>
              </div>
              <button
                type="button"
                aria-label="Đóng xem ảnh"
                onClick={() => setLightboxIndex(null)}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100"
              >
                <X size={14} />
                Đóng
              </button>
            </div>

            <div className="relative aspect-[16/10] w-full overflow-hidden rounded-xl bg-slate-100">
              <img
                src={
                  failedLightboxUrls.has(currentPhoto.url) && fallbackSrc
                    ? fallbackSrc
                    : currentPhoto.url || fallbackSrc
                }
                alt={currentPhoto.alt}
                referrerPolicy="no-referrer"
                onError={() => {
                  if (currentPhoto.url && !failedLightboxUrls.has(currentPhoto.url)) {
                    setFailedLightboxUrls(prev => {
                      const next = new Set(prev)
                      next.add(currentPhoto.url)
                      return next
                    })
                  }
                }}
                className="h-full w-full bg-slate-950 object-contain"
              />
            </div>

            <div className="flex items-center justify-between gap-3">
              <button
                type="button"
                aria-label="Ảnh trước"
                disabled={total <= 1}
                onClick={() => setLightboxIndex((lightboxIndex - 1 + total) % total)}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-40"
              >
                <ChevronLeft size={14} />
                Ảnh trước
              </button>
              <p className="min-w-0 truncate text-center text-xs text-slate-500">
                {currentPhoto.attribution || currentPhoto.alt}
              </p>
              <button
                type="button"
                aria-label="Ảnh sau"
                disabled={total <= 1}
                onClick={() => setLightboxIndex((lightboxIndex + 1) % total)}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-40"
              >
                Ảnh sau
                <ChevronRight size={14} />
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
