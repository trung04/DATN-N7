import { Compass, Hotel, ShieldCheck } from 'lucide-react'
import { z } from 'zod'
import { errorMessage } from '@/lib/utils'
import type { Role } from '@/types/domain'

export const loginSchema = z.object({
  username: z.string().min(1, 'Nhập tên đăng nhập hoặc email.'),
  password: z.string().min(1, 'Nhập mật khẩu.'),
})

export const registerSchema = z.object({
  name: z.string().trim().min(2, 'Tên cần ít nhất 2 ký tự.').max(150, 'Tên không được vượt quá 150 ký tự.'),
  username: z
    .string()
    .min(3, 'Tên đăng nhập cần ít nhất 3 ký tự.')
    .max(50, 'Tên đăng nhập không được vượt quá 50 ký tự.')
    .regex(/^[a-z0-9](?:[a-z0-9._-]*[a-z0-9])?$/, 'Chỉ dùng chữ thường, số, dấu chấm, gạch dưới hoặc gạch ngang.'),
  email: z.email('Địa chỉ thư điện tử không hợp lệ.').max(254, 'Địa chỉ thư điện tử quá dài.'),
  password: z
    .string()
    .min(8, 'Mật khẩu cần ít nhất 8 ký tự.')
    .max(72, 'Mật khẩu không được vượt quá 72 ký tự.')
    .regex(/[A-Za-z]/, 'Mật khẩu cần có chữ cái.')
    .regex(/[0-9]/, 'Mật khẩu cần có chữ số.'),
  confirm: z.string(),
}).refine(x => x.password === x.confirm, {
  path: ['confirm'],
  message: 'Mật khẩu xác nhận không khớp.',
})

export const resetSchema = z.object({
  otp: z.string().length(6, 'Mã xác thực gồm 6 chữ số.'),
  password: z
    .string()
    .min(8, 'Mật khẩu cần ít nhất 8 ký tự.')
    .regex(/[A-Za-z]/, 'Mật khẩu cần có chữ cái.')
    .regex(/[0-9]/, 'Mật khẩu cần có chữ số.'),
  confirm: z.string(),
}).refine(x => x.password === x.confirm, {
  path: ['confirm'],
  message: 'Mật khẩu xác nhận không khớp.',
})

export const partnerRegisterPath = '/chu-khach-san/dang-ky'
export const partnerVerificationPath = '/chu-khach-san/xac-minh-email'

export const loginPathByRole: Record<Role, string> = {
  tourist: '/dang-nhap',
  partner: '/chu-khach-san/dang-nhap',
  admin: '/admin/dang-nhap',
}

export const roleLabel: Record<Role, string> = {
  tourist: 'du khách',
  partner: 'chủ khách sạn',
  admin: 'quản trị viên',
}

export const loginPortals: Array<{ role: Role; path: string; label: string }> = [
  { role: 'tourist', path: loginPathByRole.tourist, label: 'Du khách' },
  { role: 'partner', path: loginPathByRole.partner, label: 'Chủ khách sạn' },
  { role: 'admin', path: loginPathByRole.admin, label: 'Quản trị viên' },
]

export const loginPortalContent: Record<Role, { title: string; description: string; icon: typeof Compass; label: string }> = {
  tourist: {
    title: 'Đăng nhập du khách',
    description: 'Lưu địa điểm yêu thích, quản lý lịch trình và booking của bạn.',
    icon: Compass,
    label: 'Không gian du lịch',
  },
  partner: {
    title: 'Đăng nhập chủ khách sạn',
    description: 'Quản lý khách sạn, phòng nghỉ và hoạt động kinh doanh.',
    icon: Hotel,
    label: 'Cổng đối tác khách sạn',
  },
  admin: {
    title: 'Đăng nhập quản trị viên',
    description: 'Truy cập khu vực quản trị và vận hành hệ thống.',
    icon: ShieldCheck,
    label: 'Cổng quản trị hệ thống',
  },
}

export function apiErrorCode(error: unknown): unknown {
  const value = error as { code?: unknown; response?: { data?: { code?: unknown } } } | null
  return value?.code ?? value?.response?.data?.code
}

export function passwordResetErrorMessage(error: unknown): string {
  switch (apiErrorCode(error)) {
    case 'AUTH_ACCOUNT_NOT_FOUND':
      return 'Email này chưa được đăng ký. Vui lòng kiểm tra lại hoặc tạo tài khoản.'
    case 'AUTH_PASSWORD_RESET_UNAVAILABLE':
      return 'Tài khoản này chưa thể đặt lại mật khẩu. Hãy xác minh email hoặc dùng phương thức đăng nhập đã liên kết.'
    case 'AUTH_EMAIL_DELIVERY_FAILED':
      return 'Không gửi được mã đặt lại mật khẩu. Vui lòng thử lại sau.'
    case 'AUTH_OTP_RATE_LIMITED':
      return 'Bạn vừa yêu cầu mã xác thực. Vui lòng đợi một phút rồi thử lại.'
    default:
      return errorMessage(error)
  }
}

export function googleErrorMessage(error: string | null): string {
  switch (error) {
    case 'google_cancelled':
      return 'Bạn đã hủy đăng nhập bằng Google.'
    case 'google_failed':
      return 'Không thể xác thực với Google. Vui lòng thử lại.'
    case 'account_link_required':
      return 'Email này đã được đăng ký nhưng chưa liên kết Google. Hãy đăng nhập bằng mật khẩu, rồi liên kết Google trong trang hồ sơ.'
    case 'google_link_email_mismatch':
      return 'Tài khoản Google phải dùng cùng email với tài khoản hiện tại.'
    case 'google_session_failed':
      return 'Không thể khôi phục phiên đăng nhập Google. Vui lòng thử lại.'
    default:
      return ''
  }
}
