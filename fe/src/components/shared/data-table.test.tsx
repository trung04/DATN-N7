import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { DataTable, type DataTableColumn } from './data-table'

type Row = { id: string; name: string }
const columns: DataTableColumn<Row>[] = [
  { key: 'name', header: 'Tên', render: row => row.name },
]

describe('DataTable', () => {
  it('renders rows and pagination when data is available', () => {
    render(
      <DataTable
        columns={columns}
        rows={[{ id: '1', name: 'Khách sạn A' }]}
        rowKey={row => row.id}
        pagination={{ page: 1, total: 1, size: 10, onPageChange: vi.fn(), onSizeChange: vi.fn() }}
      />,
    )

    expect(screen.getByText('Khách sạn A')).toBeInTheDocument()
    expect(screen.getByText(/Hiển thị 1–1 \/ 1/)).toBeInTheDocument()
  })

  it('renders empty state when rows are empty', () => {
    render(
      <DataTable
        columns={columns}
        rows={[]}
        rowKey={row => row.id}
        emptyTitle="Trống"
        emptyDescription="Chưa có mục nào."
      />,
    )

    expect(screen.getByText('Trống')).toBeInTheDocument()
    expect(screen.getByText('Chưa có mục nào.')).toBeInTheDocument()
  })
})
