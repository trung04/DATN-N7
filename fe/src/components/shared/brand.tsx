import { Link } from 'react-router'
import { Compass } from 'lucide-react'

export function Brand() {
  return (
    <Link to="/" className="flex items-center gap-2 text-lg font-bold tracking-tight text-[#1E3A5F]">
      <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#1E3A5F] text-white">
        <Compass size={21} aria-hidden="true" />
      </span>
      Hành Trình Việt
    </Link>
  )
}
