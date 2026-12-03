import { Component, type ErrorInfo, type ReactNode } from 'react'
import { AlertTriangle, RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'

interface ErrorBoundaryProps {
  children: ReactNode
  fallback?: ReactNode | ((error: Error, reset: () => void) => ReactNode)
  title?: string
  description?: string
  compact?: boolean
}

interface ErrorBoundaryState {
  error: Error | null
}

export class AppErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Unhandled React render error:', error, info.componentStack)
  }

  reset = () => {
    this.setState({ error: null })
  }

  render() {
    const { error } = this.state
    const { children, fallback, title, description, compact = false } = this.props

    if (!error) return children
    if (typeof fallback === 'function') return fallback(error, this.reset)
    if (fallback) return fallback

    if (compact) {
      return (
        <div role="alert" className="flex flex-col items-center justify-center rounded-xl border border-amber-200 bg-amber-50/70 p-6 text-center">
          <AlertTriangle className="mb-2 text-amber-700" size={22} aria-hidden="true" />
          <p className="text-sm font-semibold text-slate-900">{title ?? 'Không thể hiển thị khu vực này'}</p>
          <p className="mt-1 text-xs text-slate-600">{description ?? 'Đã có lỗi xảy ra khi tải thành phần giao diện.'}</p>
          <Button type="button" size="sm" variant="secondary" className="mt-3" onClick={this.reset}>
            <RefreshCw size={14} aria-hidden="true" />
            Thử lại
          </Button>
        </div>
      )
    }

    return (
      <div role="alert" className="container-app flex min-h-[60vh] flex-col items-center justify-center py-12 text-center">
        <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-red-50 text-red-700">
          <AlertTriangle size={30} aria-hidden="true" />
        </div>
        <h1 className="text-2xl font-semibold text-slate-900 sm:text-3xl">
          {title ?? 'Đã xảy ra lỗi không mong muốn'}
        </h1>
        <p className="mt-2 max-w-md text-sm text-slate-600">
          {description ?? 'Trang gặp sự cố khi hiển thị. Bạn có thể thử tải lại phần này hoặc quay về trang chủ.'}
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <Button type="button" onClick={this.reset}>
            <RefreshCw size={16} aria-hidden="true" />
            Thử lại
          </Button>
          <Button type="button" variant="secondary" onClick={() => { window.location.assign('/') }}>
            Về trang chủ
          </Button>
        </div>
      </div>
    )
  }
}
