import { describe, expect, it } from 'vitest'
import { MAX_IMAGE_BYTES, validateImageFile, validateImageFiles } from './file-validation'

function makeFile(name: string, type: string, size = 1024): File {
  const file = new File(['x'], name, { type })
  Object.defineProperty(file, 'size', { value: size })
  return file
}

describe('file-validation', () => {
  it('accepts valid jpeg/png/webp files within size limit', () => {
    expect(validateImageFile(makeFile('photo.jpg', 'image/jpeg', 2048))).toBeNull()
    expect(validateImageFile(makeFile('photo.png', 'image/png', 2048))).toBeNull()
    expect(validateImageFile(makeFile('photo.webp', 'image/webp', 2048))).toBeNull()
  })

  it('rejects unsupported mime types and oversized files', () => {
    expect(validateImageFile(null)).toBe('Vui lòng chọn ảnh.')
    expect(validateImageFile(makeFile('doc.pdf', 'application/pdf', 1024))).toContain('JPEG, PNG hoặc WebP')
    expect(validateImageFile(makeFile('big.jpg', 'image/jpeg', MAX_IMAGE_BYTES + 1))).toContain('5 MiB')
  })

  it('enforces batch file count limit', () => {
    const files = [
      makeFile('1.jpg', 'image/jpeg'),
      makeFile('2.jpg', 'image/jpeg'),
    ]
    expect(
      validateImageFiles(files, {
        maxFiles: 3,
        existingCount: 2,
        maxFilesMessage: 'Quá giới hạn.',
      }),
    ).toBe('Quá giới hạn.')
  })
})
