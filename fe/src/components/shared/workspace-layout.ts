export function workspacePaneClass({
  mobileActive,
  desktopOpen = true,
  display = 'block',
  className = 'min-h-0',
}: {
  mobileActive: boolean
  desktopOpen?: boolean
  display?: 'block' | 'flex'
  className?: string
}) {
  const mobileClass = mobileActive ? display : 'hidden'
  const desktopClass = desktopOpen
    ? display === 'flex'
      ? 'lg:flex'
      : 'lg:block'
    : 'lg:hidden'
  return [mobileClass, desktopClass, className].filter(Boolean).join(' ')
}
