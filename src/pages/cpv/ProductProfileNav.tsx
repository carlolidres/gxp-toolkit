import type { LucideIcon } from 'lucide-react'
import {
  Box,
  Clock,
  FileText,
  Files,
  FlaskConical,
  Gauge,
  Folder,
  Layers,
  MessageSquare,
  PanelLeft,
  Table,
  Plus,
  Settings,
  TriangleAlert,
  Wrench,
} from 'lucide-react'
import { useState, useSyncExternalStore } from 'react'
import { NavLink, useLocation, useNavigate } from 'react-router-dom'
import { Button } from 'antd'

import { PRODUCT_PROFILE_SECTIONS, productProfilePath, type ProductProfileSectionId } from '../../features/cpv/productProfile'
import { addProfileMenu, profileMenusSnapshot, removeProfileMenu, subscribeProfileMenus } from '../../features/cpv/profileTemplate'
import { iconSize, iconStroke } from '../../theme/iconSizes'

const ICONS: Record<ProductProfileSectionId, LucideIcon> = {
  'raw-material': Layers,
  'packaging-material': Box,
  equipment: Wrench,
  'in-process-control': Settings,
  'analytical-report': FileText,
  'process-capability': Gauge,
  stability: FlaskConical,
  'holding-time': Clock,
  'other-data': Folder,
  'additional-data': Table,
  'deviation-report': TriangleAlert,
  'product-complaints': MessageSquare,
}

function useProfileMenus(productCode: string) {
  return useSyncExternalStore(subscribeProfileMenus, () => profileMenusSnapshot(productCode), () => profileMenusSnapshot(productCode))
}

export function ProductProfileNav({ productCode, onNavigate }: { productCode: string; onNavigate?: () => void }) {
  const menus = useProfileMenus(productCode)
  const navigate = useNavigate()
  const location = useLocation()
  const [adding, setAdding] = useState(false)
  const [name, setName] = useState('')
  const [menuError, setMenuError] = useState('')

  function addMenu() {
    try {
      const menu = addProfileMenu(productCode, name)
      setName('')
      setAdding(false)
      setMenuError('')
      onNavigate?.()
      navigate(productProfilePath(productCode, menu.id))
    } catch (err) {
      setMenuError(err instanceof Error ? err.message : 'The menu could not be added.')
    }
  }

  return (
    <nav className="sidebar-nav" aria-label="Product profile">
      {PRODUCT_PROFILE_SECTIONS.map((section) => {
        const Icon = ICONS[section.id]
        return (
          <NavLink
            key={section.id}
            to={productProfilePath(productCode, section.id)}
            className={({ isActive }) => (isActive ? 'sidebar-nav-item active' : 'sidebar-nav-item')}
            onClick={onNavigate}
          >
            <Icon size={iconSize.md} strokeWidth={iconStroke} aria-hidden />
            <span>{section.label}</span>
          </NavLink>
        )
      })}
      {menus.map((menu) => (
        <div className="sidebar-menu-row" key={menu.id}>
          <NavLink
            to={productProfilePath(productCode, menu.id)}
            className={({ isActive }) => (isActive ? 'sidebar-nav-item active' : 'sidebar-nav-item')}
            onClick={onNavigate}
          >
            <Files size={iconSize.md} strokeWidth={iconStroke} aria-hidden />
            <span>{menu.label}</span>
          </NavLink>
          <button
            type="button"
            className="sidebar-menu-remove"
            aria-label={`Remove ${menu.label}`}
            onClick={() => {
              removeProfileMenu(productCode, menu.id)
              if (location.pathname.endsWith(`/profile/${menu.id}`)) navigate(productProfilePath(productCode, 'other-data'))
            }}
          >
            ×
          </button>
        </div>
      ))}
      {adding ? (
        <form
          className="sidebar-menu-add"
          onSubmit={(event) => {
            event.preventDefault()
            addMenu()
          }}
        >
          <input aria-label="Menu name" value={name} onChange={(event) => setName(event.target.value)} placeholder="Menu name" required />
          {menuError ? <p className="m-0 text-sm">{menuError}</p> : null}
          <button type="submit" className="sidebar-nav-button">Add</button>
          <button type="button" className="sidebar-nav-button" onClick={() => { setAdding(false); setMenuError('') }}>Cancel</button>
        </form>
      ) : (
        <button type="button" className="sidebar-nav-button" onClick={() => setAdding(true)}>
          <Plus size={iconSize.md} strokeWidth={iconStroke} aria-hidden />
          <span>Add Menu</span>
        </button>
      )}
    </nav>
  )
}

export function ProductProfileRail({
  productCode,
  exiting,
  onExpand,
}: {
  productCode: string
  exiting: boolean
  onExpand: () => void
}) {
  const menus = useProfileMenus(productCode)
  return (
    <div className={['sidebar-hover-chrome', exiting ? 'is-exiting' : ''].filter(Boolean).join(' ')}>
      <Button
        type="text"
        className="sidebar-expand-fab"
        onClick={onExpand}
        aria-label="Expand sidebar"
        icon={<PanelLeft size={iconSize.sm} strokeWidth={iconStroke} aria-hidden />}
      />
      <nav className="sidebar-hover-rail" aria-label="Product profile">
        {PRODUCT_PROFILE_SECTIONS.map((section) => {
          const Icon = ICONS[section.id]
          return (
            <NavLink
              key={section.id}
              to={productProfilePath(productCode, section.id)}
              title={section.label}
              aria-label={section.label}
              className={({ isActive }) => (isActive ? 'sidebar-hover-rail-item is-active' : 'sidebar-hover-rail-item')}
            >
              <Icon size={iconSize.md} strokeWidth={iconStroke} aria-hidden />
            </NavLink>
          )
        })}
        {menus.map((menu) => (
          <NavLink
            key={menu.id}
            to={productProfilePath(productCode, menu.id)}
            title={menu.label}
            aria-label={menu.label}
            className={({ isActive }) => (isActive ? 'sidebar-hover-rail-item is-active' : 'sidebar-hover-rail-item')}
          >
            <Files size={iconSize.md} strokeWidth={iconStroke} aria-hidden />
          </NavLink>
        ))}
      </nav>
    </div>
  )
}
