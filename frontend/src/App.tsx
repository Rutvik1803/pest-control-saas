import { Route, Routes } from 'react-router'

import { RoleShell } from '@/app/RoleShell'
import { AccountPage } from '@/features/auth/AccountPage'
import { ChangePasswordPage } from '@/features/auth/ChangePasswordPage'
import { RequireAuth, RequireRole } from '@/features/auth/guards'
import { BillPage } from '@/features/bills/BillPage'
import { MoneyPage } from '@/features/bills/MoneyPage'
import { PayoutsPage } from '@/features/payouts/PayoutsPage'
import { ReceiptPage } from '@/features/payouts/ReceiptPage'
import { TechnicianPayPage } from '@/features/payouts/TechnicianPayPage'
import { LoginPage } from '@/features/auth/LoginPage'
import { CustomerPage } from '@/features/customers/CustomerPage'
import { CustomersPage } from '@/features/customers/CustomersPage'
import { EditCustomerPage } from '@/features/customers/EditCustomerPage'
import { NewCustomerPage } from '@/features/customers/NewCustomerPage'
import { EditServicePage } from '@/features/prices/EditServicePage'
import { NewServicePage } from '@/features/prices/NewServicePage'
import { PriceListPage } from '@/features/prices/PriceListPage'
import { QuotePage } from '@/features/quote/QuotePage'
import { EditJobPage } from '@/features/jobs/EditJobPage'
import { JobPage } from '@/features/jobs/JobPage'
import { JobsPage } from '@/features/jobs/JobsPage'
import { NewJobPage } from '@/features/jobs/NewJobPage'
import { ActivityPage } from '@/features/activity/ActivityPage'
import { BusinessPage } from '@/features/business/BusinessPage'
import { OverviewPage } from '@/features/overview/OverviewPage'
import { RemindersPage } from '@/features/reminders/RemindersPage'
import { SettingsPage } from '@/features/reminders/SettingsPage'
import { TodayPage } from '@/features/today/TodayPage'
import { VisitPage } from '@/features/today/VisitPage'
import { WarrantyLookupPage } from '@/features/warranties/WarrantyLookupPage'
import { MemberPage } from '@/features/team/MemberPage'
import { NewMemberPage } from '@/features/team/NewMemberPage'
import { TeamPage } from '@/features/team/TeamPage'
import { More } from '@/pages/More'
import { Placeholder } from '@/pages/Placeholder'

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
          <Route path="*" element={<Placeholder title="Page not found" step="no step (this address does not exist)" />} />
        </Route>
      </Route>
    </Routes>
  )
}
