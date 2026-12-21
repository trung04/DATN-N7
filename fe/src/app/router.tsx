import { lazy, Suspense, useState } from 'react'
import { createBrowserRouter, createRoutesFromElements, Navigate, Outlet, Route, RouterProvider, Routes, useLocation } from 'react-router'
import { LoadingState } from '@/components/common'
import { AppErrorBoundary } from './error-boundary'
import { AuthLayout, DashboardLayout, NotFound, TouristLayout } from './layouts'
import { SessionBootstrap } from './session-bootstrap'
import { useSession } from '@/stores/session'
import type { Role } from '@/types/domain'

const Home = lazy(() => import('@/features/public/home').then(m => ({ default: m.HomePage })))
const Explore = lazy(() => import('@/features/public/explore-workspace').then(m => ({ default: m.ExploreWorkspacePage })))
const DestinationDetail = lazy(() => import('@/features/public/pages/destination-detail-page').then(m => ({ default: m.DestinationDetailPage })))
const Hotels = lazy(() => import('@/features/public/pages/hotels-page').then(m => ({ default: m.HotelsPage })))
const HotelDetail = lazy(() => import('@/features/public/pages/hotel-detail-page').then(m => ({ default: m.HotelDetailPage })))
const Profile = lazy(() => import('@/features/public/account/profile-page').then(m => ({ default: m.ProfilePage })))
const Preferences = lazy(() => import('@/features/public/account/preferences-page').then(m => ({ default: m.PreferencesPage })))
const Favorites = lazy(() => import('@/features/public/account/favorites-page').then(m => ({ default: m.FavoritesPage })))
const Login = lazy(() => import('@/features/auth/pages/login-page').then(m => ({ default: m.LoginPage })))
const GoogleComplete = lazy(() => import('@/features/auth/pages/google-complete-page').then(m => ({ default: m.GoogleCompletePage })))
const TwoFactorLogin = lazy(() => import('@/features/auth/pages/two-factor-login-page').then(m => ({ default: m.TwoFactorLoginPage })))
const Register = lazy(() => import('@/features/auth/pages/register-page').then(m => ({ default: m.RegisterPage })))
const VerifyOtp = lazy(() => import('@/features/auth/pages/verify-otp-page').then(m => ({ default: m.VerifyOtpPage })))
const ForgotPassword = lazy(() => import('@/features/auth/pages/forgot-password-page').then(m => ({ default: m.ForgotPasswordPage })))
const ResetPassword = lazy(() => import('@/features/auth/pages/reset-password-page').then(m => ({ default: m.ResetPasswordPage })))
const Planner = lazy(() => import('@/features/trips/planner').then(m => ({ default: m.PlannerPage })))
const Trips = lazy(() => import('@/features/trips/pages/trips-list-page').then(m => ({ default: m.TripsPage })))
const TripForm = lazy(() => import('@/features/trips/pages/trip-form-page').then(m => ({ default: m.TripFormPage })))
const TripDetail = lazy(() => import('@/features/trips/trip-detail-page').then(m => ({ default: m.TripDetailPage })))
const SharedItinerary = lazy(() => import('@/features/trips/pages/shared-itinerary-page').then(m => ({ default: m.SharedItineraryPage })))
const BookingNew = lazy(() => import('@/features/bookings/pages').then(m => ({ default: m.BookingNewPage })))
const BookingManagement = lazy(() => import('@/features/bookings/management').then(m => ({ default: m.BookingManagementPage })))
const Bookings = lazy(() => import('@/features/bookings/pages').then(m => ({ default: m.BookingsPage })))
const BookingDetail = lazy(() => import('@/features/bookings/pages').then(m => ({ default: m.BookingDetailPage })))
const Payment = lazy(() => import('@/features/bookings/pages').then(m => ({ default: m.PaymentPage })))
const PaymentResult = lazy(() => import('@/features/bookings/pages').then(m => ({ default: m.PaymentResultPage })))
const Notifications = lazy(() => import('@/features/notifications/pages').then(m => ({ default: m.NotificationsPage })))
const PartnerHome = lazy(() => import('@/features/partner/partner-overview-page').then(m => ({ default: m.PartnerOverviewPage })))
const PartnerHotels = lazy(() => import('@/features/partner/hotels').then(m => ({ default: m.PartnerHotelsPage })))
const PartnerHotelForm = lazy(() => import('@/features/partner/hotels').then(m => ({ default: m.PartnerHotelFormPage })))
const PartnerRooms = lazy(() => import('@/features/partner/pages/rooms-list-page').then(m => ({ default: m.PartnerRoomsPage })))
const PartnerRoomForm = lazy(() => import('@/features/partner/pages/room-form-page').then(m => ({ default: m.PartnerRoomFormPage })))
const PartnerProfile = lazy(() => import('@/features/partner/profile').then(m => ({ default: m.PartnerProfilePage })))
const PartnerAmenities = lazy(() => import('@/features/partner/amenities').then(m => ({ default: m.PartnerAmenitiesPage })))
const CancellationPolicies = lazy(() => import('@/features/partner/cancellation-policies').then(m => ({ default: m.CancellationPoliciesPage })))
const ReviewManagement = lazy(() => import('@/features/reviews/management').then(m => ({ default: m.ReviewManagementPage })))
const AdminHome = lazy(() => import('@/features/admin/overview').then(m => ({ default: m.AdminOverviewPage })))
const AdminHotels = lazy(() => import('@/features/admin/hotels').then(m => ({ default: m.AdminHotelsPage })))
const AdminHotelDetail = lazy(() => import('@/features/admin/hotels').then(m => ({ default: m.AdminHotelDetailPage })))
const AdminUsers = lazy(() => import('@/features/admin/users').then(m => ({ default: m.AdminUsersPage })))
const AdminPartners = lazy(() => import('@/features/admin/hotel-owners').then(m => ({ default: m.AdminHotelOwnersPage })))
const AdminAmenities = lazy(() => import('@/features/admin/amenities').then(m => ({ default: m.AdminAmenitiesPage })))
const AdminPlaces = lazy(() => import('@/features/admin/places').then(m => ({ default: m.AdminPlacesPage })))
const AdminSettings = lazy(() => import('@/features/admin/settings').then(m => ({ default: m.AdminSettingsPage })))
const AdminSettlements = lazy(() => import('@/features/admin/pages/settlement-list-page').then(m => ({ default: m.AdminSettlementsPage })))
const AdminSettlementCreate = lazy(() => import('@/features/admin/pages/settlement-create-page').then(m => ({ default: m.AdminSettlementCreatePage })))
const AdminSettlementDetail = lazy(() => import('@/features/admin/settlements').then(m => ({ default: m.AdminSettlementDetailPage })))
const ReportDashboard = lazy(() => import('@/features/reports/dashboard').then(m => ({ default: m.ReportDashboardPage })))
const PartnerSettlements = lazy(() => import('@/features/partner/settlements').then(m => ({ default: m.PartnerSettlementsPage })))

function Guard({ role }: { role: Role }) {
  const user = useSession(s => s.user)
  const authReady = useSession(s => s.authReady)
  const location = useLocation()
  if (!authReady) return <LoadingState />
  if (!user) {
    const loginPath = role === 'admin' ? '/admin/dang-nhap' : role === 'partner' ? '/chu-khach-san/dang-nhap' : '/dang-nhap'
    return <Navigate replace to={loginPath + '?returnTo=' + encodeURIComponent(location.pathname + location.search)} />
  }
  if (user.role !== role) return <Navigate replace to="/403" />
  return <Outlet />
}
function RootShell() {
  return (
    <AppErrorBoundary>
      <SessionBootstrap>
        <Suspense fallback={<LoadingState />}>
          <Outlet />
        </Suspense>
      </SessionBootstrap>
    </AppErrorBoundary>
  )
}

const appRouteElements = (
  <>
    <Route element={<TouristLayout />}>
      <Route index element={<Home />} />
      <Route path="/explore" element={<Explore />} />
      <Route path="/explore/:id" element={<DestinationDetail />} />
      <Route path="/hotels" element={<Hotels />} />
      <Route path="/hotels/:id" element={<HotelDetail />} />
      <Route path="/shared/itineraries/:shareToken" element={<SharedItinerary />} />
      <Route path="/ai/recommendations" element={<Navigate replace to="/explore" />} />
      <Route element={<Guard role="tourist" />}>
        <Route path="/ai/trip-planner" element={<Planner />} />
        <Route path="/profile" element={<Profile />} />
        <Route path="/preferences" element={<Preferences />} />
        <Route path="/favorites" element={<Favorites />} />
        <Route path="/trips" element={<Trips />} />
        <Route path="/trips/new" element={<TripForm />} />
        <Route path="/trips/draft" element={<TripDetail />} />
        <Route path="/trips/:id" element={<TripDetail />} />
        <Route path="/trips/:id/edit" element={<TripForm />} />
        <Route path="/bookings/new" element={<BookingNew />} />
        <Route path="/bookings" element={<Bookings />} />
        <Route path="/bookings/:id" element={<BookingDetail />} />
        <Route path="/bookings/:id/payment" element={<Payment />} />
        <Route path="/bookings/:id/payment-result" element={<PaymentResult />} />
        <Route path="/notifications" element={<Notifications />} />
      </Route>
      <Route path="/403" element={<NotFound forbidden />} />
      <Route path="*" element={<NotFound />} />
    </Route>
    <Route element={<AuthLayout />}>
      <Route path="/dang-nhap" element={<Login expectedRole="tourist" />} />
      <Route path="/chu-khach-san/dang-nhap" element={<Login expectedRole="partner" />} />
      <Route path="/chu-khach-san/dang-ky" element={<Register partner />} />
      <Route path="/chu-khach-san/xac-minh-email" element={<VerifyOtp partner />} />
      <Route path="/admin/dang-nhap" element={<Login expectedRole="admin" />} />
      <Route path="/auth/login" element={<Login />} />
      <Route path="/auth/google/complete" element={<GoogleComplete />} />
      <Route path="/auth/two-factor" element={<TwoFactorLogin />} />
      <Route path="/auth/register" element={<Register />} />
      <Route path="/auth/verify-otp" element={<VerifyOtp />} />
      <Route path="/auth/forgot-password" element={<ForgotPassword />} />
      <Route path="/auth/reset-password" element={<ResetPassword />} />
    </Route>
    <Route element={<Guard role="partner" />}>
      <Route path="/partner" element={<DashboardLayout kind="partner" />}>
        <Route index element={<PartnerHome />} />
        <Route path="hotels" element={<PartnerHotels />} />
        <Route path="hotels/new" element={<PartnerHotelForm />} />
        <Route path="hotels/:id/edit" element={<PartnerHotelForm />} />
        <Route path="rooms" element={<PartnerRooms />} />
        <Route path="rooms/new" element={<PartnerRoomForm />} />
        <Route path="rooms/:id/edit" element={<PartnerRoomForm />} />
        <Route path="amenities" element={<PartnerAmenities />} />
        <Route path="cancellation-policies" element={<CancellationPolicies />} />
        <Route path="bookings" element={<BookingManagement />} />
        <Route path="reviews" element={<ReviewManagement />} />
        <Route path="reports" element={<ReportDashboard />} />
        <Route path="settlements" element={<PartnerSettlements />} />
        <Route path="profile" element={<PartnerProfile />} />
      </Route>
    </Route>
    <Route element={<Guard role="admin" />}>
      <Route path="/admin" element={<DashboardLayout kind="admin" />}>
        <Route index element={<AdminHome />} />
        <Route path="users" element={<AdminUsers />} />
        <Route path="partners" element={<AdminPartners />} />
        <Route path="hotels" element={<AdminHotels />} />
        <Route path="hotels/:id" element={<AdminHotelDetail />} />
        <Route path="amenities" element={<AdminAmenities />} />
        <Route path="places" element={<AdminPlaces />} />
        <Route path="cancellation-policies" element={<CancellationPolicies admin />} />
        <Route path="bookings" element={<BookingManagement admin />} />
        <Route path="settlements" element={<AdminSettlements />} />
        <Route path="settlements/new" element={<AdminSettlementCreate />} />
        <Route path="settlements/:id" element={<AdminSettlementDetail />} />
        <Route path="reviews" element={<ReviewManagement admin />} />
        <Route path="reports" element={<ReportDashboard admin />} />
        <Route path="settings" element={<AdminSettings />} />
      </Route>
    </Route>
  </>
)

export function AppBrowserRouter() {
  const [router] = useState(() =>
    createBrowserRouter(
      createRoutesFromElements(
        <Route element={<RootShell />}>{appRouteElements}</Route>,
      ),
    ),
  )
  return <RouterProvider router={router} />
}

export function AppRouter() {
  return <Suspense fallback={<LoadingState />}><Routes>{appRouteElements}</Routes></Suspense>
}
