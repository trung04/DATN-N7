import type { ComponentType, ReactNode } from 'react'

export interface WorkspaceMobileTab<T extends string> {
  key: T
  label: string
  Icon: ComponentType<{ size?: number }>
}

export function WorkspaceMobileTabs<T extends string>({
  tabs,
  activeTab,
  onChange,
}: {
  tabs: readonly WorkspaceMobileTab<T>[]
  activeTab: T
  onChange: (tab: T) => void
}) {
  return (
    <div className="sticky top-[68px] z-20 flex items-center gap-1 border-b border-slate-200 bg-white px-3 py-2 lg:hidden">
      {tabs.map(({ key, label, Icon }) => (
        <button
          key={key}
          type="button"
          onClick={() => onChange(key)}
          className={
            'flex flex-1 items-center justify-center gap-1.5 rounded-full px-3 py-2 text-xs font-semibold transition ' +
            (activeTab === key
              ? 'bg-brand-navy text-white'
              : 'bg-slate-100 text-slate-700 hover:bg-slate-200')
          }
        >
          <Icon size={14} />
          {label}
        </button>
      ))}
    </div>
  )
}

export function WorkspaceGrid({
  desktopGridClass,
  style,
  children,
}: {
  desktopGridClass: string
  style?: React.CSSProperties
  children: ReactNode
}) {
  return (
    <div
      style={style}
      className={
        'grid min-h-0 gap-3 bg-brand-surface p-3 lg:fixed lg:inset-x-0 lg:bottom-0 lg:top-[68px] lg:z-30 ' +
        desktopGridClass
      }
    >
      {children}
    </div>
  )
}
