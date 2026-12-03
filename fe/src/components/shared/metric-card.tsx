import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { Card } from '@/components/common'
import { cn } from '@/lib/cn'

export interface MetricCardProps {
  label: string
  value: ReactNode
  icon?: ReactNode
  hint?: string
  href?: string
  className?: string
}

export function MetricCard({ label, value, icon, hint, href, className }: MetricCardProps) {
  const card = (
    <Card className={cn('p-5', href && 'transition hover:border-[#9CB4C9]', className)}>
      <div className="flex items-center justify-between text-slate-500">
        <span className="text-sm">{label}</span>
        {icon}
      </div>
      <p className="mt-4 text-3xl font-semibold text-[#1E3A5F]">{value}</p>
      {hint && <p className="mt-1 text-xs text-slate-500">{hint}</p>}
    </Card>
  )

  return href ? <Link to={href}>{card}</Link> : card
}
