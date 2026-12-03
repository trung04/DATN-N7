export const IMAGE_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const
export const IMAGE_ACCEPT = IMAGE_MIME_TYPES.join(',')
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024

export function isValidImageFile(file: File, maxBytes = MAX_IMAGE_BYTES): boolean {
  return (
    IMAGE_MIME_TYPES.includes(file.type as (typeof IMAGE_MIME_TYPES)[number])
    && file.size > 0
    && file.size <= maxBytes
  )
}

export function validateImageFile(file: File | null | undefined, options?: {
  emptyMessage?: string
  typeMessage?: string
  sizeMessage?: string
  maxBytes?: number
}): string | null {
  const maxBytes = options?.maxBytes ?? MAX_IMAGE_BYTES
  if (!file) return options?.emptyMessage ?? 'Vui lòng chọn ảnh.'
  if (!IMAGE_MIME_TYPES.includes(file.type as (typeof IMAGE_MIME_TYPES)[number])) {
    return options?.typeMessage ?? 'Chỉ nhận ảnh JPEG, PNG hoặc WebP.'
  }
  if (!file.size || file.size > maxBytes) {
    return options?.sizeMessage ?? 'Ảnh phải có dung lượng từ 1 byte đến 5 MiB.'
  }
  return null
}

export function validateImageFiles(files: File[], options: {
  maxFiles: number
  existingCount?: number
  maxFilesMessage: string
  invalidFileMessage?: string
  maxBytes?: number
}): string | null {
  const existingCount = options.existingCount ?? 0
  if (existingCount + files.length > options.maxFiles) {
    return options.maxFilesMessage
  }
  if (files.some(file => !isValidImageFile(file, options.maxBytes))) {
    return options.invalidFileMessage ?? 'Chọn ảnh JPEG, PNG hoặc WebP, tối đa 5 MiB mỗi ảnh.'
  }
  return null
}
