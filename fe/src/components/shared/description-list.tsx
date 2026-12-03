import type { ReactNode } from 'react'
import { cn } from '@/lib/cn'

export function InfoItem({ label, value, className }: { label: string; value: ReactNode; className?: string }) {
  return (
    <div className={className}>
      <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</dt>
      <dd className="mt-1 font-medium text-slate-900">{value}</dd>
    </div>
  )
}

export function DescriptionList({
  items,
  className,
}: {
  items: Array<{ label: string; value: ReactNode; className?: string }>
  className?: string
}) {
  return (
    <dl className={cn('grid gap-4 text-sm sm:grid-cols-2', className)}>
      {items.map(item => (
        <InfoItem key={item.label} label={item.label} value={item.value} className={item.className} />
      ))}
    </dl>
  )
}
