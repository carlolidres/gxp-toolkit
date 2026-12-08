import { useMemo, useState } from 'react'
import { Input, Table } from 'antd'
import { Link } from 'react-router-dom'

import { CpvEmpty, CpvError, CpvLoading, CpvPage } from '../../components/cpv/CpvComponents'
import { controlCatalogRows } from '../../features/cpv/controlStrategy'
import { listCpvProducts } from '../../features/cpv/cpvService'
import { useCpvLoad } from '../../features/cpv/useCpvData'

export function CpvEquipmentProfilePage() {
  return <CatalogPage kind="equipment" title="Equipment Profile" description="Equipment entered on each product profile." />
}

export function CpvMaterialProfilePage() {
  return <CatalogPage kind="material" title="Material Profile" description="Raw materials and packaging materials entered on each product profile." />
}

function CatalogPage({ kind, title, description }: {
  kind: 'material' | 'equipment'
  title: string
  description: string
}) {
  const products = useCpvLoad(() => listCpvProducts())
  const [query, setQuery] = useState('')
  const rows = useMemo(() => {
    const catalog = controlCatalogRows(products.data ?? [], kind)
    const needle = query.trim().toLowerCase()
    if (!needle) return catalog
    return catalog.filter((row) => `${row.productCode} ${row.productName} ${row.kind} ${row.name}`.toLowerCase().includes(needle))
  }, [products.data, kind, query])

  if (products.loading) {
    return <CpvPage title={title} description={description}><CpvLoading /></CpvPage>
  }
  if (products.error) {
    return <CpvPage title={title} description={description}><CpvError message={products.error} /></CpvPage>
  }

  return (
    <CpvPage title={title} description={description} action={<Input.Search allowClear placeholder="Search" aria-label={`Search ${title}`} onChange={(event) => setQuery(event.target.value)} style={{ width: 240 }} />}>
      {rows.length ? (
        <Table
          size="small"
          rowKey={(row) => `${row.productCode}:${row.section}:${row.name}`}
          pagination={{ pageSize: 20, showSizeChanger: false }}
          dataSource={rows}
          columns={[
            {
              title: 'Product',
              dataIndex: 'productCode',
              render: (_value, row) => (
                <Link to={`/cpv/products/${encodeURIComponent(row.productCode)}/profile/${row.section}`}>{row.productCode}</Link>
              ),
            },
            { title: 'Product name', dataIndex: 'productName' },
            { title: 'Kind', dataIndex: 'kind' },
            { title: 'Name', dataIndex: 'name' },
          ]}
        />
      ) : <CpvEmpty title={query.trim() ? 'No matching entries' : 'Nothing is entered yet'} hint="Entries come from the product profile sheets." />}
    </CpvPage>
  )
}
