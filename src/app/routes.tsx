import { Route, Routes } from 'react-router-dom'

import { ProtectedRoute } from '../components/auth/ProtectedRoute'
import { MenuPermissionRoute } from '../components/auth/MenuPermissionRoute'
import { VrmsAppLayout } from '../components/layout/VrmsAppLayout'
import { VrmsAppProvider } from '../context/VrmsAppContext'
import { VmpAppProvider } from '../context/VmpAppContext'
import { LoginPage } from '../pages/LoginPage'
import { SignUpPage } from '../pages/SignUpPage'
import { ForgotPasswordPage } from '../pages/ForgotPasswordPage'
import { ResetPasswordPage } from '../pages/ResetPasswordPage'
import { PrivacyNoticePage } from '../pages/PrivacyNoticePage'
import { TermsOfUsePage } from '../pages/TermsOfUsePage'
import { RefundCancelPage } from '../pages/RefundCancelPage'
import { EsignConsentPage } from '../pages/EsignConsentPage'
import { EdocPublicVerifyPage } from '../pages/edoc/EdocPublicVerifyPage'
import { AccountSettingsPage } from '../pages/AccountSettingsPage'
import { EdocPricingPage } from '../pages/edoc/EdocPricingPage'
import { EdocBillingSettingsPage } from '../pages/edoc/EdocBillingSettingsPage'
import { EdocBillingCancelledPage, EdocBillingSuccessPage } from '../pages/edoc/EdocBillingReturnPage'
import { VrmsDashboardPage } from '../pages/vrms/VrmsDashboardPage'
import { VrmsRoutingPage } from '../pages/vrms/VrmsRoutingPage'
import { VrmsDatabasePage } from '../pages/vrms/VrmsDatabasePage'
import { VrmsAuditPage } from '../pages/vrms/VrmsAuditPage'
import { VrmsRegistryPage } from '../pages/vrms/VrmsRegistryPage'
import { EquipmentProfilePage } from '../pages/vmp/EquipmentProfilePage'
import { EquipmentMasterlistPage } from '../pages/vmp/EquipmentMasterlistPage'
import { EquipmentReportPage } from '../pages/vmp/EquipmentReportPage'
import { VmpModulePage } from '../pages/vmp/VmpModulePage'
import { VmpAuditPage } from '../pages/vmp/VmpAuditPage'
import { VmpMasterlistFormPage } from '../pages/vmp/VmpMasterlistFormPage'
import { VmpDatabasePage } from '../pages/vmp/VmpDatabasePage'
import { VmpFieldOptionsPage } from '../pages/vmp/VmpFieldOptionsPage'
import { EdocAdministrationPage } from '../pages/edoc/EdocAdministrationPage'
import { EdocAuditPage } from '../pages/edoc/EdocAuditPage'
import { EdocCreateDocumentPage } from '../pages/edoc/EdocCreateDocumentPage'
import { EdocDashboardPage } from '../pages/edoc/EdocDashboardPage'
import { EdocDocumentsPage } from '../pages/edoc/EdocDocumentsPage'
import { EdocDocumentViewPage } from '../pages/edoc/EdocDocumentViewPage'
import { EdocInboxPage } from '../pages/edoc/EdocInboxPage'
import { EdocReportsPage } from '../pages/edoc/EdocReportsPage'
import { EdocRoutingTemplatesPage } from '../pages/edoc/EdocRoutingTemplatesPage'
import { EdocWorkspacePage } from '../pages/edoc/EdocWorkspacePage'
import { ApqrDashboardPage } from '../pages/apqr/ApqrDashboardPage'
import { ApqrClientRegistryPage } from '../pages/apqr/ApqrClientRegistryPage'
import { ApqrSchedulerPage } from '../pages/apqr/ApqrSchedulerPage'
import { ApqrDatabasePage } from '../pages/apqr/ApqrDatabasePage'
import { ApqrFormPage } from '../pages/apqr/ApqrFormPage'
import { ApqrAuditPage } from '../pages/apqr/ApqrAuditPage'
import { CpvEnabledRoute } from '../components/cpv/CpvEnabledRoute'
import { CpvAuditPage } from '../pages/cpv/CpvAuditPage'
import { CpvBatchesPanel } from '../pages/cpv/CpvBatchesPanel'
import { CpvProductDashboardPanel } from '../pages/cpv/CpvProductDashboardPanel'
import { CpvProductProfilePage } from '../pages/cpv/CpvProductProfilePage'
import { CpvProductWorkspacePage } from '../pages/cpv/CpvProductWorkspacePage'
import { CpvEquipmentProfilePage, CpvMaterialProfilePage } from '../pages/cpv/CpvCatalogPages'
import { CpvProductsPage } from '../pages/cpv/CpvProductsPage'
import { CpvProtocolsPage } from '../pages/cpv/CpvProtocolsPage'
import { CpvReportsPage } from '../pages/cpv/CpvReportsPage'
import { CpvEquipmentPanel } from '../pages/cpv/CpvEquipmentPanel'
import { CpvEventPanel } from '../pages/cpv/CpvEventPanel'
import { CpvHoldTimePanel } from '../pages/cpv/CpvHoldTimePanel'
import { CpvImprovementPanel } from '../pages/cpv/CpvImprovementPanel'
import { CpvMaterialsPanel } from '../pages/cpv/CpvMaterialsPanel'
import { CpvStabilityPanel } from '../pages/cpv/CpvStabilityPanel'
import { CpvTestPanel } from '../pages/cpv/CpvTestPanel'
import { UserManagementPage } from '../pages/admin/UserManagementPage'
import { NotFoundPage } from '../pages/NotFoundPage'

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/signup" element={<SignUpPage />} />
      <Route path="/forgot-password" element={<ForgotPasswordPage />} />
      <Route path="/reset-password" element={<ResetPasswordPage />} />
      <Route path="/privacy" element={<PrivacyNoticePage />} />
      <Route path="/terms" element={<TermsOfUsePage />} />
      <Route path="/refunds" element={<RefundCancelPage />} />
      <Route path="/esign-consent" element={<EsignConsentPage />} />
      <Route path="/verify" element={<EdocPublicVerifyPage />} />
      <Route path="/verify/:code" element={<EdocPublicVerifyPage />} />

      <Route
        path="/"
        element={
          <ProtectedRoute>
            <VrmsAppProvider>
              <VmpAppProvider>
                <VrmsAppLayout />
              </VmpAppProvider>
            </VrmsAppProvider>
          </ProtectedRoute>
        }
      >
        <Route
          index
          element={
            <MenuPermissionRoute menuId="dashboard">
              <VrmsDashboardPage />
            </MenuPermissionRoute>
          }
        />
        <Route
          path="routing"
          element={
            <MenuPermissionRoute menuId="routing">
              <VrmsRoutingPage />
            </MenuPermissionRoute>
          }
        />
        <Route
          path="database"
          element={
            <MenuPermissionRoute menuId="database">
              <VrmsDatabasePage />
            </MenuPermissionRoute>
          }
        />
        <Route
          path="audit"
          element={
            <MenuPermissionRoute menuId="audit">
              <VrmsAuditPage />
            </MenuPermissionRoute>
          }
        />
        <Route
          path="registry"
          element={
            <MenuPermissionRoute menuId="registry">
              <VrmsRegistryPage />
            </MenuPermissionRoute>
          }
        />
        <Route
          path="vmp/equipment"
          element={
            <MenuPermissionRoute menuId="vmp-equipment">
              <EquipmentMasterlistPage />
            </MenuPermissionRoute>
          }
        />
        <Route
          path="vmp/equipment/report"
          element={
            <MenuPermissionRoute menuId="vmp-equipment">
              <EquipmentReportPage />
            </MenuPermissionRoute>
          }
        />
        <Route
          path="vmp/masterlist"
          element={
            <MenuPermissionRoute menuId="vmp-masterlist">
              <VmpMasterlistFormPage />
            </MenuPermissionRoute>
          }
        />
        <Route
          path="vmp/equipment-profile"
          element={
            <MenuPermissionRoute menuId="vmp-equipment-profile">
              <EquipmentProfilePage />
            </MenuPermissionRoute>
          }
        />
        <Route
          path="vmp/risk-assessment"
          element={
            <MenuPermissionRoute menuId="vmp-risk-assessment">
              <VmpModulePage module="Risk Assessment" />
            </MenuPermissionRoute>
          }
        />
        <Route
          path="vmp/timeline"
          element={
            <MenuPermissionRoute menuId="vmp-timeline">
              <VmpModulePage module="Timeline" />
            </MenuPermissionRoute>
          }
        />
        <Route
          path="vmp/database"
          element={
            <MenuPermissionRoute menuId="vmp-database">
              <VmpDatabasePage />
            </MenuPermissionRoute>
          }
        />
        <Route
          path="vmp/field-options"
          element={
            <MenuPermissionRoute menuId="registry">
              <VmpFieldOptionsPage />
            </MenuPermissionRoute>
          }
        />
        <Route
          path="vmp/audit"
          element={
            <MenuPermissionRoute menuId="vmp-audit">
              <VmpAuditPage />
            </MenuPermissionRoute>
          }
        />
        <Route
          path="edoc"
          element={
            <MenuPermissionRoute menuId="edoc-dashboard">
              <EdocDashboardPage />
            </MenuPermissionRoute>
          }
        />
        <Route
          path="edoc/inbox"
          element={
            <MenuPermissionRoute menuId="edoc-inbox">
              <EdocInboxPage />
            </MenuPermissionRoute>
          }
        />
        <Route
          path="edoc/my-documents"
          element={
            <MenuPermissionRoute menuId="edoc-my-documents">
              <EdocDocumentsPage scope="my" title="My Documents" />
            </MenuPermissionRoute>
          }
        />
        <Route
          path="edoc/documents"
          element={
            <MenuPermissionRoute menuId="edoc-all-documents">
              <EdocDocumentsPage scope="all" title="All Documents" />
            </MenuPermissionRoute>
          }
        />
        <Route
          path="edoc/view/:documentId"
          element={
            <MenuPermissionRoute
              anyOfMenuIds={[
                'edoc-my-documents',
                'edoc-all-documents',
                'edoc-returned',
                'edoc-completed',
                'edoc-dashboard',
              ]}
            >
              <EdocDocumentViewPage />
            </MenuPermissionRoute>
          }
        />
        <Route
          path="edoc/create"
          element={
            <MenuPermissionRoute menuId="edoc-create">
              <EdocCreateDocumentPage />
            </MenuPermissionRoute>
          }
        />
        <Route
          path="edoc/returned"
          element={
            <MenuPermissionRoute menuId="edoc-returned">
              <EdocDocumentsPage scope="returned" title="Returned Documents" />
            </MenuPermissionRoute>
          }
        />
        <Route
          path="edoc/completed"
          element={
            <MenuPermissionRoute menuId="edoc-completed">
              <EdocDocumentsPage scope="completed" title="Completed Documents" />
            </MenuPermissionRoute>
          }
        />
        <Route
          path="edoc/templates"
          element={
            <MenuPermissionRoute menuId="edoc-routing-templates">
              <EdocRoutingTemplatesPage />
            </MenuPermissionRoute>
          }
        />
        <Route
          path="edoc/reports"
          element={
            <MenuPermissionRoute menuId="edoc-reports">
              <EdocReportsPage />
            </MenuPermissionRoute>
          }
        />
        <Route
          path="edoc/audit"
          element={
            <MenuPermissionRoute menuId="edoc-audit">
              <EdocAuditPage />
            </MenuPermissionRoute>
          }
        />
        <Route
          path="edoc/admin"
          element={
            <MenuPermissionRoute menuId="edoc-admin">
              <EdocAdministrationPage />
            </MenuPermissionRoute>
          }
        />
        <Route
          path="edoc/workspace/:assignmentId"
          element={
            <MenuPermissionRoute menuId="edoc-inbox">
              <EdocWorkspacePage />
            </MenuPermissionRoute>
          }
        />
        <Route
          path="apqr"
          element={
            <MenuPermissionRoute menuId="apqr-dashboard">
              <ApqrDashboardPage />
            </MenuPermissionRoute>
          }
        />
        <Route
          path="apqr/registry"
          element={
            <MenuPermissionRoute menuId="apqr-registry">
              <ApqrClientRegistryPage />
            </MenuPermissionRoute>
          }
        />
        <Route
          path="apqr/scheduler"
          element={
            <MenuPermissionRoute menuId="apqr-scheduler">
              <ApqrSchedulerPage />
            </MenuPermissionRoute>
          }
        />
        <Route
          path="apqr/database"
          element={
            <MenuPermissionRoute menuId="apqr-database">
              <ApqrDatabasePage />
            </MenuPermissionRoute>
          }
        />
        <Route
          path="apqr/form"
          element={
            <MenuPermissionRoute menuId="apqr-form">
              <ApqrFormPage />
            </MenuPermissionRoute>
          }
        />
        <Route
          path="apqr/audit"
          element={
            <MenuPermissionRoute menuId="apqr-audit">
              <ApqrAuditPage />
            </MenuPermissionRoute>
          }
        />
        <Route
          path="cpv/equipment-profile"
          element={
            <MenuPermissionRoute menuId="cpv-equipment-profile">
              <CpvEnabledRoute>
                <CpvEquipmentProfilePage />
              </CpvEnabledRoute>
            </MenuPermissionRoute>
          }
        />
        <Route
          path="cpv/material-profile"
          element={
            <MenuPermissionRoute menuId="cpv-material-profile">
              <CpvEnabledRoute>
                <CpvMaterialProfilePage />
              </CpvEnabledRoute>
            </MenuPermissionRoute>
          }
        />
        <Route
          path="cpv/products"
          element={
            <MenuPermissionRoute menuId="cpv-products">
              <CpvEnabledRoute>
                <CpvProductsPage />
              </CpvEnabledRoute>
            </MenuPermissionRoute>
          }
        />
        <Route
          path="cpv/products/:productCode/profile/:section"
          element={
            <MenuPermissionRoute menuId="cpv-products">
              <CpvEnabledRoute>
                <CpvProductProfilePage />
              </CpvEnabledRoute>
            </MenuPermissionRoute>
          }
        />
        <Route
          path="cpv/products/:productId"
          element={
            <MenuPermissionRoute menuId="cpv-products">
              <CpvEnabledRoute>
                <CpvProductWorkspacePage />
              </CpvEnabledRoute>
            </MenuPermissionRoute>
          }
        >
          <Route index element={<CpvProductDashboardPanel />} />
          <Route path="batches" element={<CpvBatchesPanel />} />
          <Route path="raw-materials" element={<CpvMaterialsPanel kind="rm" />} />
          <Route path="packaging-materials" element={<CpvMaterialsPanel kind="pm" />} />
          <Route path="equipment" element={<CpvEquipmentPanel />} />
          <Route path="ipc" element={<CpvTestPanel kind="ipc" />} />
          <Route path="analytical" element={<CpvTestPanel kind="analytical" />} />
          <Route path="stability" element={<CpvStabilityPanel />} />
          <Route path="hold-time" element={<CpvHoldTimePanel />} />
          <Route path="cnf" element={<CpvEventPanel kind="cnf" />} />
          <Route path="complaints" element={<CpvEventPanel kind="complaint" />} />
          <Route path="deviations" element={<CpvEventPanel kind="deviation" />} />
          <Route path="improvements" element={<CpvImprovementPanel />} />
        </Route>
        <Route
          path="cpv/reports"
          element={
            <MenuPermissionRoute menuId="cpv-reports">
              <CpvEnabledRoute>
                <CpvReportsPage />
              </CpvEnabledRoute>
            </MenuPermissionRoute>
          }
        />
        <Route
          path="cpv/protocols"
          element={
            <MenuPermissionRoute menuId="cpv-protocols">
              <CpvEnabledRoute>
                <CpvProtocolsPage />
              </CpvEnabledRoute>
            </MenuPermissionRoute>
          }
        />
        <Route
          path="cpv/audit"
          element={
            <MenuPermissionRoute menuId="cpv-audit">
              <CpvEnabledRoute>
                <CpvAuditPage />
              </CpvEnabledRoute>
            </MenuPermissionRoute>
          }
        />
        <Route
          path="admin/users"
          element={
            <MenuPermissionRoute menuId="user-management">
              <UserManagementPage />
            </MenuPermissionRoute>
          }
        />
        <Route path="account" element={<AccountSettingsPage />} />
        <Route path="pricing" element={<EdocPricingPage />} />
        <Route path="settings/billing" element={<EdocBillingSettingsPage />} />
        <Route path="billing/success" element={<EdocBillingSuccessPage />} />
        <Route path="billing/cancelled" element={<EdocBillingCancelledPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  )
}
