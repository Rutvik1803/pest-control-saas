import { lazy, type ComponentType } from 'react'
import { Route, Routes } from 'react-router'

import { RoleShell } from '@/app/RoleShell'
import { RequireAuth, RequireRole } from '@/features/auth/guards'
import { LoginPage } from '@/features/auth/LoginPage'
import { OverviewPage } from '@/features/overview/OverviewPage'
import { TodayPage } from '@/features/today/TodayPage'
import { More } from '@/pages/More'
import { NotFound } from '@/pages/NotFound'

/**
 * Every screen except the ones people land on (sign-in, Home, a technician's Today) is its own piece, loaded the first time it is
 * opened. The service worker saves all the pieces when the app is installed, so a screen not yet visited still opens offline.
 */
function screen<M extends Record<string, ComponentType>>(load: () => Promise<M>, name: keyof M & string) {
  return lazy(async () => ({ default: (await load())[name] as ComponentType }))
}
const AccountPage = screen(() => import('@/features/auth/AccountPage'), 'AccountPage')
const ActivityPage = screen(() => import('@/features/activity/ActivityPage'), 'ActivityPage')
const BillPage = screen(() => import('@/features/bills/BillPage'), 'BillPage')
const BusinessPage = screen(() => import('@/features/business/BusinessPage'), 'BusinessPage')
const ChangePasswordPage = screen(() => import('@/features/auth/ChangePasswordPage'), 'ChangePasswordPage')
const CustomerPage = screen(() => import('@/features/customers/CustomerPage'), 'CustomerPage')
const CustomersPage = screen(() => import('@/features/customers/CustomersPage'), 'CustomersPage')
const EditCustomerPage = screen(() => import('@/features/customers/EditCustomerPage'), 'EditCustomerPage')
const EditJobPage = screen(() => import('@/features/jobs/EditJobPage'), 'EditJobPage')
const EditServicePage = screen(() => import('@/features/prices/EditServicePage'), 'EditServicePage')
const JobPage = screen(() => import('@/features/jobs/JobPage'), 'JobPage')
const JobsPage = screen(() => import('@/features/jobs/JobsPage'), 'JobsPage')
const MemberPage = screen(() => import('@/features/team/MemberPage'), 'MemberPage')
const MoneyPage = screen(() => import('@/features/bills/MoneyPage'), 'MoneyPage')
const NewCustomerPage = screen(() => import('@/features/customers/NewCustomerPage'), 'NewCustomerPage')
const NewJobPage = screen(() => import('@/features/jobs/NewJobPage'), 'NewJobPage')
const NewMemberPage = screen(() => import('@/features/team/NewMemberPage'), 'NewMemberPage')
const NewServicePage = screen(() => import('@/features/prices/NewServicePage'), 'NewServicePage')
const PayoutsPage = screen(() => import('@/features/payouts/PayoutsPage'), 'PayoutsPage')
const PriceListPage = screen(() => import('@/features/prices/PriceListPage'), 'PriceListPage')
const QuotePage = screen(() => import('@/features/quote/QuotePage'), 'QuotePage')
const ReceiptPage = screen(() => import('@/features/payouts/ReceiptPage'), 'ReceiptPage')
const RemindersPage = screen(() => import('@/features/reminders/RemindersPage'), 'RemindersPage')
const SettingsPage = screen(() => import('@/features/reminders/SettingsPage'), 'SettingsPage')
const TeamPage = screen(() => import('@/features/team/TeamPage'), 'TeamPage')
const TechnicianPayPage = screen(() => import('@/features/payouts/TechnicianPayPage'), 'TechnicianPayPage')
const VisitPage = screen(() => import('@/features/today/VisitPage'), 'VisitPage')
const WarrantyLookupPage = screen(() => import('@/features/warranties/WarrantyLookupPage'), 'WarrantyLookupPage')

export default function App() {
  return (
    <Routes>
      <Route path="login" element={<LoginPage />} />
      <Route element={<RequireAuth />}>
        <Route element={<RoleShell />}>
          {/* Every signed-in role */}
          <Route path="account" element={<AccountPage />} />
          <Route path="account/password" element={<ChangePasswordPage />} />
          {/* Owner and staff */}
          <Route element={<RequireRole allow={['owner', 'staff']} />}>
            <Route index element={<OverviewPage />} />
            <Route path="customers" element={<CustomersPage />} />
            <Route path="customers/new" element={<NewCustomerPage />} />
            <Route path="customers/:id" element={<CustomerPage />} />
            <Route path="customers/:id/edit" element={<EditCustomerPage />} />
            <Route path="jobs" element={<JobsPage />} />
            <Route path="jobs/new" element={<NewJobPage />} />
            <Route path="jobs/:id" element={<JobPage />} />
            <Route path="jobs/:id/edit" element={<EditJobPage />} />
            <Route path="money" element={<MoneyPage />} />
            <Route path="money/bills/:id" element={<BillPage />} />
            <Route path="more" element={<More />} />
            <Route path="more/business" element={<BusinessPage />} />
            <Route path="more/reminders" element={<RemindersPage />} />
            <Route path="more/reminders/settings" element={<SettingsPage />} />
            <Route path="more/warranties" element={<WarrantyLookupPage />} />
            <Route path="prices" element={<PriceListPage />} />
            <Route path="quote" element={<QuotePage />} />
            {/* Only the owner changes prices */}
            <Route element={<RequireRole allow={['owner']} />}>
              <Route path="money/payouts" element={<PayoutsPage />} />
              <Route path="money/payouts/technicians/:id" element={<TechnicianPayPage />} />
              <Route path="money/payouts/:id" element={<ReceiptPage />} />
              <Route path="more/activity" element={<ActivityPage />} />
              <Route path="more/team" element={<TeamPage />} />
              <Route path="more/team/new" element={<NewMemberPage />} />
              <Route path="more/team/:id" element={<MemberPage />} />
              <Route path="prices/new" element={<NewServicePage />} />
              <Route path="prices/:id/edit" element={<EditServicePage />} />
            </Route>
          </Route>
          {/* Technicians */}
          <Route element={<RequireRole allow={['technician']} />}>
            <Route path="today" element={<TodayPage />} />
            <Route path="today/:id" element={<VisitPage />} />
          </Route>
          <Route path="*" element={<NotFound />} />
        </Route>
      </Route>
    </Routes>
  )
}
