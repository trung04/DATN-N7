import { useEffect, useRef } from 'react'

export function LocalFilePreview({
  file,
  alt,
  className,
}: {
  file: File
  alt: string
  className?: string
}) {
  const imgRef = useRef<HTMLImageElement>(null)

  useEffect(() => {
    const element = imgRef.current
    if (!element) return
    const url = URL.createObjectURL(file)
    element.src = url
    return () => URL.revokeObjectURL(url)
  }, [file])

  return <img ref={imgRef} alt={alt} className={className} />
}
