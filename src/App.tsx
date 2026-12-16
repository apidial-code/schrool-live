import { ParentRevision, showRevisionPilot, StudentRevision, TutorRevision } from "./pages/BodmasRevision.tsx";
import AdminEliteTutors from "./pages/AdminEliteTutors.tsx";
import EliteFamilySchedule from "./pages/EliteFamilySchedule.tsx";
import TeacherElitePortal from "./pages/TeacherElitePortal.tsx";
import React from "react";
import AdminStudentFiles from "./pages/AdminStudentFiles.tsx";
import { Route, Switch } from "wouter";
import { trpc } from "./lib/trpc";
import EnrollmentWorkspace from "./pages/EnrollmentWorkspace.tsx";
import EnrollmentSuccess from "./pages/EnrollmentSuccess";
import ParentEnrollmentReview from "./pages/ParentEnrollmentReview";
import EnrollmentPaymentReturn from "./pages/EnrollmentPaymentReturn";
import StudentDashboard from "./pages/StudentHome.tsx";
import ParentDashboard from "./pages/ParentHome.tsx";
import AdminDashboard from "./pages/AdminDashboard.tsx";
import SignIn from "./pages/SignIn.tsx";
import ProtectedLesson from "./pages/ProtectedLesson.tsx";
import { Button } from "./components/ui/button";
function Notice({ title, children }: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <main style={{
      maxWidth: 640,
      margin: "64px auto",
      padding: 24,
      fontFamily: "sans-serif",
    }}>
      <h1 style={{ color: "#1560B0" }}>{title}</h1>
      {children}
      <p><a href="/">Return to home</a></p>
    </main>
  );
}

function DashboardGate({ role, children }: {
  role: string;
  children: React.ReactNode;
}) {
  const session = trpc.auth.me.useQuery(undefined, {
    retry: false,
    refetchOnWindowFocus: true,
    staleTime: 0,
  });

  if (session.isLoading) {
    return (
      <Notice title="Checking your session">
        <p>Please wait.</p>
      </Notice>
    );
  }

  if (session.error) {
    return (
      <Notice title="Unable to check your session">
        <p>Please try again.</p>
        <button onClick={() => session.refetch()}>
          Try again
        </button>
      </Notice>
    );
  }

  if (!session.data) {
    return (
      <Notice title="Please sign in">
        <p>You need a verified session to open this dashboard.</p>
        <p><a href="/login">Go to sign in</a></p>
      </Notice>
    );
  }

  if (session.data.role !== role) {
    return (
      <Notice title="Access restricted">
        <p>This dashboard is for a different account role.</p>
      </Notice>
    );
  }

  return <>{children}</>;
}

function TutorDashboard() {
  return <>
    {showRevisionPilot && <a className="m-4 inline-block underline" href="/teacher/revision">One-off revision</a>}
    <TeacherElitePortal />
  </>;
}

export default function App() {
  return (
    <Switch>
      <Route path="/login" component={SignIn} />

      <Route path="/enroll" component={EnrollmentWorkspace} />
      <Route path="/enroll/elite" component={EnrollmentWorkspace} />
      <Route path="/enrollment/success" component={EnrollmentSuccess} />
        <Route
        path="/enrollment/review"
        component={ParentEnrollmentReview}
      />
      <Route
  path="/enrollment/payment-return"
  component={EnrollmentPaymentReturn}
/>
<Route path="/student/lesson" component={ProtectedLesson} />
      {showRevisionPilot && <Route path="/student/revision">
        <DashboardGate role="student"><StudentRevision /></DashboardGate>
      </Route>}
      {showRevisionPilot && <Route path="/parent/revision">
        <DashboardGate role="parent"><ParentRevision /></DashboardGate>
      </Route>}
      {showRevisionPilot && <Route path="/teacher/revision">
        <DashboardGate role="teacher"><TutorRevision /></DashboardGate>
      </Route>}
      <Route path="/student">
        <DashboardGate role="student">
          <StudentDashboard />
        </DashboardGate>
      </Route>

      <Route path="/parent">
        <DashboardGate role="parent">
          {showRevisionPilot && <a className="m-4 inline-block underline" href="/parent/revision">One-off revision</a>}
          <ParentDashboard />
        </DashboardGate>
      </Route>

      <Route path="/elite/schedule" component={EliteFamilySchedule} />
      <Route path="/teacher/elite"><DashboardGate role="teacher"><TutorDashboard /></DashboardGate></Route>
      <Route path="/admin/tutors"><DashboardGate role="admin"><AdminEliteTutors /></DashboardGate></Route>
      <Route path="/teacher">
        <DashboardGate role="teacher">
          <TutorDashboard />
        </DashboardGate>
      </Route>

      <Route path="/admin/students">
        <DashboardGate role="admin"><AdminStudentFiles /></DashboardGate>
      </Route>

      <Route path="/admin">
        <DashboardGate role="admin">
          <AdminDashboard />
        </DashboardGate>
      </Route>

      <Route path="/">
        <Notice title="SCHROOL Platform">
          <p>Staging environment for enrolment and account testing.</p>
          <Button asChild size="lg" className="my-4 bg-[#1560B0] text-white hover:bg-[#104c8e]">
            <a href="https://test.schrool.net/schrool-fresher/">Start Free Diagnostic</a>
          </Button>
          <p><a href="/login">Sign in</a></p>
          <p><a href="/student">Student dashboard</a></p>
        </Notice>
      </Route>

      <Route>
        <Notice title="Page not found">
          <p>Please return to home.</p>
        </Notice>
      </Route>
    </Switch>
  );
}
