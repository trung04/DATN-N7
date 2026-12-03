import type { ReactNode } from 'react'
import { Card, EmptyState, ErrorState, LoadingState } from '@/components/common'
import { Pagination } from '@/components/pagination'
import { cn } from '@/lib/cn'

export interface DataTableColumn<T> {
  key: string
  header: ReactNode
  render: (row: T, index: number) => ReactNode
  headerClassName?: string
  cellClassName?: string
}

export interface DataTablePagination {
  page: number
  total: number
  size: number
  onPageChange: (page: number) => void
  onSizeChange: (size: number) => void
  label?: string
}

export function DataTable<T>({
  columns,
  rows,
  rowKey,
  loading = false,
  error,
  onRetry,
  emptyTitle = 'Không có dữ liệu phù hợp',
  emptyDescription,
  emptyAction,
  pagination,
  cardClassName,
  tableClassName,
}: {
  columns: DataTableColumn<T>[]
  rows: T[]
  rowKey: (row: T) => string
  loading?: boolean
  error?: string
  onRetry?: () => void
  emptyTitle?: string
  emptyDescription?: string
  emptyAction?: ReactNode
  pagination?: DataTablePagination
  cardClassName?: string
  tableClassName?: string
}) {
  if (loading) return <LoadingState />
  if (error) return <ErrorState message={error} retry={onRetry} />
  if (!rows.length) {
    return <EmptyState title={emptyTitle} description={emptyDescription} action={emptyAction} />
  }

  return (
    <>
      <Card className={cn('table-scroll', cardClassName)}>
        <table className={tableClassName}>
          <thead>
            <tr>
              {columns.map(column => (
                <th key={column.key} className={column.headerClassName}>
                  {column.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, index) => (
              <tr key={rowKey(row)}>
                {columns.map(column => (
                  <td key={column.key} className={column.cellClassName}>
                    {column.render(row, index)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
      {pagination && (
        <Pagination
          page={pagination.page}
          total={pagination.total}
          size={pagination.size}
          label={pagination.label}
          onPageChange={pagination.onPageChange}
          onSizeChange={pagination.onSizeChange}
        />
      )}
    </>
  )
}
