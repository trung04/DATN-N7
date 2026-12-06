import { PageHeader } from '@/components/common'
import { BackLink } from '@/components/shared/back-link'
import { SettlementBatchForm } from '../settlements/settlement-batch-form'

export function AdminSettlementCreatePage() {
  return <div className="management-list">
    <BackLink to="/admin/settlements">Danh sách bảng kê</BackLink>
    <PageHeader title="Tạo kỳ đối soát" />
    <SettlementBatchForm />
  </div>
}
