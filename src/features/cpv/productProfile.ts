export const EQUIPMENT_PROCESS_FORMS = [
  { form: 'Dry Products', steps: ['Granulation', 'Compression', 'Coating', 'Blistering', 'Stripping', 'Alu-alu', 'Bottling', 'Sachet Filling'] },
  { form: 'Liquid Product', steps: ['Manufacturing', 'Filling/Packaging'] },
  { form: 'Softgel', steps: ['Mixing', 'Capsule Base', 'Encapsulation', 'Bottling', 'Stripping', 'Blistering', 'Alu-alu'] },
  { form: 'Creams and Ointment, Cosmetics, Topicals', steps: ['Manufacturing', 'Filling/Packaging'] },
] as const

export function equipmentSheetName(step: string): string {
  return step.trim().replace(/\//g, '-')
}

export const PROFILE_PROCESS_STAGES = ['GRAN', 'COMP', 'COATED', 'BULK', 'FILLING', 'PKG'] as const

export const PRODUCT_PROFILE_SECTIONS = [
  { id: 'raw-material', label: 'Raw Material' },
  { id: 'packaging-material', label: 'Packaging Material' },
  { id: 'equipment', label: 'Equipment' },
  { id: 'in-process-control', label: 'In-process Control' },
  { id: 'analytical-report', label: 'Analytical Report' },
  { id: 'process-capability', label: 'Process Capability' },
  { id: 'stability', label: 'Stability' },
  { id: 'holding-time', label: 'Holding-Time' },
  { id: 'deviation-report', label: 'Deviation Report' },
  { id: 'product-complaints', label: 'Product Complaints' },
  { id: 'other-data', label: 'Product Control Strategy' },
  { id: 'additional-data', label: 'Other Data' },
] as const

export const PLAIN_PROFILE_SECTIONS = ['holding-time', 'other-data', 'additional-data', 'deviation-report', 'product-complaints'] as const

export type ProductProfileSectionId = (typeof PRODUCT_PROFILE_SECTIONS)[number]['id']

export function isProductProfileSection(value: string): value is ProductProfileSectionId {
  return PRODUCT_PROFILE_SECTIONS.some((section) => section.id === value)
}

export function productProfilePath(productCode: string, section: string = 'raw-material'): string {
  return `/cpv/products/${encodeURIComponent(productCode)}/profile/${section}`
}

export function matchProductProfile(pathname: string): { productCode: string; section: string } | null {
  const match = pathname.match(/^\/cpv\/products\/([^/]+)\/profile(?:\/([^/]+))?\/?$/)
  if (!match) return null
  return {
    productCode: decodeURIComponent(match[1]),
    section: match[2] ? decodeURIComponent(match[2]) : 'raw-material',
  }
}
