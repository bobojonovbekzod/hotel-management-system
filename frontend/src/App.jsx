import { lazy, Suspense } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { Toaster } from 'react-hot-toast';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { ThemeProvider } from './contexts/ThemeContext';
import Layout from './components/Layout';
import LoginPage from './pages/LoginPage';
import PWAInstallPrompt from './components/common/PWAInstallPrompt';

// Admin pages (lazy)
const AdminExpensesPage = lazy(() => import('./pages/admin/ExpensesPage'));
const FrontDeskPage = lazy(() => import('./pages/admin/FrontDeskPage'));
const MySalaryPage = lazy(() => import('./pages/admin/MySalaryPage'));
const RentersPage = lazy(() => import('./pages/admin/RentersPage'));
const ReservationsPage = lazy(() => import('./pages/admin/ReservationsPage'));
const AdminBookingsPage = lazy(() => import('./pages/admin/BookingsPage'));
const AdminShiftPage = lazy(() => import('./pages/admin/ShiftPage'));
const AdminRoomsPage = lazy(() => import('./pages/admin/RoomsPage'));
const CheckInsPage = lazy(() => import('./pages/admin/CheckInsPage'));
const TransactionsPage = lazy(() => import('./pages/admin/TransactionsPage'));
const SettingsPage = lazy(() => import('./pages/owner/SettingsPage'));
const RoomAnalyticsPage = lazy(() => import('./pages/owner/RoomAnalyticsPage'));
const GuestRoomPortal = lazy(() => import('./pages/guest/GuestRoomPortal'));
const GuestRequestsPage = lazy(() => import('./pages/admin/GuestRequestsPage'));
const GuestFeedbacksPage = lazy(() => import('./pages/owner/GuestFeedbacksPage'));
const ReceiptsPage = lazy(() => import('./pages/admin/ReceiptsPage'));

// Owner/Director/Admin pages (lazy)
const CompaniesPage = lazy(() => import('./pages/superadmin/CompaniesPage'));
const OwnerDashboard = lazy(() => import('./pages/owner/DashboardPage'));
const AIAssistantPage = lazy(() => import('./pages/owner/AIAssistantPage'));
const MarketingPage = lazy(() => import('./pages/marketing/MarketingPage'));
const MarketingSmsPage = lazy(() => import('./pages/marketing/MarketingSms'));
const BranchesPage = lazy(() => import('./pages/owner/BranchesPage'));
const RoomsPage = lazy(() => import('./pages/owner/RoomsPage'));
const ShiftIssuesPage = lazy(() => import('./pages/owner/ShiftIssuesPage'));
const StaffPage = lazy(() => import('./pages/staff/StaffPage'));
const AttendancePage = lazy(() => import('./pages/admin/AttendancePage'));
const PayrollPage = lazy(() => import('./pages/owner/PayrollPage'));
const FinancePage = lazy(() => import('./pages/owner/FinancePage'));
const PaymentCalendarPage = lazy(() => import('./pages/owner/PaymentCalendarPage'));
const HRDashboardPage = lazy(() => import('./pages/owner/HRDashboardPage'));
const CandidatesPage = lazy(() => import('./pages/admin/CandidatesPage'));

// Inventory pages (lazy)
const InventoryPage = lazy(() => import('./pages/owner/InventoryPage'));
const RequestApprovalsPage = lazy(() => import('./pages/owner/RequestApprovalsPage'));
const InventoryRequestsPage = lazy(() => import('./pages/director/InventoryRequestsPage'));

// Tasks (Jira-like) (lazy)
const TasksPage = lazy(() => import('./pages/tasks/TasksPage'));
const IntegrationsPage = lazy(() => import('./pages/admin/IntegrationsPage'));

// Cleaner & Operator & Investor (lazy)
const CleaningTasksPage = lazy(() => import('./pages/shared/CleaningTasksPage'));
const CleanerDashboardPage = lazy(() => import('./pages/cleaner/CleanerDashboardPage'));
const OperatorStatsPage = lazy(() => import('./pages/operator/OperatorStatsPage'));
const OperatorPipelinePage = lazy(() => import('./pages/operator/OperatorPipelinePage'));
const OperatorRoomsPage = lazy(() => import('./pages/operator/OperatorRoomsPage'));
const OperatorCallsPage = lazy(() => import('./pages/operator/OperatorCallsPage'));
const InvestorDashboardPage = lazy(() => import('./pages/investor/InvestorDashboardPage'));

// Bot & Guest Public Pages (lazy)
const TelegramCameraPage = lazy(() => import('./pages/bot/TelegramCameraPage'));
const PrivacyPolicyPage = lazy(() => import('./pages/PrivacyPolicyPage'));
const GuestLinksPage = lazy(() => import('./pages/guest/GuestLinksPage'));

function PageLoader() {
  return (
    <div className="flex-1 flex items-center justify-center p-8 min-h-[50vh]">
      <div className="w-10 h-10 border-4 border-primary-500/20 border-t-primary-500 rounded-full animate-spin" />
    </div>
  );
}

function ProtectedRoute({ children, allowedRoles }) {
  const { user, loading } = useAuth();
  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="w-12 h-12 border-4 border-primary-500/30 border-t-primary-500 rounded-full animate-spin" />
      </div>
    );
  }
  if (!user) return <Navigate to="/login" replace />;
  if (allowedRoles && !allowedRoles.includes(user.role)) {
    return <Navigate to={getDefaultRoute(user.role)} replace />;
  }
  return (
    <Layout>
      <Suspense fallback={<PageLoader />}>
        {children}
      </Suspense>
    </Layout>
  );
}

function getDefaultRoute(role) {
  if (role === 'superadmin') return '/superadmin/companies';
  if (role === 'owner') return '/owner/dashboard';
  if (role === 'supervisor') return '/supervisor/dashboard';
  if (role === 'director') return '/director/dashboard';
  if (role === 'admin') return '/admin/front-desk';
  if (role === 'hr') return '/owner/hr';
  if (role === 'cleaner') return '/cleaner/dashboard';
  if (role === 'operator') return '/operator/statistics';
  if (role === 'investor') return '/investor/dashboard';
  if (role === 'marketer') return '/marketing/dashboard';
  return '/login';
}

function AppRoutes() {
  const { user } = useAuth();
  return (
    <Suspense fallback={<PageLoader />}>
      <Routes>
        <Route path="/login" element={!user ? <LoginPage /> : <Navigate to={getDefaultRoute(user.role)} replace />} />
        <Route path="/privacy-policy" element={<PrivacyPolicyPage />} />
        <Route path="/privacy" element={<PrivacyPolicyPage />} />
        <Route path="/data-deletion" element={<PrivacyPolicyPage />} />
        {/* Public Guest Room QR Portal - No Auth Required */}
        <Route path="/room/:branchId/:roomNumber" element={<GuestRoomPortal />} />
      <Route path="/guest/:branchId/:roomNumber" element={<GuestRoomPortal />} />
      <Route path="/guest-links" element={<GuestLinksPage />} />

      {/* Admin / Reception Guest Requests & AI Concierge */}
      <Route path="/admin/guest-requests" element={
        <ProtectedRoute allowedRoles={['admin', 'director', 'owner', 'supervisor']}>
          <GuestRequestsPage />
        </ProtectedRoute>
      } />

      <Route path="/tasks" element={
        <ProtectedRoute allowedRoles={['owner', 'director', 'admin', 'supervisor']}>
          <TasksPage />
        </ProtectedRoute>
      } />

      <Route path="/investor/dashboard" element={
        <ProtectedRoute allowedRoles={['investor', 'owner', 'director']}>
          <InvestorDashboardPage view="dashboard" />
        </ProtectedRoute>
      } />
      <Route path="/investor/cashflow" element={
        <ProtectedRoute allowedRoles={['investor', 'owner', 'director']}>
          <InvestorDashboardPage view="cashflow" />
        </ProtectedRoute>
      } />
      <Route path="/investor/profit" element={
        <ProtectedRoute allowedRoles={['investor', 'owner', 'director']}>
          <InvestorDashboardPage view="profit" />
        </ProtectedRoute>
      } />

      <Route path="/cleaner/dashboard" element={
        <ProtectedRoute allowedRoles={['cleaner']}>
          <CleanerDashboardPage />
        </ProtectedRoute>
      } />

      <Route path="/operator/statistics" element={
        <ProtectedRoute allowedRoles={['operator', 'owner', 'director']}>
          <OperatorStatsPage />
        </ProtectedRoute>
      } />

      <Route path="/operator/pipeline" element={
        <ProtectedRoute allowedRoles={['operator', 'owner', 'director']}>
          <OperatorPipelinePage />
        </ProtectedRoute>
      } />

      <Route path="/operator/rooms" element={
        <ProtectedRoute allowedRoles={['operator', 'owner', 'director']}>
          <OperatorRoomsPage />
        </ProtectedRoute>
      } />

      <Route path="/operator/calls" element={
        <ProtectedRoute allowedRoles={['operator', 'owner', 'director']}>
          <OperatorCallsPage />
        </ProtectedRoute>
      } />

      <Route path="/operator/dashboard" element={<Navigate to="/operator/statistics" replace />} />

      <Route path="/" element={<Navigate to={getDefaultRoute(user?.role)} replace />} />

      {/* Super Admin routes */}
      <Route path="/superadmin/companies" element={
        <ProtectedRoute allowedRoles={['superadmin']}>
          <CompaniesPage />
        </ProtectedRoute>
      } />

      {/* Admin routes */}
      <Route path="/admin/front-desk" element={
        <ProtectedRoute allowedRoles={['admin']}>
          <FrontDeskPage />
        </ProtectedRoute>
      } />
      <Route path="/admin/renters" element={
        <ProtectedRoute allowedRoles={['admin']}>
          <RentersPage />
        </ProtectedRoute>
      } />
      <Route path="/admin/reservations" element={
        <ProtectedRoute allowedRoles={['admin']}>
          <ReservationsPage />
        </ProtectedRoute>
      } />
      <Route path="/admin/bookings" element={
        <ProtectedRoute allowedRoles={['admin']}>
          <AdminBookingsPage />
        </ProtectedRoute>
      } />
      <Route path="/admin/shifts" element={
        <ProtectedRoute allowedRoles={['admin']}>
          <AdminShiftPage />
        </ProtectedRoute>
      } />
      <Route path="/admin/expenses" element={
        <ProtectedRoute allowedRoles={['admin', 'director', 'owner']}>
          <AdminExpensesPage />
        </ProtectedRoute>
      } />
      <Route path="/admin/salary" element={
        <ProtectedRoute allowedRoles={['admin']}>
          <MySalaryPage />
        </ProtectedRoute>
      } />
      <Route path="/admin/cleaning-tasks" element={
        <ProtectedRoute allowedRoles={['admin']}>
          <CleaningTasksPage />
        </ProtectedRoute>
      } />
      <Route path="/admin/attendance" element={
        <ProtectedRoute allowedRoles={['admin', 'director', 'owner', 'supervisor']}>
          <AttendancePage />
        </ProtectedRoute>
      } />
      <Route path="/admin/receipts" element={
        <ProtectedRoute allowedRoles={['admin', 'director', 'supervisor']}>
          <ReceiptsPage />
        </ProtectedRoute>
      } />
      <Route path="/director/receipts" element={
        <ProtectedRoute allowedRoles={['director', 'admin']}>
          <ReceiptsPage />
        </ProtectedRoute>
      } />
      <Route path="/supervisor/receipts" element={
        <ProtectedRoute allowedRoles={['supervisor', 'director']}>
          <ReceiptsPage />
        </ProtectedRoute>
      } />
      <Route path="/admin/candidates" element={
        <ProtectedRoute allowedRoles={['director', 'owner', 'hr']}>
          <CandidatesPage />
        </ProtectedRoute>
      } />
      <Route path="/owner/candidates" element={
        <ProtectedRoute allowedRoles={['director', 'owner', 'hr']}>
          <CandidatesPage />
        </ProtectedRoute>
      } />
      <Route path="/director/candidates" element={
        <ProtectedRoute allowedRoles={['director', 'owner', 'hr']}>
          <CandidatesPage />
        </ProtectedRoute>
      } />


      {/* Director routes (reuse same pages with director auth) */}
      <Route path="/director/dashboard" element={
        <ProtectedRoute allowedRoles={['director', 'owner']}>
          <OwnerDashboard />
        </ProtectedRoute>
      } />
      <Route path="/director/rooms" element={
        <ProtectedRoute allowedRoles={['director', 'owner']}>
          <FrontDeskPage />
        </ProtectedRoute>
      } />
      <Route path="/director/renters" element={
        <ProtectedRoute allowedRoles={['director', 'owner']}>
          <RentersPage />
        </ProtectedRoute>
      } />
      <Route path="/director/reservations" element={
        <ProtectedRoute allowedRoles={['director', 'owner']}>
          <ReservationsPage />
        </ProtectedRoute>
      } />
      <Route path="/director/bookings" element={
        <ProtectedRoute allowedRoles={['director', 'owner']}>
          <AdminBookingsPage />
        </ProtectedRoute>
      } />
      <Route path="/director/expenses" element={
        <ProtectedRoute allowedRoles={['director', 'owner']}>
          <AdminExpensesPage />
        </ProtectedRoute>
      } />

      <Route path="/director/payroll" element={
        <ProtectedRoute allowedRoles={['director', 'owner']}>
          <PayrollPage />
        </ProtectedRoute>
      } />
      <Route path="/director/staff" element={
        <ProtectedRoute allowedRoles={['director', 'owner', 'hr']}>
          <StaffPage />
        </ProtectedRoute>
      } />
      <Route path="/director/shift-issues" element={
        <ProtectedRoute allowedRoles={['director', 'owner']}>
          <ShiftIssuesPage />
        </ProtectedRoute>
      } />
      <Route path="/director/transactions" element={
        <ProtectedRoute allowedRoles={['director', 'owner']}>
          <TransactionsPage />
        </ProtectedRoute>
      } />
      {/* Route removed for director */ }
      <Route path="/director/attendance" element={
        <ProtectedRoute allowedRoles={['director', 'owner']}>
          <AttendancePage />
        </ProtectedRoute>
      } />
      <Route path="/director/cleaning-tasks" element={
        <ProtectedRoute allowedRoles={['director', 'owner']}>
          <CleaningTasksPage />
        </ProtectedRoute>
      } />
      <Route path="/director/inventory-requests" element={
        <ProtectedRoute allowedRoles={['director', 'admin']}>
          <InventoryRequestsPage />
        </ProtectedRoute>
      } />
      <Route path="/director/guest-feedbacks" element={
        <ProtectedRoute allowedRoles={['director', 'owner', 'superadmin']}>
          <GuestFeedbacksPage />
        </ProtectedRoute>
      } />

      {/* Owner routes */}
      <Route path="/owner/guest-feedbacks" element={
        <ProtectedRoute allowedRoles={['owner', 'superadmin']}>
          <GuestFeedbacksPage />
        </ProtectedRoute>
      } />
      <Route path="/owner/dashboard" element={
        <ProtectedRoute allowedRoles={['owner']}>
          <OwnerDashboard />
        </ProtectedRoute>
      } />
      <Route path="/marketing/dashboard" element={
        <ProtectedRoute allowedRoles={['marketer', 'owner', 'superadmin']}>
          <MarketingPage />
        </ProtectedRoute>
      } />
      <Route path="/marketing/sms" element={
        <ProtectedRoute allowedRoles={['marketer', 'owner', 'superadmin']}>
          <MarketingSmsPage />
        </ProtectedRoute>
      } />
      <Route path="/owner/ai-assistant" element={
        <ProtectedRoute allowedRoles={['owner', 'superadmin']}>
          <AIAssistantPage />
        </ProtectedRoute>
      } />
      <Route path="/owner/branches" element={
        <ProtectedRoute allowedRoles={['owner']}>
          <BranchesPage />
        </ProtectedRoute>
      } />
      <Route path="/owner/rooms" element={
        <ProtectedRoute allowedRoles={['owner']}>
          <RoomsPage />
        </ProtectedRoute>
      } />
      <Route path="/owner/staff" element={
        <ProtectedRoute allowedRoles={['owner', 'hr']}>
          <StaffPage />
        </ProtectedRoute>
      } />
      <Route path="/owner/payroll" element={
        <ProtectedRoute allowedRoles={['owner']}>
          <PayrollPage />
        </ProtectedRoute>
      } />
      <Route path="/owner/finance" element={
        <ProtectedRoute allowedRoles={['owner']}>
          <FinancePage />
        </ProtectedRoute>
      } />
      <Route path="/owner/payment-calendar" element={
        <ProtectedRoute allowedRoles={['owner']}>
          <PaymentCalendarPage />
        </ProtectedRoute>
      } />
      <Route path="/owner/hr" element={
        <ProtectedRoute allowedRoles={['owner', 'hr']}>
          <HRDashboardPage />
        </ProtectedRoute>
      } />
      <Route path="/owner/attendance" element={
        <ProtectedRoute allowedRoles={['owner']}>
          <AttendancePage />
        </ProtectedRoute>
      } />
      <Route path="/owner/cleaning-tasks" element={
        <ProtectedRoute allowedRoles={['owner']}>
          <CleaningTasksPage />
        </ProtectedRoute>
      } />
      <Route path="/owner/room-analytics" element={
        <ProtectedRoute allowedRoles={['owner', 'director']}>
          <RoomAnalyticsPage />
        </ProtectedRoute>
      } />
      <Route path="/owner/transactions" element={
        <ProtectedRoute allowedRoles={['owner']}>
          <TransactionsPage />
        </ProtectedRoute>
      } />
      <Route path="/owner/expenses" element={
        <ProtectedRoute allowedRoles={['owner']}>
          <AdminExpensesPage />
        </ProtectedRoute>
      } />
      <Route path="/owner/settings" element={
        <ProtectedRoute allowedRoles={['owner']}>
          <SettingsPage />
        </ProtectedRoute>
      } />
      <Route path="/owner/shift-issues" element={
        <ProtectedRoute allowedRoles={['owner', 'hr']}>
          <ShiftIssuesPage />
        </ProtectedRoute>
      } />
      <Route path="/owner/reports" element={
        <ProtectedRoute allowedRoles={['owner']}>
          <OwnerDashboard />
        </ProtectedRoute>
      } />
      <Route path="/owner/bookings" element={
        <ProtectedRoute allowedRoles={['owner', 'superadmin']}>
          <AdminBookingsPage />
        </ProtectedRoute>
      } />
      <Route path="/owner/inventory" element={
        <ProtectedRoute allowedRoles={['owner', 'superadmin']}>
          <InventoryPage />
        </ProtectedRoute>
      } />
      <Route path="/owner/inventory-approvals" element={
        <ProtectedRoute allowedRoles={['owner', 'superadmin']}>
          <RequestApprovalsPage />
        </ProtectedRoute>
      } />

      {/* Supervisor routes */}
      <Route path="/supervisor/dashboard" element={
        <ProtectedRoute allowedRoles={['supervisor', 'owner']}>
          <OwnerDashboard />
        </ProtectedRoute>
      } />
      <Route path="/supervisor/rooms" element={
        <ProtectedRoute allowedRoles={['supervisor', 'owner']}>
          <AdminRoomsPage />
        </ProtectedRoute>
      } />
      <Route path="/supervisor/checkin" element={
        <ProtectedRoute allowedRoles={['supervisor', 'owner']}>
          <CheckInsPage />
        </ProtectedRoute>
      } />
      <Route path="/supervisor/bookings" element={
        <ProtectedRoute allowedRoles={['supervisor', 'owner']}>
          <AdminBookingsPage />
        </ProtectedRoute>
      } />
      <Route path="/supervisor/expenses" element={
        <ProtectedRoute allowedRoles={['supervisor', 'owner']}>
          <AdminExpensesPage />
        </ProtectedRoute>
      } />
      <Route path="/supervisor/shifts" element={
        <ProtectedRoute allowedRoles={['supervisor', 'owner']}>
          <AdminShiftPage />
        </ProtectedRoute>
      } />
      <Route path="/supervisor/staff" element={
        <ProtectedRoute allowedRoles={['supervisor', 'owner']}>
          <StaffPage />
        </ProtectedRoute>
      } />
      <Route path="/supervisor/branches" element={
        <ProtectedRoute allowedRoles={['supervisor', 'owner']}>
          <BranchesPage />
        </ProtectedRoute>
      } />
      <Route path="/supervisor/reports" element={
        <ProtectedRoute allowedRoles={['supervisor', 'owner']}>
          <OwnerDashboard />
        </ProtectedRoute>
      } />

      {/* Superadmin routes */}
      <Route path="/superadmin/companies" element={
        <ProtectedRoute allowedRoles={['superadmin']}>
          <CompaniesPage />
        </ProtectedRoute>
      } />

      {/* Global Settings */}
      <Route path="/settings" element={
        <ProtectedRoute allowedRoles={['superadmin', 'owner', 'director', 'admin', 'supervisor']}>
          <SettingsPage />
        </ProtectedRoute>
      } />

      {/* Default redirect */}
      <Route path="/" element={<Navigate to="/login" replace />} />
      <Route path="*" element={<Navigate to="/login" replace />} />
    </Routes>
    </Suspense>
  );
}

import { Users, Building2, Construction } from 'lucide-react';

function StaffPlaceholder() {
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-slate-900 flex items-center gap-2">
        <Users className="text-primary-400" /> Xodimlar
      </h1>
      <div className="card py-16 text-center">
        <Construction className="w-16 h-16 mx-auto text-slate-700 mb-4" />
        <p className="text-slate-600 text-lg">Bu bo'lim tez orada qo'shiladi</p>
        <p className="text-slate-600 text-sm mt-2">Xodimlar maoshi va davomati (Face ID) bo'limi</p>
      </div>
    </div>
  );
}

import { SipProvider } from './contexts/SipContext';

export default function App() {
  return (
    <BrowserRouter>
      <ThemeProvider>
        <AuthProvider>
          <SipProvider>
            <PWAInstallPrompt />
            <Toaster
              position="top-right"
              toastOptions={{
                style: {
                  background: '#0f1629',
                  color: '#fff',
                  border: '1px solid #334155',
                  borderRadius: '12px',
                },
                success: { iconTheme: { primary: '#10b981', secondary: '#fff' } },
                error: { iconTheme: { primary: '#ef4444', secondary: '#fff' } },
              }}
            />
            <AppRoutes />
          </SipProvider>
        </AuthProvider>
      </ThemeProvider>
    </BrowserRouter>
  );
}
