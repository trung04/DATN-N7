import { expect, test } from '@playwright/test'

test('hiển thị trọn điều khoản của chính sách hủy đang áp dụng khi danh sách dài', async ({ page }, testInfo) => {
  await page.setViewportSize(testInfo.project.name === 'mobile'
    ? { width: 360, height: 800 }
    : { width: 1440, height: 650 })

  const hotel = { id: 'hotel-1', name: 'Biển Xanh QA', status: 'ACTIVE' }
  const policies = Array.from({ length: 7 }, (_, index) => ({
    id: `policy-${index}`,
    hotelId: hotel.id,
    name: index === 0 ? 'Chính sách linh hoạt' : `Chính sách dự phòng ${index}`,
    isActive: index === 0,
    tiers: [{ upToHours: 24, feePercent: 0 }, { upToHours: null, feePercent: index === 0 ? 40 : 50 }],
  }))

  await page.route('**/api/v1/hotels/mine?*', route => route.fulfill({
    json: { data: [hotel], meta: { page: 1, limit: 100, total: 1 } },
  }))
  await page.route('**/api/v1/cancellation-policies?*', route => route.fulfill({
    json: { data: policies, meta: { page: 1, limit: 100, total: policies.length } },
  }))

  await page.goto('/chu-khach-san/dang-nhap')
  await page.getByRole('button', { name: /Đối tác: doitac@demo.vn/ }).click()
  await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click()
  await page.waitForURL('**/partner')
  await page.goto('/partner/cancellation-policies')

  await expect(page.getByText('Phí hủy 40%')).toBeInViewport({ ratio: 1 })
  await expect(page.getByText('Điều khoản này áp dụng cho các đơn đặt phòng mới.')).toBeInViewport({ ratio: 1 })

  const lastPolicy = page.getByRole('heading', { name: 'Chính sách dự phòng 6' })
  await lastPolicy.scrollIntoViewIfNeeded()
  await expect(lastPolicy).toBeInViewport({ ratio: 1 })
})
