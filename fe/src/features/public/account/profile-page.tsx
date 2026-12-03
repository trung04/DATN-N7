import { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import { Card, ErrorState, Feedback, FormField, LoadingState, PageHeader } from '@/components/common'
import { Button } from '@/components/ui/button'
import { DateField } from '@/components/ui/date-input'
import { Dialog, DialogContent } from '@/components/ui/dialog'
import { useMyProfile } from '@/hooks/data'
import { day, errorMessage } from '@/lib/utils'
import { repo } from '@/services'
import { googleLinkUrl } from '@/services/api/client'
import { useSession } from '@/stores/session'
import { TwoFactorSecuritySection } from './two-factor-section'

const genderLabels: Record<string, string> = {
  FEMALE: 'Nữ',
  MALE: 'Nam',
  OTHER: 'Khác',
  UNDISCLOSED: 'Không muốn tiết lộ',
}

export function ProfilePage() {
  const user = useSession(s => s.user)
  const logout = useSession(s => s.logout)
  const login = useSession(s => s.login)
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const queryClient = useQueryClient()
  const { data: profile, isLoading, error } = useMyProfile()
  const [editing, setEditing] = useState(false)
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [dateOfBirth, setDateOfBirth] = useState('')
  const [gender, setGender] = useState('')
  const [bio, setBio] = useState('')
  const [password, setPassword] = useState('')
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [message, setMessage] = useState('')

  if (isLoading) return <LoadingState />
  if (error) {
    return (
      <div className="container-app section-pad">
        <ErrorState message={errorMessage(error)} />
      </div>
    )
  }

  const beginEdit = () => {
    setName(profile?.name ?? '')
    setPhone(profile?.phone ?? '')
    setDateOfBirth(profile?.dateOfBirth ?? '')
    setGender(profile?.gender ?? '')
    setBio(profile?.bio ?? '')
    setEditing(true)
  }

  return (
    <div className="container-app section-pad">
      <PageHeader
        title="Hồ sơ của tôi"
        description="Xem và cập nhật thông tin cá nhân."
      />
      <Card className="max-w-2xl p-6">
        <div className="mb-5 flex items-center justify-between">
          <h2 className="text-lg font-semibold">Thông tin cá nhân</h2>
          {!editing && (
            <Button size="sm" variant="secondary" onClick={beginEdit}>
              Chỉnh sửa
            </Button>
          )}
        </div>
        {editing ? (
          <form
            className="grid gap-4"
            onSubmit={async event => {
              event.preventDefault()
              try {
                if (name.trim().length < 2) {
                  throw new Error('Họ tên cần ít nhất 2 ký tự.')
                }
                const next = await repo.saveProfile(user?.id ?? '', {
                  name: name.trim(),
                  phone: phone.trim() || null,
                  dateOfBirth: dateOfBirth || null,
                  gender: gender
                    ? (gender as 'MALE' | 'FEMALE' | 'OTHER' | 'UNDISCLOSED')
                    : null,
                  bio: bio.trim() || null,
                })
                login(next)
                await queryClient.invalidateQueries({ queryKey: ['my-profile', user?.id] })
                await queryClient.invalidateQueries({ queryKey: ['tourist', user?.id] })
                setEditing(false)
                setMessage('Đã cập nhật hồ sơ.')
              } catch (saveError) {
                setMessage(errorMessage(saveError))
              }
            }}
          >
            <FormField label="Họ tên">
              <input
                value={name}
                onChange={event => setName(event.target.value)}
                required
                minLength={2}
                maxLength={150}
              />
            </FormField>
            <FormField label="Số điện thoại">
              <input
                value={phone}
                onChange={event => setPhone(event.target.value)}
                inputMode="tel"
                placeholder="+84901234567"
              />
            </FormField>
            <div className="grid gap-4 sm:grid-cols-2">
              <DateField label="Ngày sinh" value={dateOfBirth} onChange={setDateOfBirth} />
              <FormField label="Giới tính">
                <select value={gender} onChange={event => setGender(event.target.value)}>
                  <option value="">Chưa chọn</option>
                  <option value="FEMALE">Nữ</option>
                  <option value="MALE">Nam</option>
                  <option value="OTHER">Khác</option>
                  <option value="UNDISCLOSED">Không muốn tiết lộ</option>
                </select>
              </FormField>
            </div>
            <FormField label="Giới thiệu bản thân" hint="Tối đa 1000 ký tự">
              <textarea
                rows={4}
                maxLength={1000}
                value={bio}
                onChange={event => setBio(event.target.value)}
              />
            </FormField>
            <Feedback message={message} kind={message.includes('Đã') ? 'success' : 'error'} />
            <div className="flex gap-2">
              <Button>Lưu thay đổi</Button>
              <Button
                variant="secondary"
                type="button"
                onClick={() => {
                  setEditing(false)
                  setMessage('')
                }}
              >
                Hủy
              </Button>
            </div>
          </form>
        ) : (
          <dl className="grid gap-4 text-sm">
            <div>
              <dt className="text-slate-500">Họ tên</dt>
              <dd className="font-medium">{profile?.name || 'Chưa cập nhật'}</dd>
            </div>
            <div>
              <dt className="text-slate-500">Email</dt>
              <dd className="font-medium">{profile?.email}</dd>
            </div>
            <div>
              <dt className="text-slate-500">Số điện thoại</dt>
              <dd className="font-medium">{profile?.phone || 'Chưa cập nhật'}</dd>
            </div>
            <div>
              <dt className="text-slate-500">Ngày sinh</dt>
              <dd className="font-medium">
                {profile?.dateOfBirth ? day(profile.dateOfBirth) : 'Chưa cập nhật'}
              </dd>
            </div>
            <div>
              <dt className="text-slate-500">Giới tính</dt>
              <dd className="font-medium">
                {genderLabels[profile?.gender ?? ''] || 'Chưa cập nhật'}
              </dd>
            </div>
            <div>
              <dt className="text-slate-500">Giới thiệu bản thân</dt>
              <dd className="whitespace-pre-wrap font-medium">
                {profile?.bio || 'Chưa cập nhật'}
              </dd>
            </div>
            {profile?.deletionRequestedAt && (
              <div className="text-amber-800">Đã gửi yêu cầu xóa tài khoản.</div>
            )}
            <Feedback message={message} kind="success" />
          </dl>
        )}
      </Card>

      <Card className="mt-6 max-w-2xl p-6">
        <h2 className="text-lg font-semibold">Bảo mật và phương thức đăng nhập</h2>
        {searchParams.get('googleLinked') === '1' && (
          <Feedback message="Đã liên kết tài khoản Google." kind="success" />
        )}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="font-medium text-slate-900">Tài khoản Google</p>
            <p className="text-sm text-slate-500">
              {profile?.googleAccountLinked ? 'Đã liên kết' : 'Chưa liên kết'}
            </p>
          </div>
          {profile?.googleAccountLinked ? (
            <span className="text-sm font-semibold text-emerald-700">Đã liên kết</span>
          ) : (
            <Button asChild variant="secondary">
              <a href={googleLinkUrl('/profile?googleLinked=1')}>Liên kết Google</a>
            </Button>
          )}
        </div>
        <TwoFactorSecuritySection />
      </Card>

      <div className="mt-6 flex flex-wrap gap-3">
        <Button asChild variant="secondary">
          <Link to="/preferences">Sở thích du lịch</Link>
        </Button>
        <Button asChild variant="secondary">
          <Link to="/bookings">Đơn đặt phòng của tôi</Link>
        </Button>
        <Button asChild variant="secondary">
          <Link to="/trips">Chuyến đi</Link>
        </Button>
      </div>

      <div className="mt-10 max-w-2xl border-t border-slate-200 pt-6">
        <h2 className="font-semibold text-slate-900">Yêu cầu xóa tài khoản</h2>
        <p className="mt-2 text-sm text-slate-500">
          Yêu cầu sẽ được ghi nhận và xác minh trước khi xử lý xóa tài khoản.
        </p>
        <Button className="mt-4" variant="danger" onClick={() => setDeleteOpen(true)}>
          Gửi yêu cầu xóa
        </Button>
      </div>

      <Dialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <DialogContent
          title="Xác nhận yêu cầu xóa tài khoản"
          description="Nhập mật khẩu để xác thực yêu cầu."
        >
          <form
            className="grid gap-4"
            onSubmit={async event => {
              event.preventDefault()
              try {
                await repo.requestDeletion(user?.id ?? '', password)
                setDeleteOpen(false)
                logout()
                navigate('/')
              } catch (requestError) {
                setMessage(errorMessage(requestError))
              }
            }}
          >
            <FormField label="Mật khẩu">
              <input
                type="password"
                value={password}
                onChange={event => setPassword(event.target.value)}
                required
              />
            </FormField>
            <Feedback message={message} kind="error" />
            <div className="flex justify-end gap-2">
              <Button type="button" variant="secondary" onClick={() => setDeleteOpen(false)}>
                Hủy
              </Button>
              <Button variant="danger">Gửi yêu cầu</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}
