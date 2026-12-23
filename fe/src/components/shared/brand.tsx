import { Link } from 'react-router'
import { Compass } from 'lucide-react'

export function Brand() {
  return (
    <Link to="/" className="flex items-center gap-2.5 text-lg font-bold tracking-tight text-brand-navy">
      <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand-navy text-white shadow-sm">
        <Compass size={20} aria-hidden="true" />
      </span>
      Hành Trình Việt
    </Link>
  )
}
