import { Routes, Route, Navigate } from "react-router-dom";
import { Suspense, lazy, useEffect } from "react";
import { authApi } from "./lib/api/authApi";
import { ApiError } from "./lib/api/base";
import { useAuthStore } from "./lib/store/authStore";

{
  /*General Pages */
}
import { Announcements } from "./Pages/general-pages/Announcements";
import { ForgotPassword } from "./Pages/general-pages/ForgotPassword";
import { HomePage } from "./Pages/general-pages/HomePage";
import { Login } from "./Pages/general-pages/Login";
import { PartnershipAndEvents } from "./Pages/general-pages/PartnershipAndEvents";
import { PartnershipAndEventsCard } from "./Pages/general-pages/PartnershipAndEventsCard";
import { Register } from "./Pages/general-pages/Register";
import { ResetPassword } from "./Pages/general-pages/ResetPassword";

{
  /*General Sub Pages */
}
import { ContactUs } from "./Pages/general-pages/sub-pages/ContactUs";
import { History } from "./Pages/general-pages/sub-pages/History";
import { OrganizationalChart } from "./Pages/general-pages/sub-pages/OrganizationalChart";
import { SchoolCalendar } from "./Pages/general-pages/sub-pages/SchoolCalendar";
import { Transparency } from "./Pages/general-pages/sub-pages/Transparency";
import { VisionAndMission } from "./Pages/general-pages/sub-pages/VisionAndMission";

{
  /*Parent Pages */
}
const ParentView = lazy(() => import("./Pages/parent-pages/ParentView").then((m) => ({ default: m.ParentView })));
const ClassSchedule = lazy(() => import("./Pages/parent-pages/ClassSchedule").then((m) => ({ default: m.ClassSchedule })));
const QuarterlyGrades = lazy(() => import("./Pages/parent-pages/QuarterlyGrades").then((m) => ({ default: m.QuarterlyGrades })));
const LibraryRecords = lazy(() => import("./Pages/parent-pages/LibraryRecords").then((m) => ({ default: m.LibraryRecords })));

{
  /*Admin Sub Pages */
}
const ManageParentVerification = lazy(() => import("./Pages/admin-pages/ManageParentVerification").then((m) => ({ default: m.ManageParentVerification })));
const ManageSection = lazy(() => import("./Pages/admin-pages/ManageSection").then((m) => ({ default: m.ManageSection })));
const ManageStaffAccounts = lazy(() => import("./Pages/admin-pages/ManageStaffAccounts").then((m) => ({ default: m.ManageStaffAccounts })));
const ManageStudents = lazy(() => import("./Pages/admin-pages/ManageStudents").then((m) => ({ default: m.ManageStudents })));
const ActivityLogs = lazy(() => import("./Pages/admin-pages/ActivityLogs").then((m) => ({ default: m.ActivityLogs })));
const ManageSubjects = lazy(() => import("./Pages/admin-pages/ManageSubjects").then((m) => ({ default: m.ManageSubjects })));
const ManagePartnershipAndEvents = lazy(() => import("./Pages/admin-pages/ManagePartnershipAndEvents").then((m) => ({ default: m.ManagePartnershipAndEvents })));
const EditContactUs = lazy(() => import("./Pages/admin-pages/edit-pages/EditContactUs").then((m) => ({ default: m.EditContactUs })));
const EditHistory = lazy(() => import("./Pages/admin-pages/edit-pages/EditHistory").then((m) => ({ default: m.EditHistory })));
const EditPartnershipAndEventsDetails = lazy(() => import("./Pages/admin-pages/edit-pages/EditPartnershipAndEventsDetails").then((m) => ({ default: m.EditPartnershipAndEventsDetails })));

{
  /*Teacher Sub Pages */
}
const ClassList = lazy(() => import("./Pages/teacher-pages/ClassList").then((m) => ({ default: m.ClassList })));

{
  /*Staff Sub Pages */
}

{
  /*Librarian Sub Pages */
}
const ManageBooks = lazy(() => import("./Pages/librarian-pages/ManageBooks").then((m) => ({ default: m.ManageBooks })));
const ManageLearningResources = lazy(() => import("./Pages/librarian-pages/ManageLearningResources").then((m) => ({ default: m.ManageLearningResources })));
const BorrowedResources = lazy(() => import("./Pages/librarian-pages/BorrowedResources").then((m) => ({ default: m.BorrowedResources })));
const BorrowResources = lazy(() => import("./Pages/librarian-pages/BorrowResources").then((m) => ({ default: m.BorrowResources })));
const ManageCategories = lazy(() => import("./Pages/librarian-pages/ManageCategories").then((m) => ({ default: m.ManageCategories })));

{
  /*Principal Pages*/
}
const ManageClassLists = lazy(() => import("./Pages/principal-pages/ManageClassLists").then((m) => ({ default: m.ManageClassLists })));

import { registerTab } from "./lib/browserSession";
import { usePageTitle } from "./hooks/usePageTitle";
import { ProtectedRoute } from "./components/auth/ProtectedRoute";
import { GuestRoute } from "./components/auth/GuestRoute";
import { GlobalApiFeedback } from "./components/ui/GlobalApiFeedback";
import { PrivacyPolicyGuard } from "./components/auth/PrivacyPolicyGuard";

// The stored profile can outlive the httpOnly login cookie (expiry, logout elsewhere,
// another account signing in). Confirm it with the server once per page load.
const useSessionValidation = () => {
  useEffect(() => {
    const browserWasClosed = registerTab();
    const { isAuthenticated, user } = useAuthStore.getState();
    if (browserWasClosed && isAuthenticated) {
      // First tab after the browser closed: end the session, including the httpOnly cookie.
      void authApi.logout().catch(() => undefined);
      useAuthStore.getState().logout();
      return;
    }
    if (!isAuthenticated || !user) return;

    authApi
      .me()
      .then((res) => {
        const server = res.data.user;
        if (server.user_id !== user.userId) {
          useAuthStore.getState().loginSuccess(server);
        }
      })
      .catch((error) => {
        // Only an auth rejection ends the session; being offline must not.
        if (error instanceof ApiError && (error.status === 401 || error.status === 403)) {
          useAuthStore.getState().logout();
        }
      });
  }, []);
};

export const App = () => {
  usePageTitle();
  useSessionValidation();

  return (
    <>
      <GlobalApiFeedback />
      <PrivacyPolicyGuard />
      <Suspense fallback={null}>
      <Routes>
        {/*General Pages */}
        <Route path="/" element={<Navigate to="/homepage" replace />} />
        <Route path="/homepage" element={<HomePage />} />
        <Route
          path="/announcements"
          element={
            <ProtectedRoute>
              <Announcements />
            </ProtectedRoute>
          }
        />
        <Route
          path="/generalannouncement"
          element={
            <ProtectedRoute>
              <Navigate to="/announcements" replace />
            </ProtectedRoute>
          }
        />
        <Route
          path="/staffannouncement"
          element={
            <ProtectedRoute>
              <Navigate to="/announcements" replace />
            </ProtectedRoute>
          }
        />
        <Route
          path="/memorandumannouncement"
          element={
            <ProtectedRoute>
              <Navigate to="/announcements" replace />
            </ProtectedRoute>
          }
        />
        <Route path="/forgotpassword" element={<ForgotPassword />} />
        <Route path="/reset-password" element={<ResetPassword />} />
        <Route
          path="/login"
          element={
            <GuestRoute>
              <Login />
            </GuestRoute>
          }
        />
        <Route
          path="/register"
          element={
            <GuestRoute>
              <Register />
            </GuestRoute>
          }
        />
        <Route path="/partnership&events" element={<PartnershipAndEvents />} />
        <Route
          path="/partnership&events/:eventSlug"
          element={<PartnershipAndEventsCard />}
        />

        {/*General Sub Pages */}
        <Route path="/contactus" element={<ContactUs />} />
        <Route path="/history" element={<History />} />
        <Route path="/organizationalchart" element={<OrganizationalChart />} />
        <Route path="/schoolcalendar" element={<SchoolCalendar />} />
        <Route path="/transparency" element={<Transparency />} />
        <Route path="/visionandmission" element={<VisionAndMission />} />

        {/*Parent Pages */}
        <Route
          path="/parentview"
          element={
            <ProtectedRoute allowedRoles={["parent"]}>
              <ParentView />
            </ProtectedRoute>
          }
        />
        <Route
          path="/classschedule"
          element={
            <ProtectedRoute allowedRoles={["parent"]}>
              <ClassSchedule />
            </ProtectedRoute>
          }
        />
        <Route
          path="/quarterlygrades"
          element={
            <ProtectedRoute allowedRoles={["parent"]}>
              <QuarterlyGrades />
            </ProtectedRoute>
          }
        />
        <Route
          path="/libraryrecords"
          element={
            <ProtectedRoute allowedRoles={["parent"]}>
              <LibraryRecords />
            </ProtectedRoute>
          }
        />

        {/*Admin Sub Pages */}
        <Route
          path="/manageparentverification"
          element={
            <ProtectedRoute allowedRoles={["admin", "teacher"]}>
              <ManageParentVerification />
            </ProtectedRoute>
          }
        />
        <Route
          path="/managestudents"
          element={
            <ProtectedRoute
              allowedRoles={["teacher", "principal"]}
            >
              <ManageStudents />
            </ProtectedRoute>
          }
        />
        <Route
          path="/managesections"
          element={
            <ProtectedRoute allowedRoles={["principal"]}>
              <ManageSection />
            </ProtectedRoute>
          }
        />
        <Route
          path="/managestaffaccounts"
          element={
            <ProtectedRoute allowedRoles={["admin"]}>
              <ManageStaffAccounts />
            </ProtectedRoute>
          }
        />
        <Route
          path="/activitylogs"
          element={
            <ProtectedRoute allowedRoles={["admin"]}>
              <ActivityLogs />
            </ProtectedRoute>
          }
        />
        <Route
          path="/managesubjects"
          element={
            <ProtectedRoute allowedRoles={["principal"]}>
              <ManageSubjects />
            </ProtectedRoute>
          }
        />
        <Route
          path="/managepartnershipandevents"
          element={
            <ProtectedRoute allowedRoles={["admin"]}>
              <ManagePartnershipAndEvents />
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin-edit-event/:eventId"
          element={
            <ProtectedRoute allowedRoles={["admin"]}>
              <EditPartnershipAndEventsDetails />
            </ProtectedRoute>
          }
        />
        <Route
          path="/editcontactus"
          element={
            <ProtectedRoute allowedRoles={["admin"]}>
              <EditContactUs />
            </ProtectedRoute>
          }
        />
        <Route
          path="/add-org-chart"
          element={<Navigate to="/organizationalchart" replace />}
        />
        <Route
          path="/edithistory"
          element={
            <ProtectedRoute allowedRoles={["admin"]}>
              <EditHistory />
            </ProtectedRoute>
          }
        />

        {/*Teacher Sub Pages (Some routes are in admin)*/}
        <Route
          path="/classlist"
          element={
            <ProtectedRoute allowedRoles={["teacher"]}>
              <ClassList />
            </ProtectedRoute>
          }
        />

        {/*Librarian Sub Pages */}
        <Route
          path="/managebooks"
          element={
            <ProtectedRoute allowedRoles={["librarian"]}>
              <ManageBooks />
            </ProtectedRoute>
          }
        />
        <Route
          path="/managelearningresources"
          element={
            <ProtectedRoute allowedRoles={["librarian"]}>
              <ManageLearningResources />
            </ProtectedRoute>
          }
        />
        <Route
          path="/borrowresources"
          element={
            <ProtectedRoute allowedRoles={["librarian"]}>
              <BorrowResources />
            </ProtectedRoute>
          }
        />
        <Route
          path="/borrowedresources"
          element={
            <ProtectedRoute allowedRoles={["librarian"]}>
              <BorrowedResources />
            </ProtectedRoute>
          }
        />
        <Route
          path="/managecategories"
          element={
            <ProtectedRoute allowedRoles={["librarian"]}>
              <ManageCategories />
            </ProtectedRoute>
          }
        />

        {/* Principal Pages */}
        <Route
          path="/manageclasslists"
          element={
            <ProtectedRoute allowedRoles={["principal"]}>
              <ManageClassLists />
            </ProtectedRoute>
          }
        />
      </Routes>
      </Suspense>
    </>
  );
};
