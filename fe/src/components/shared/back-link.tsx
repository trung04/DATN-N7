import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { cn } from '@/lib/cn'

export function BackLink({ to, children, className }: { to: string; children: ReactNode; className?: string }) {
  return (
    <Link to={to} className={cn('text-sm font-semibold text-[#1E3A5F] hover:underline', className)}>
      ← {children}
    </Link>
  )
}
